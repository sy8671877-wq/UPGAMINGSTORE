#!/usr/bin/env bash
# One-command production setup for UP Gaming Store on a fresh Ubuntu 24.04 server.
#
#   curl -fsSL https://raw.githubusercontent.com/sy8671877-wq/UPGAMINGSTORE/claude/vigilant-volta-2gzar2/scripts/server-setup.sh -o setup.sh
#   sudo bash setup.sh
#
# Installs Node.js, PostgreSQL and Caddy (automatic HTTPS), creates the database, writes .env with
# fresh random secrets, builds the app, runs it as a systemd service, enables a firewall and daily
# backups. Safe to re-run: an existing .env and database are kept, and the code is updated.
# Secrets are typed in hidden prompts and only written to the server's .env (mode 600).
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/sy8671877-wq/UPGAMINGSTORE.git}"
BRANCH="${BRANCH:-claude/vigilant-volta-2gzar2}"
APP_DIR=/srv/upgamingstore
DATA_DIR=/var/lib/upgaming
BACKUP_DIR=/var/backups/upgaming
APP_USER=upgaming
DB_NAME=upgaming
SERVICE=upgamingstore

say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run this as root: sudo bash setup.sh"
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || warn "This script is written for Ubuntu 24.04; you are on ${PRETTY_NAME:-unknown}."

# ─── Questions ──────────────────────────────────────────────────────────────
EXISTING_ENV=0
[ -f "$APP_DIR/.env" ] && EXISTING_ENV=1

if [ "$EXISTING_ENV" -eq 0 ]; then
  while :; do
    read -rp "Your domain, without www or https (e.g. upgamingstore.com): " DOMAIN
    DOMAIN="$(echo "$DOMAIN" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')"
    [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] && break
    echo "That does not look like a domain. Try again."
  done
  read -rp "Also accept www.$DOMAIN (redirects to $DOMAIN)? [Y/n] " WWW
  [[ "${WWW:-Y}" =~ ^[Nn] ]] && WWW=0 || WWW=1
  echo
  echo "APINepal keys (optional, press Enter to skip; you can add them later). Typing is hidden."
  read -rsp "  APINepal LIVE secret key (sk_live_...): " APINEPAL_KEY; echo
  read -rsp "  APINepal LIVE webhook secret (whsec_...): " APINEPAL_WHSEC; echo
  read -rsp "  Botuwa secret key (mk_live_..., optional): " BOTUWA_KEY; echo
  read -rsp "  Botuwa webhook secret (whsec_..., optional): " BOTUWA_WHSEC; echo
  read -rp  "  Karauti merchant ID (M..., optional): " KARAUTI_MID
  read -rsp "  Karauti secret key (sk_live_..., optional): " KARAUTI_KEY; echo
  read -rsp "  Karauti webhook secret (whsec_..., optional): " KARAUTI_WHSEC; echo
  if [ -n "$APINEPAL_KEY" ] && [[ ! "$APINEPAL_KEY" =~ ^sk_live_ ]]; then
    warn "That key does not start with sk_live_. Test keys are refused on a live server; it will be saved but online payment stays off until you add a live key."
  fi
