#!/bin/bash
# One-time setup: serve the store on your own domain (e.g. uptopups.com) through a named
# Cloudflare tunnel, instead of a new trycloudflare.com link every time.
#
# Before running: the domain must be "Active" in your Cloudflare account (nameservers changed).
#
# Usage:  bash scripts/mac-domain.sh uptopups.com
#
# What it does:
#   1. cloudflared tunnel login   (a browser opens: pick the domain and click Authorize)
#   2. creates a tunnel called "upg" (once)
#   3. points the domain and www.<domain> at that tunnel
#   4. writes PUBLIC_DOMAIN and APP_URL to .env (old .env kept as .env.before-domain)
# After this, scripts/mac-start.sh always uses https://<domain>.
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
say() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }

DOMAIN="$(printf '%s' "${1:-}" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#^www\.##; s#/.*$##')"
[[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || die "Give your domain, e.g.:  bash scripts/mac-domain.sh uptopups.com"
[ -f .env ] || die "No .env here. Run this from your store folder."

CLOUDFLARED="$(command -v cloudflared || true)"
[ -z "$CLOUDFLARED" ] && [ -x "$HOME/cloudflared" ] && CLOUDFLARED="$HOME/cloudflared"
[ -n "$CLOUDFLARED" ] || die "cloudflared not found (expected ~/cloudflared)."
TUNNEL=upg

# ── 1. Login ───────────────────────────────────────────────────────────────
if [ -f "$HOME/.cloudflared/cert.pem" ]; then
  echo "Already logged in to Cloudflare."
else
  say "A browser page opens. Click $DOMAIN, then Authorize. Come back here after."
  "$CLOUDFLARED" tunnel login || die "Cloudflare login did not finish. Run this again."
fi

# ── 2. Tunnel ──────────────────────────────────────────────────────────────
if "$CLOUDFLARED" tunnel info "$TUNNEL" >/dev/null 2>&1; then
  echo "Tunnel \"$TUNNEL\" already exists."
else
  say "Creating the tunnel…"
  "$CLOUDFLARED" tunnel create "$TUNNEL" || die "Could not create the tunnel."
fi

# ── 3. DNS ─────────────────────────────────────────────────────────────────
say "Pointing $DOMAIN and www.$DOMAIN at the tunnel…"
"$CLOUDFLARED" tunnel route dns -f "$TUNNEL" "$DOMAIN" ||
  die "Could not set $DOMAIN. In Cloudflare → DNS → Records, delete the old A/CNAME record for $DOMAIN, then run this again."
"$CLOUDFLARED" tunnel route dns -f "$TUNNEL" "www.$DOMAIN" || echo "(www.$DOMAIN was not set; the main address still works.)"

# ── 4. .env ────────────────────────────────────────────────────────────────
cp .env .env.before-domain
set_env() {
  if grep -q "^$1=" .env; then
    awk -v k="$1" -v v="$2" '$0 ~ "^" k "=" {print k "=\"" v "\""; next} {print}' .env > .env.tmp && cat .env.tmp > .env && rm -f .env.tmp
  else
    printf '\n%s="%s"\n' "$1" "$2" >> .env
  fi
}
set_env PUBLIC_DOMAIN "$DOMAIN"
set_env APP_URL "https://$DOMAIN"
grep -q "^PUBLIC_DOMAIN=\"$DOMAIN\"" .env || die "Could not update .env (old one is in .env.before-domain)."

REDIRECT="https://$DOMAIN/api/auth/google/callback"
command -v pbcopy >/dev/null && printf '%s' "$REDIRECT" | pbcopy
cat <<EOF

════════════════════════════════════════════════════════════════════════
  ✓ DOMAIN_OK   Your store's address is now:  https://$DOMAIN

  Last time in Google Cloud (it never changes again):
    Google Auth Platform → Clients → your web client → edit:
      Authorized JavaScript origins:  https://$DOMAIN
      Authorized redirect URIs:       $REDIRECT
    and click Save. (The redirect URI is already copied: press Cmd+V.)

  Then start the store:  bash scripts/mac-start.sh
════════════════════════════════════════════════════════════════════════
EOF
