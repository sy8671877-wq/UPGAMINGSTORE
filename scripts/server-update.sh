#!/usr/bin/env bash
# Updates a server installed with server-setup.sh to the latest code:
#   sudo bash /srv/upgamingstore/scripts/server-update.sh
set -euo pipefail
APP_DIR=/srv/upgamingstore
APP_USER=upgaming
SERVICE=upgamingstore
BRANCH="${BRANCH:-claude/vigilant-volta-2gzar2}"
[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo bash $0" >&2; exit 1; }

echo "==> Backing up the database"
mkdir -p /var/backups/upgaming
sudo -u postgres pg_dump --format=custom upgaming > "/var/backups/upgaming/before-update-$(date +%F-%H%M).dump"
echo "==> Downloading the latest code"
sudo -u "$APP_USER" git -C "$APP_DIR" fetch --depth 1 origin "$BRANCH"
sudo -u "$APP_USER" git -C "$APP_DIR" reset --hard FETCH_HEAD
echo "==> Installing, updating the database and building (the store is offline for a few minutes)"
systemctl stop "$SERVICE"
trap 'systemctl start "$SERVICE" || true' EXIT
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm ci --no-audit --no-fund && npm run db:deploy && npm run build"
systemctl start "$SERVICE"
for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:3000/ && { echo "Updated and running."; exit 0; }; sleep 2; done
echo "The store did not come back. See: journalctl -u $SERVICE -n 50" >&2; exit 1
