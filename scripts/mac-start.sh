#!/bin/bash
# Starts the store on a Mac after a restart and shares it through a Cloudflare quick tunnel:
#   1. makes sure Postgres (Postgres.app) is running
#   2. starts a new tunnel and reads its https://….trycloudflare.com link
#   3. writes that link to APP_URL in .env (a copy of the old .env is kept as .env.before-start)
#   4. prints (and copies) the Google sign-in redirect URI to paste into Google Cloud
#   5. runs the website (npm start) until you press Ctrl+C
#
# The tunnel keeps running after Ctrl+C, so running this again (e.g. after an update) keeps the
# same link and nothing changes in Google. A Mac restart ends the tunnel; then a new link is made.
#
# Usage:  bash scripts/mac-start.sh              (reuse the running tunnel if there is one)
#         bash scripts/mac-start.sh --new-link   (force a fresh link)
# With your own domain set up (bash scripts/mac-domain.sh uptopups.com), the address is always
# https://<your domain> and the quick-tunnel link is not used.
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

say "Stopping an old website, if one is still running…"
OLD=$(lsof -ti tcp:3000 -sTCP:LISTEN 2>/dev/null || true)
[ -n "$OLD" ] && kill $OLD 2>/dev/null
sleep 2

link_answers() { # 000 = the name does not resolve or connect. Any HTTP answer (even 502) means it routes.
  local code; code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1/" 2>/dev/null)
  [ -n "$code" ] && [ "$code" != "000" ]
}

URL=""
PUBLIC_DOMAIN=$(sed -nE 's/^PUBLIC_DOMAIN="?([^"]*)"?[[:space:]]*$/\1/p' .env | head -1)
NAMED_CMD="tunnel --no-autoupdate run --url http://localhost:3000 upg"
if [ -n "$PUBLIC_DOMAIN" ]; then
  # Your own domain: a named tunnel, same address every time.
  URL="https://$PUBLIC_DOMAIN"
  NAMED=1
  pkill -f "cloudflared tunnel --url http://localhost:3000" 2>/dev/null # old quick-tunnel links
  if pgrep -f "$NAMED_CMD" >/dev/null 2>&1; then
    say "The tunnel for $PUBLIC_DOMAIN is already running."
  else
    say "Starting the tunnel for ${PUBLIC_DOMAIN}…"
    if command -v perl >/dev/null; then
      nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' -- "$CLOUDFLARED" $NAMED_CMD >"$LOG" 2>&1 &
    else
      nohup "$CLOUDFLARED" $NAMED_CMD >"$LOG" 2>&1 &
    fi
    sleep 5
    if ! pgrep -f "$NAMED_CMD" >/dev/null 2>&1; then
      tail -8 "$LOG"
      printf '\n\033[1;31m✗ The tunnel for %s did not start.\033[0m The website still starts on this Mac.\n' "$PUBLIC_DOMAIN"
      echo "  If it says the tunnel is missing, run:  bash scripts/mac-domain.sh $PUBLIC_DOMAIN"
    fi
  fi
fi

# Keep a tunnel that is still running from last time: same link, nothing to change in Google.
if [ -z "${NAMED:-}" ] && [ "${1:-}" != "--new-link" ] && pgrep -f "cloudflared tunnel.*localhost:3000" >/dev/null 2>&1; then
  URL=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" 2>/dev/null | grep -v '//api\.' | head -1)
  if [ -n "$URL" ] && link_answers "$URL"; then
    say "Keeping the tunnel that is already running (the link stays the same)."
    REUSED=1
  else
    URL=""
  fi
fi