else
  DOMAIN="$(grep -E '^APP_URL=' "$APP_DIR/.env" | sed -E 's/^APP_URL="?https?:\/\/([^"/]+).*/\1/')"
  WWW=$([ -f /etc/caddy/Caddyfile ] && grep -q "www.$DOMAIN" /etc/caddy/Caddyfile && echo 1 || echo 0)
  say "Existing installation found for $DOMAIN: updating it (your .env and database are kept)."
fi

# ─── Swap (the Next.js build needs more than 1-2 GB of RAM) ─────────────────
if ! swapon --show | grep -q .; then
  say "Adding 2 GB swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ─── Packages ───────────────────────────────────────────────────────────────
say "Installing system packages (this takes a few minutes)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg git ufw caddy postgresql-common openssl
# PostgreSQL from the official PostgreSQL repository (same major version as Postgres.app, so Mac backups restore).
if [ ! -f /etc/apt/sources.list.d/pgdg.list ] && [ ! -f /etc/apt/sources.list.d/pgdg.sources ]; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
fi
apt-get install -y -q postgresql
# Node.js 24 LTS from NodeSource (Ubuntu's own nodejs is too old for Next.js 16).
if ! command -v node >/dev/null || ! node -v | grep -qE '^v(2[2-9]|[3-9][0-9])\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -q nodejs
fi
echo "Node $(node -v), npm $(npm -v), $(psql --version)"

# ─── User and folders ───────────────────────────────────────────────────────
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/home/$APP_USER" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR/storage" "$BACKUP_DIR"
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"
chmod 750 "$DATA_DIR" "$BACKUP_DIR"

# ─── Database ───────────────────────────────────────────────────────────────
systemctl enable --now postgresql >/dev/null
if [ "$EXISTING_ENV" -eq 0 ]; then
  say "Creating the database"
  DB_PASS="$(openssl rand -hex 24)"
  if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$APP_USER'" | grep -q 1; then
    sudo -u postgres psql -q -c "ALTER ROLE $APP_USER WITH LOGIN PASSWORD '$DB_PASS'"
  else
    sudo -u postgres psql -q -c "CREATE ROLE $APP_USER WITH LOGIN PASSWORD '$DB_PASS'"
  fi
  sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1 || sudo -u postgres createdb -O "$APP_USER" "$DB_NAME"
fi

# ─── Code ───────────────────────────────────────────────────────────────────
say "Downloading the store code ($BRANCH)"
if [ -d "$APP_DIR/.git" ]; then
  sudo -u "$APP_USER" git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
  sudo -u "$APP_USER" git -C "$APP_DIR" reset --hard FETCH_HEAD
else
  mkdir -p "$APP_DIR" && chown "$APP_USER:$APP_USER" "$APP_DIR"
  sudo -u "$APP_USER" git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi

# ─── .env ───────────────────────────────────────────────────────────────────
if [ "$EXISTING_ENV" -eq 0 ]; then
  say "Writing $APP_DIR/.env with new random secrets"
  umask 077
  cat > "$APP_DIR/.env" <<EOF
DATABASE_URL="postgresql://$APP_USER:$DB_PASS@localhost:5432/$DB_NAME?schema=public"
APP_URL="https://$DOMAIN"
SESSION_SECRET="$(openssl rand -base64 48 | tr -d '\n')"
STORAGE_DIR="$DATA_DIR/storage"
TRUST_PROXY="true"

# Email: without SMTP_HOST, emails are written to the log (journalctl -u $SERVICE).
SMTP_HOST=""
SMTP_PORT="587"
SMTP_USER=""
SMTP_PASS=""
SMTP_FROM="UP Gaming Store <no-reply@$DOMAIN>"

# APINepal (online payments). Webhook URL: https://$DOMAIN/api/webhooks/apinepal
APINEPAL_SECRET_KEY="$APINEPAL_KEY"
APINEPAL_WEBHOOK_SECRET="$APINEPAL_WHSEC"

# Botuwa (automatic top-ups). Webhook URL: https://$DOMAIN/api/webhooks/botuwa
BOTUWA_API_KEY="$BOTUWA_KEY"
BOTUWA_WEBHOOK_SECRET="$BOTUWA_WHSEC"

# Karauti (automatic top-ups). Webhook URL: https://$DOMAIN/api/webhooks/karauti
KARAUTI_MERCHANT_ID="$KARAUTI_MID"
KARAUTI_SECRET_KEY="$KARAUTI_KEY"
KARAUTI_WEBHOOK_SECRET="$KARAUTI_WHSEC"
EOF
  umask 022
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
fi

# ─── Build ──────────────────────────────────────────────────────────────────
say "Installing dependencies, updating the database and building (5-10 minutes)"
systemctl stop "$SERVICE" 2>/dev/null || true
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm ci --no-audit --no-fund && npm run db:deploy && npm run build"
if [ "$EXISTING_ENV" -eq 0 ]; then
  say "Adding starter data (categories, sample products, payment methods)"
  sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm run db:seed"
fi

# ─── Service ────────────────────────────────────────────────────────────────
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=UP Gaming Store
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
ExecStart=/usr/bin/node $APP_DIR/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

# ─── HTTPS reverse proxy (Caddy gets and renews Let's Encrypt certificates) ──
HOSTS="$DOMAIN"
[ "$WWW" -eq 1 ] && HOSTS="$DOMAIN, www.$DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$HOSTS {
	@www host www.$DOMAIN
	redir @www https://$DOMAIN{uri} permanent

	encode zstd gzip
	request_body {
		max_size 10MB
	}
	reverse_proxy 127.0.0.1:3000
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
systemctl enable caddy >/dev/null
systemctl reload caddy 2>/dev/null || systemctl restart caddy

# ─── Firewall ───────────────────────────────────────────────────────────────
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

# ─── Daily backups (kept 14 days) ───────────────────────────────────────────
cat > /etc/cron.daily/upgaming-backup <<EOF
#!/bin/sh
set -e
D=\$(date +%F)
sudo -u postgres pg_dump --format=custom $DB_NAME > $BACKUP_DIR/db-\$D.dump
tar -czf $BACKUP_DIR/storage-\$D.tar.gz -C $DATA_DIR storage
chmod 600 $BACKUP_DIR/*-\$D.*
find $BACKUP_DIR -type f -mtime +14 -delete
EOF
chmod 755 /etc/cron.daily/upgaming-backup

# ─── Checks ─────────────────────────────────────────────────────────────────
say "Checking the store is running"
ok=0
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/; then ok=1; break; fi
  sleep 2
done
[ "$ok" -eq 1 ] || die "The store did not start. See: journalctl -u $SERVICE -n 50"

SERVER_IP="$(curl -fsS -4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
DNS_IP="$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)"

echo
say "Done! The store is running."
echo "  Website:          https://$DOMAIN"
echo "  Admin:            https://$DOMAIN/admin"
echo "  APINepal webhook: https://$DOMAIN/api/webhooks/apinepal"
echo "  Botuwa webhook:   https://$DOMAIN/api/webhooks/botuwa"
echo "  Karauti webhook:  https://$DOMAIN/api/webhooks/karauti"
echo "  Server IP:        $SERVER_IP"
if [ "$DNS_IP" != "$SERVER_IP" ]; then
  warn "$DOMAIN points to '${DNS_IP:-nothing}', not this server ($SERVER_IP)."
  warn "Add an A record for $DOMAIN (and www) -> $SERVER_IP at your domain provider. HTTPS starts automatically once it points here."
fi
if [ "$EXISTING_ENV" -eq 0 ]; then
  echo
  echo "Next: create your admin login (or import your Mac data with scripts/server-import.sh):"
  echo "  cd $APP_DIR && sudo -u $APP_USER npm run admin:create -- --email you@example.com --name \"Your Name\" --role super_admin"
fi
