#!/usr/bin/env bash
# Encrypted logical backup of jawwid_chat. Runs every 6 hours from jawwid-backup.timer.
#   pg_dump (custom format) | openssl AES-256 (PBKDF2) -> /srv/jawwid/backups/*.dump.enc
# The passphrase comes from /srv/jawwid/.env and is never printed or put on a command line.
set -euo pipefail
ROOT=/srv/jawwid
OUT="$ROOT/backups"
KEEP_DAYS=7
ENV_FILE="${JAWWID_ENV_FILE:-$ROOT/.env}"
set -a; . "$ENV_FILE"; set +a
: "${BACKUP_ENCRYPTION_PASSPHRASE:?not set in .env}"
[ "$BACKUP_ENCRYPTION_PASSPHRASE" != "CHANGE_ME" ] || { echo "backup: BACKUP_ENCRYPTION_PASSPHRASE is still a placeholder" >&2; exit 1; }
mkdir -p "$OUT"; chmod 700 "$OUT"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$OUT/jawwid_chat-$stamp.dump.enc"
tmp="$final.partial"
trap 'rm -f -- "${tmp:?}"' EXIT
# pipefail: a failed pg_dump fails the run instead of leaving an empty "backup".
docker exec -i jawwid-postgres pg_dump -U postgres -d "${POSTGRES_DB:-jawwid_chat}" -Fc \
  | BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASS > "$tmp"
size="$(stat -c %s "$tmp")"
[ "$size" -gt 1024 ] || { echo "backup: output is only $size bytes, refusing to keep it" >&2; exit 1; }
mv "$tmp" "$final"; chmod 600 "$final"
sha256sum "$final" | awk '{print $1}' > "$final.sha256"
echo "backup: wrote $final ($size bytes)"
# Prune: anything older than $KEEP_DAYS days (local copies only; keep the bucket's own lifecycle rules for the rest).
find "${OUT:?}" -maxdepth 1 -type f \( -name 'jawwid_chat-*.dump.enc' -o -name 'jawwid_chat-*.dump.enc.sha256' \) -mtime +"$KEEP_DAYS" -delete

# ---------------------------------------------------------------------------
# Off-box copy: Backblaze B2 through its S3-compatible API, with rclone in a throwaway container.
# The credentials come from .env and reach the container by NAME (-e NAME), never as a command-line value.
# A missing or placeholder setting, an upload error or a size mismatch makes this script exit 1 AFTER the local
# archive is safely written, so a broken off-box copy is loud (the systemd unit fails) and never silent.
# Objects land in  <bucket>/postgres/<archive name>  (plus its .sha256).
# ---------------------------------------------------------------------------
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1}"
upload_to_b2() {
  local v val
  for v in B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET B2_REGION B2_ENDPOINT; do
    val="${!v:-}"
    if [ -z "$val" ] || [ "$val" = "CHANGE_ME" ]; then
      echo "backup: $v is not configured in $ENV_FILE; the archive was NOT copied off this box" >&2; return 1
    fi
  done
  export RCLONE_CONFIG_B2S3_TYPE=s3 RCLONE_CONFIG_B2S3_PROVIDER=Other RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET=true \
         RCLONE_CONFIG_B2S3_ENDPOINT="$B2_ENDPOINT" RCLONE_CONFIG_B2S3_REGION="$B2_REGION" \
         RCLONE_CONFIG_B2S3_ACCESS_KEY_ID="$B2_KEY_ID" RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
  local base dest rc_run
  base="$(basename "$final")"; dest="b2s3:$B2_BUCKET/postgres"
  rc_run() { docker run --rm -e RCLONE_CONFIG_B2S3_TYPE -e RCLONE_CONFIG_B2S3_PROVIDER -e RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET \
               -e RCLONE_CONFIG_B2S3_ENDPOINT -e RCLONE_CONFIG_B2S3_REGION -e RCLONE_CONFIG_B2S3_ACCESS_KEY_ID \
               -e RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY -v "$OUT:/data:ro" "$RCLONE_IMAGE" "$@"; }
  rc_run copyto "/data/$base" "$dest/$base" --s3-no-head-object >/dev/null 2>&1 \
    || { echo "backup: upload of $base to the bucket FAILED" >&2; return 1; }
  rc_run copyto "/data/$base.sha256" "$dest/$base.sha256" >/dev/null 2>&1 \
    || { echo "backup: upload of $base.sha256 FAILED" >&2; return 1; }
  # Verify from the bucket side: the object must be listed there with the size we wrote.
  local remote_size
  remote_size="$(rc_run lsf --format s "$dest/$base" 2>/dev/null | tr -d '[:space:]')"
  if [ "$remote_size" != "$size" ]; then
    echo "backup: the bucket lists $base as '${remote_size:-nothing}' bytes, expected $size" >&2; return 1
  fi
  echo "backup: uploaded $B2_BUCKET/postgres/$base ($remote_size bytes, verified by listing the bucket)"
}
upload_failed=0
upload_to_b2 || upload_failed=1
exit "$upload_failed"