if [ -z "$URL" ]; then
  # Any earlier tunnel to this site, however it was started (argument order varies).
  pkill -f "cloudflared tunnel.*localhost:3000" 2>/dev/null
  sleep 1
  say "Starting the Cloudflare tunnel…"
  : > "$LOG"
  # In its own session, so Ctrl+C (which stops the website) and closing this window leave it running.
  if command -v perl >/dev/null; then
    nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' -- "$CLOUDFLARED" tunnel --url http://localhost:3000 --edge-ip-version 4 >"$LOG" 2>&1 &
  else
    nohup "$CLOUDFLARED" tunnel --url http://localhost:3000 --edge-ip-version 4 >"$LOG" 2>&1 &
  fi
  TUNNEL_PID=$!
  for _ in $(seq 1 60); do
    URL=$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG" | grep -v '//api\.' | head -1)
    [ -n "$URL" ] && break
    kill -0 $TUNNEL_PID 2>/dev/null || break
    sleep 1
  done
  if [ -z "$URL" ]; then
    tail -8 "$LOG"
    if grep -q "status 429" "$LOG"; then
      printf '\n\033[1;31m✗ Cloudflare is limiting new links for a while (too many tries).\033[0m\n'
      echo "  The website still starts on this Mac (http://localhost:3000)."
      echo "  Wait 10–15 minutes, then press Ctrl+C and run this script again ONCE for a share link."
    else
      printf '\n\033[1;31m✗ The tunnel did not give a link.\033[0m Check the internet connection, then run this again.\n'
      echo "  The website still starts on this Mac (http://localhost:3000)."
    fi
  else
    # A new link can take a little while to work. Check it from here before handing it out.
    say "Waiting for the new link to work (up to 2 minutes)…"
    LINK_OK=""
    for _ in $(seq 1 40); do link_answers "$URL" && { LINK_OK=1; break; }; sleep 3; done
    if [ -n "$LINK_OK" ]; then echo "Link works"; else
      echo "The link does not answer yet."
      echo "If it still does not open after 2–3 minutes: press Ctrl+C and run:  bash scripts/mac-start.sh --new-link"
    fi
  fi
fi
trap 'echo; echo "Website stopped. The tunnel keeps running, so next time the link stays the same."; echo "(To stop the tunnel too:  pkill -f \"cloudflared tunnel\")"' EXIT

# ── 3. APP_URL ─────────────────────────────────────────────────────────────
if [ -n "$URL" ]; then
cp .env .env.before-start
if grep -q '^APP_URL=' .env; then
  awk -v u="$URL" '/^APP_URL=/{print "APP_URL=\"" u "\""; next} {print}' .env > .env.tmp && cat .env.tmp > .env && rm -f .env.tmp
else
  printf '\nAPP_URL="%s"\n' "$URL" >> .env
fi
grep -q "^APP_URL=\"$URL\"" .env || die "Could not update APP_URL in .env (your old .env is in .env.before-start)."

# ── 4. Google redirect URI ─────────────────────────────────────────────────
if [ -n "${NAMED:-}" ]; then
  cat <<EOF

════════════════════════════════════════════════════════════════════════
  Your store:  $URL
  (Give it a minute after starting. Nothing to change in Google Cloud.)
════════════════════════════════════════════════════════════════════════
EOF
elif [ -n "${REUSED:-}" ]; then
  cat <<EOF

════════════════════════════════════════════════════════════════════════
  Website link (same as before):  $URL
  Nothing to change in Google Cloud.
════════════════════════════════════════════════════════════════════════
EOF
else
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
fi
fi

# ── 5. Website ─────────────────────────────────────────────────────────────
if [ ! -f .next/BUILD_ID ]; then
  say "No build found; building first (2–3 minutes)…"
  npm run build || die "Build failed."
fi
say "Starting the website. Keep this window open; Ctrl+C stops the website (the link stays)."
echo "Keep the Mac's lid OPEN and the charger plugged in: a closed lid puts the Mac to sleep and the site goes down."
if command -v caffeinate >/dev/null; then
  caffeinate -is npm start # stops the Mac from sleeping by itself while the website runs (lid must stay open)
else
  npm start
fi
