#!/usr/bin/env bash
# Copies the data from your Mac (database backup + uploaded files) onto the server.
# REPLACES the server's current database. Run after server-setup.sh:
#
#   sudo bash /srv/upgamingstore/scripts/server-import.sh /root/upgaming.dump /root/storage.tar.gz
#
# Make the two files on the Mac (inside the upgamingstore folder):
#   pg_dump --format=custom --no-owner --no-acl --file=upgaming.dump "postgresql://.../upgaming"
#   tar -czf storage.tar.gz storage
set -euo pipefail

APP_DIR=/srv/upgamingstore
DATA_DIR=/var/lib/upgaming
APP_USER=upgaming
SERVICE=upgamingstore

die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || die "Run as root: sudo bash $0 <db.dump> [storage.tar.gz]"
DUMP="${1:-}"
FILES="${2:-}"
[ -f "$DUMP" ] || die "Database backup not found: '${DUMP}'"
[ -z "$FILES" ] || [ -f "$FILES" ] || die "Files archive not found: '${FILES}'"
[ -f "$APP_DIR/.env" ] || die "Run server-setup.sh first."

DB_URL="$(grep -E '^DATABASE_URL=' "$APP_DIR/.env" | sed -E 's/^DATABASE_URL="?([^"]*)"?$/\1/; s/\?schema=public$//')"

read -rp "This REPLACES everything in the server's database with the Mac's data. Continue? [y/N] " yes
[[ "$yes" =~ ^[Yy] ]] || exit 1

systemctl stop "$SERVICE"
echo "==> Backing up the current server database first"
sudo -u postgres pg_dump --format=custom upgaming > "/var/backups/upgaming/before-import-$(date +%F-%H%M).dump"

echo "==> Restoring the database"
DB_NAME="$(sed -E 's#.*/([^/?]+)$#\1#' <<<"$DB_URL")"
sudo -u postgres psql -q -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)"
sudo -u postgres createdb -O "$APP_USER" "$DB_NAME"
# Restored as the app user so it owns every table.
sudo -u "$APP_USER" pg_restore --no-owner --no-acl --exit-on-error --dbname="$DB_URL" < "$DUMP"

if [ -n "$FILES" ]; then
  echo "==> Restoring uploaded files"
  tmp="$(mktemp -d)"
  tar -xzf "$FILES" -C "$tmp"
  src="$tmp/storage"; [ -d "$src" ] || src="$tmp"
  cp -a "$src/." "$DATA_DIR/storage/"
  rm -rf "$tmp"
  chown -R "$APP_USER:$APP_USER" "$DATA_DIR/storage"
fi

echo "==> Applying any newer database updates"
sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && npm run db:deploy"
systemctl start "$SERVICE"
echo "Done. Your products, orders, settings and admin logins from the Mac are now on the server."
