#!/usr/bin/env bash
# Makes one password-protected backup of the whole store on a Mac:
# the database (products, orders, customers, wallet), uploaded files (storage/) and .env (keys).
#
#   bash scripts/mac-backup.sh
#
# Result: ~/UPGamingBackups/upgaming-backup-YYYY-MM-DD-HHMM.dmg (AES-256 encrypted disk image).
# Copy that one file to Google Drive, iCloud or a USB drive. Open it by double-clicking and
# typing the password. Inside are upgaming.dump and storage.tar.gz, the same two files
# scripts/server-import.sh takes, plus a copy of .env.
set -euo pipefail

die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
say() { printf '\033[1;36m==> %s\033[0m\n' "$*"; }

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="${BACKUP_OUT_DIR:-$HOME/UPGamingBackups}"
STAMP="$(date +%Y-%m-%d-%H%M)"
NAME="upgaming-backup-$STAMP"

[ -f "$APP_DIR/.env" ] || die "No .env in $APP_DIR. Run this from inside the upgamingstore folder."
command -v hdiutil >/dev/null || die "hdiutil not found. This script is for a Mac."

# Postgres.app's pg_dump matches its server version; fall back to whatever is on PATH.
PG_DUMP=pg_dump
for p in /Applications/Postgres.app/Contents/Versions/latest/bin/pg_dump; do
  [ -x "$p" ] && PG_DUMP="$p"
done
command -v "$PG_DUMP" >/dev/null || die "pg_dump not found. Is Postgres.app installed?"

DB_URL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | head -1 | sed -E 's/^DATABASE_URL="?([^"]*)"?$/\1/; s/\?schema=public$//')"
[ -n "$DB_URL" ] || die "DATABASE_URL is missing from .env"

echo "Choose a password for this backup. You need it to open the backup later: write it down"
echo "somewhere safe. Without it the backup cannot be opened by anyone, including you."
while :; do
  read -rsp "Backup password (at least 8 characters): " PW; echo
  [ "${#PW}" -ge 8 ] || { echo "Too short. Try again."; continue; }
  read -rsp "Type it again: " PW2; echo
  [ "$PW" = "$PW2" ] && break
  echo "They do not match. Try again."
done
unset PW2

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/$NAME" "$OUT_DIR"

say "Saving the database"
"$PG_DUMP" --format=custom --no-owner --no-acl --file="$WORK/$NAME/upgaming.dump" "$DB_URL" \
  || die "Could not read the database. Open Postgres.app and make sure it is running, then try again."

say "Saving uploaded files"
if [ -d "$APP_DIR/storage" ]; then
  tar -czf "$WORK/$NAME/storage.tar.gz" -C "$APP_DIR" storage
else
  echo "   (no storage folder yet, skipped)"
fi

cp "$APP_DIR/.env" "$WORK/$NAME/env-copy.txt"
cat > "$WORK/$NAME/README.txt" <<EOF
UP Gaming Store backup made $STAMP.

upgaming.dump    database: products, orders, customers, wallet, settings
storage.tar.gz   uploaded images and payment screenshots
env-copy.txt     copy of .env (secret keys: never share or upload anywhere public)

To put this on a server:
  sudo bash /srv/upgamingstore/scripts/server-import.sh upgaming.dump storage.tar.gz
EOF

say "Locking it with your password (AES-256)"
printf '%s' "$PW" | hdiutil create -quiet -encryption AES-256 -stdinpass \
  -volname "$NAME" -srcfolder "$WORK/$NAME" -format UDZO "$OUT_DIR/$NAME.dmg"
unset PW

SIZE="$(du -h "$OUT_DIR/$NAME.dmg" | cut -f1)"
echo
printf '\033[1;32mDone.\033[0m Backup: %s (%s)\n' "$OUT_DIR/$NAME.dmg" "$SIZE"
echo "Now copy that file to Google Drive, iCloud Drive or a USB drive."
open "$OUT_DIR" 2>/dev/null || true
