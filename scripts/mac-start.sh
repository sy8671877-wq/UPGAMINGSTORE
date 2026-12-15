#!/bin/bash
# Starts the store on a Mac after a restart and shares it through a Cloudflare quick tunnel:
#   1. makes sure Postgres (Postgres.app) is running
#   2. starts a new tunnel and reads its https://….trycloudflare.com link
#   3. writes that link to APP_URL in .env (a copy of the old .env is kept as .env.before-start)
#   4. prints (and copies) the Google sign-in redirect URI to paste into Google Cloud
#   5. runs the website (npm start) until you press Ctrl+C, which also stops the tunnel
#
# Usage:  bash scripts/mac-start.sh
# A quick tunnel gets a new link every time. With your own domain, use a fixed address instead.
set -uo pipefail

cd "$(dirname "$0")/.." || exit 1
PROJECT="$(pwd)"
LOG="${TMPDIR:-/tmp}/upg-tunnel.log"
say() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }

[ -f .env ] || die "No .env in $PROJECT. Run this from your store folder."
command -v npm >/dev/null || die "npm not found. Is Node.js installed?"

# ── 1. Postgres ────────────────────────────────────────────────────────────
PG_ISREADY=pg_isready
[ -x /Applications/Postgres.app/Contents/Versions/latest/bin/pg_isready ] && PG_ISREADY=/Applications/Postgres.app/Contents/Versions/latest/bin/pg_isready
say "Checking the database…"
if ! "$PG_ISREADY" -q 2>/dev/null; then
  [ -d /Applications/Postgres.app ] && open -a Postgres
  for _ in $(seq 1 30); do "$PG_ISREADY" -q 2>/dev/null && break; sleep 1; done
fi
"$PG_ISREADY" -q 2>/dev/null || die "Postgres is not running. Open Postgres.app, click Start, then run this again."
echo "Database OK"

# ── 2. Tunnel ──────────────────────────────────────────────────────────────
CLOUDFLARED="$(command -v cloudflared || true)"
[ -z "$CLOUDFLARED" ] && [ -x "$HOME/cloudflared" ] && CLOUDFLARED="$HOME/cloudflared"
[ -n "$CLOUDFLARED" ] || die "cloudflared not found (expected ~/cloudflared)."

say "Stopping an old website or tunnel, if one is still running…"
OLD=$(lsof -ti tcp:3000 -sTCP:LISTEN 2>/dev/null || true)
[ -n "$OLD" ] && kill $OLD 2>/dev/null
# Any earlier tunnel to this site, however it was started (argument order varies).
pkill -f "cloudflared tunnel.*localhost:3000" 2>/dev/null
sleep 2

say "Starting the Cloudflare tunnel…"
: > "$LOG"
"$CLOUDFLARED" tunnel --url http://localhost:3000 --edge-ip-version 4 >"$LOG" 2>&1 &
TUNNEL_PID=$!
trap 'kill $TUNNEL_PID 2>/dev/null; echo; echo "Website and tunnel stopped."' EXIT

URL=""
for _ in $(seq 1 60); do
  URL=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | grep -v '//api\.' | head -1)
  [ -n "$URL" ] && break
  kill -0 $TUNNEL_PID 2>/dev/null || break
  sleep 1
done
if [ -z "$URL" ]; then
  tail -20 "$LOG"
  grep -q "status 429" "$LOG" && die "Cloudflare is limiting new links for a while (too many tries). Wait 10–15 minutes, then run this again."
  die "The tunnel did not give a link. Check the internet connection and try again."
fi

# A new link can take a little while to work. Check it from here before handing it out.
say "Waiting for the new link to work (up to 2 minutes)…"
LINK_OK=""
for _ in $(seq 1 40); do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$URL/" 2>/dev/null)
  # 000 = the name does not resolve or connect yet. Any HTTP answer (even 502 before the
  # website is up) means Cloudflare already routes the link.
  [ "$CODE" != "000" ] && [ -n "$CODE" ] && { LINK_OK=1; break; }
  sleep 3
done
if [ -n "$LINK_OK" ]; then echo "Link works"; else
  echo "The link does not answer yet."
  echo "If it still does not open after 2–3 minutes: press Ctrl+C and run this script again for a fresh link."
fi

# ── 3. APP_URL ─────────────────────────────────────────────────────────────
cp .env .env.before-start
if grep -q '^APP_URL=' .env; then
  awk -v u="$URL" '/^APP_URL=/{print "APP_URL=\"" u "\""; next} {print}' .env > .env.tmp && cat .env.tmp > .env && rm -f .env.tmp
else
  printf '\nAPP_URL="%s"\n' "$URL" >> .env
fi
grep -q "^APP_URL=\"$URL\"" .env || die "Could not update APP_URL in .env (your old .env is in .env.before-start)."

# ── 4. Google redirect URI ─────────────────────────────────────────────────
REDIRECT="$URL/api/auth/google/callback"
command -v pbcopy >/dev/null && printf '%s' "$REDIRECT" | pbcopy
cat <<EOF

════════════════════════════════════════════════════════════════════════
  Website link (share this):  $URL

  Google sign-in needs the new link too. In Google Cloud:
    Google Auth Platform → Clients → your web client → edit, then replace:
      Authorized JavaScript origins:  $URL
      Authorized redirect URIs:       $REDIRECT
    and click Save. (The redirect URI is already copied: press Cmd+V.)
════════════════════════════════════════════════════════════════════════
EOF
if grep -q '^GOOGLE_CLIENT_ID="..*"' .env && command -v open >/dev/null; then
  open "https://console.cloud.google.com/auth/clients" 2>/dev/null
fi

# ── 5. Website ─────────────────────────────────────────────────────────────
if [ ! -f .next/BUILD_ID ]; then
  say "No build found; building first (2–3 minutes)…"
  npm run build || die "Build failed."
fi
say "Starting the website. Keep this window open; press Ctrl+C to stop everything."
npm start
