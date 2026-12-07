#!/usr/bin/env bash
# Encrypted logical backup of jawwid_chat. Runs every 6 hours from jawwid-backup.timer.
#   pg_dump (custom format) | openssl AES-256 (PBKDF2) -> /srv/jawwid/backups/*.dump.enc
# The passphrase comes from /srv/jawwid/.env and is never printed or put on a command line.
set -euo pipefail
ROOT=/srv/jawwid
OUT="$ROOT/backups"
KEEP_DAYS=7
set -a; . "$ROOT/.env"; set +a
: "${BACKUP_ENCRYPTION_PASSPHRASE:?not set in .env}"
[ "$BACKUP_ENCRYPTION_PASSPHRASE" != "CHANGE_ME" ] || { echo "backup: BACKUP_ENCRYPTION_PASSPHRASE is still a placeholder" >&2; exit 1; }
mkdir -p "$OUT"; chmod 700 "$OUT"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$OUT/jawwid_chat-$stamp.dump.enc"
tmp="$final.partial"
trap 'rm -f "$tmp"' EXIT
# pipefail: a failed pg_dump fails the run instead of leaving an empty "backup".
docker exec -i jawwid-postgres pg_dump -U postgres -d "${POSTGRES_DB:-jawwid_chat}" -Fc \
  | BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASS > "$tmp"
size="$(stat -c %s "$tmp")"
[ "$size" -gt 1024 ] || { echo "backup: output is only $size bytes, refusing to keep it" >&2; exit 1; }
mv "$tmp" "$final"; chmod 600 "$final"
sha256sum "$final" | awk '{print $1}' > "$final.sha256"
echo "backup: wrote $final ($size bytes)"
# Prune: anything older than $KEEP_DAYS days.
find "$OUT" -maxdepth 1 -type f \( -name 'jawwid_chat-*.dump.enc' -o -name 'jawwid_chat-*.dump.enc.sha256' \) -mtime +"$KEEP_DAYS" -delete

# ---------------------------------------------------------------------------
# TODO(B2): off-box copy to Backblaze B2. NOT IMPLEMENTED, NO ACCOUNT OR KEY EXISTS.
# Until this is done the only copies are on this same disk, so a lost VPS loses
# the backups too. When the owner creates the bucket and an application key:
#   1. put B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET in /srv/jawwid/.env
#   2. upload "$final" (and its .sha256) here, e.g. with the b2 CLI or rclone
#   3. fail this script if the upload fails
# ---------------------------------------------------------------------------
