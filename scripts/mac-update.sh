#!/bin/bash
# Brings the newest code from GitHub onto this Mac and rebuilds it.
# Your .env (keys), storage/ (uploaded screenshots and images) and the database are never touched;
# database changes are applied with `prisma migrate deploy`, which only adds what a new version needs.
#
# Usage:  bash scripts/mac-update.sh        then start as usual:  bash scripts/mac-start.sh
set -uo pipefail

REPO="sy8671877-wq/UPGAMINGSTORE"
BRANCH="${UPG_BRANCH:-claude/vigilant-volta-2gzar2}"
cd "$(dirname "$0")/.." || exit 1
PROJECT="$(pwd)"
WORK="$HOME/Downloads/upg-latest"
say() { printf '\n\033[1;35m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }

[ -f .env ] || die "No .env in $PROJECT. Run this from your store folder."

say "Downloading the newest code ($BRANCH)…"
rm -rf "$WORK" && mkdir -p "$WORK" || die "Could not prepare $WORK."
curl -fL --retry 3 -o "$WORK/code.zip" "https://github.com/$REPO/archive/refs/heads/$BRANCH.zip" || die "Download failed. Check the internet connection."

say "Unpacking…"
if command -v ditto >/dev/null; then ditto -x -k "$WORK/code.zip" "$WORK"; else unzip -q "$WORK/code.zip" -d "$WORK"; fi || die "Could not unpack the download."
SRC="$(find "$WORK" -mindepth 1 -maxdepth 1 -type d | head -1)"
[ -n "$SRC" ] && [ -f "$SRC/package.json" ] && [ -d "$SRC/src" ] || die "The download does not look like the store's code."

say "Copying it into $PROJECT (keeping .env, storage/ and the database)…"
rsync -a --exclude .env --exclude '.env.*' --exclude storage/ --exclude node_modules/ --exclude .next/ "$SRC/" "$PROJECT/" || die "Copy failed."

say "Installing packages…"
npm install || die "npm install failed."
say "Updating the database structure (your data stays)…"
npm run db:deploy || die "Database update failed. Is Postgres running? (Open Postgres.app.)"
say "Building (2–3 minutes)…"
npm run build || die "Build failed. Your data is safe; send a photo of the error."

printf '\n\033[1;32m✓ UPDATE_OK — now start the store:  bash scripts/mac-start.sh\033[0m\n'
