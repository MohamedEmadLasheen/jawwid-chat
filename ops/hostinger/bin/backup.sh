#!/usr/bin/env bash
# Encrypted backups, every 6 hours from jawwid-backup.timer and before every deploy (deploy.sh calls this script).
#   1. the database:  pg_dump (custom format) | encrypt -> /srv/jawwid/backups/jawwid_chat-<stamp>.dump.enc  -> bucket postgres/
#   2. the config:    /srv/jawwid/.env | encrypt         -> /srv/jawwid/backups/jawwid_env-<stamp>.env.enc    -> bucket config/
# Both use the SAME encrypt() below (AES-256-CBC, PBKDF2, 600000 iterations, salted) and the SAME passphrase, which comes from
# /srv/jawwid/.env and is never printed or put on a command line. A fresh machine needs the config archive: .env is in no other backup.
# Alert (optional): if .env has HEALTHCHECK_URL (a healthchecks.io ping URL), a run that ends well pings it and a run that fails pings <URL>/fail.
# healthchecks.io e-mails when a ping is reported as failed AND when an expected ping never arrives (box down, timer stopped). See DEPLOY.md.
set -euo pipefail
ROOT=/srv/jawwid
OUT="$ROOT/backups"
KEEP_DAYS=7
ENV_FILE="${JAWWID_ENV_FILE:-$ROOT/.env}"
set -a; . "$ENV_FILE"; set +a

# --- alert. Set up first, so that even an early failure (a missing passphrase, a bad config) is reported. Never prints the URL.
HC_URL="${HEALTHCHECK_URL:-}"
hc() {   # hc "" = success, hc /fail = failure. A ping that cannot be sent never fails the backup itself.
  [ -n "$HC_URL" ] || return 0
  curl -fsS -m 10 --retry 3 --retry-delay 2 -o /dev/null "${HC_URL%/}$1" 2>/dev/null || echo "backup: could not send the alert ping (the backup itself is unaffected)" >&2
}
finish() {   # one EXIT handler: remove partial files, then report the outcome. tmp / env_tmp may not exist yet on an early failure.
  local rc=$?
  if [ -n "${tmp:-}" ]; then rm -f -- "$tmp"; fi
  if [ -n "${env_tmp:-}" ]; then rm -f -- "$env_tmp"; fi
  if [ "$rc" = 0 ]; then hc ""; else hc "/fail"; fi
  exit "$rc"
}
trap finish EXIT
[ -n "$HC_URL" ] || echo "backup: HEALTHCHECK_URL is not set in .env: nothing will alert if a backup fails or stops" >&2

: "${BACKUP_ENCRYPTION_PASSPHRASE:?not set in .env}"
[ "$BACKUP_ENCRYPTION_PASSPHRASE" != "CHANGE_ME" ] || { echo "backup: BACKUP_ENCRYPTION_PASSPHRASE is still a placeholder" >&2; exit 1; }
mkdir -p "${OUT:?}"; chmod 700 "$OUT"

# The one place that encrypts. stdin -> stdout. Decrypt with: openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASS
encrypt() { BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASS; }

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$OUT/jawwid_chat-$stamp.dump.enc"; tmp="$final.partial"
env_final="$OUT/jawwid_env-$stamp.env.enc"; env_tmp="$env_final.partial"
# (the EXIT handler, finish(), is set above: it removes these partial files and sends the alert ping)

# --- 1. the database. pipefail: a failed pg_dump fails the run instead of leaving an empty "backup".
docker exec -i jawwid-postgres pg_dump -U postgres -d "${POSTGRES_DB:-jawwid_chat}" -Fc | encrypt > "$tmp"
size="$(stat -c %s "$tmp")"
[ "$size" -gt 1024 ] || { echo "backup: output is only $size bytes, refusing to keep it" >&2; exit 1; }
mv "$tmp" "$final"; chmod 600 "$final"
sha256sum "$final" | awk '{print $1}' > "$final.sha256"
echo "backup: wrote $final ($size bytes)"

# --- 2. the config (only the real .env: a test run with JAWWID_ENV_FILE never archives a stand-in)
config_size=0; have_config=0
if [ "$ENV_FILE" = "$ROOT/.env" ] && [ -s "$ROOT/.env" ]; then
  encrypt < "$ROOT/.env" > "$env_tmp"
  config_size="$(stat -c %s "$env_tmp")"
  [ "$config_size" -gt 64 ] || { echo "backup: the encrypted .env is only $config_size bytes, refusing to keep it" >&2; exit 1; }
  mv "$env_tmp" "$env_final"; chmod 600 "$env_final"
  sha256sum "$env_final" | awk '{print $1}' > "$env_final.sha256"
  have_config=1
  echo "backup: wrote $env_final ($config_size bytes)"
fi

# Prune: anything older than $KEEP_DAYS days (local copies only; keep the bucket's own lifecycle rules for the rest).
find "${OUT:?}" -maxdepth 1 -type f \( -name 'jawwid_chat-*.dump.enc' -o -name 'jawwid_chat-*.dump.enc.sha256' \
  -o -name 'jawwid_env-*.env.enc' -o -name 'jawwid_env-*.env.enc.sha256' \) -mtime +"$KEEP_DAYS" -delete

# ---------------------------------------------------------------------------
# Off-box copy: Backblaze B2 through its S3-compatible API, with rclone in a throwaway container.
# The credentials come from .env and reach the container by NAME (-e NAME), never as a command-line value.
# A missing or placeholder setting, an upload error or a size mismatch makes this script exit 1 AFTER the local
# archives are safely written, so a broken off-box copy is loud (the systemd unit fails) and never silent.
# Objects land in  <bucket>/postgres/<name>  (database) and  <bucket>/config/<name>  (.env), each with its .sha256.
# ---------------------------------------------------------------------------
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1}"
b2_ready() {
  local v val
  for v in B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET B2_REGION B2_ENDPOINT; do
    val="${!v:-}"
    if [ -z "$val" ] || [ "$val" = "CHANGE_ME" ]; then
      echo "backup: $v is not configured in $ENV_FILE; nothing was copied off this box" >&2; return 1
    fi
  done
  export RCLONE_CONFIG_B2S3_TYPE=s3 RCLONE_CONFIG_B2S3_PROVIDER=Other RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET=true \
         RCLONE_CONFIG_B2S3_ENDPOINT="$B2_ENDPOINT" RCLONE_CONFIG_B2S3_REGION="$B2_REGION" \
         RCLONE_CONFIG_B2S3_ACCESS_KEY_ID="$B2_KEY_ID" RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
}
rc_run() { docker run --rm -e RCLONE_CONFIG_B2S3_TYPE -e RCLONE_CONFIG_B2S3_PROVIDER -e RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET \
             -e RCLONE_CONFIG_B2S3_ENDPOINT -e RCLONE_CONFIG_B2S3_REGION -e RCLONE_CONFIG_B2S3_ACCESS_KEY_ID \
             -e RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY -v "$OUT:/data:ro" "$RCLONE_IMAGE" "$@"; }
# upload_to_b2 <file in $OUT> <bucket folder> <expected size>: the file and its .sha256, then a listing from the bucket side.
upload_to_b2() {
  local file="$1" folder="$2" want="$3" base dest remote_size
  base="$(basename "$file")"; dest="b2s3:$B2_BUCKET/$folder"
  rc_run copyto "/data/$base" "$dest/$base" --s3-no-head-object >/dev/null 2>&1 \
    || { echo "backup: upload of $base to the bucket FAILED" >&2; return 1; }
  rc_run copyto "/data/$base.sha256" "$dest/$base.sha256" >/dev/null 2>&1 \
    || { echo "backup: upload of $base.sha256 FAILED" >&2; return 1; }
  remote_size="$(rc_run lsf --format s "$dest/$base" 2>/dev/null | tr -d '[:space:]')"
  if [ "$remote_size" != "$want" ]; then
    echo "backup: the bucket lists $base as '${remote_size:-nothing}' bytes, expected $want" >&2; return 1
  fi
  echo "backup: uploaded $B2_BUCKET/$folder/$base ($remote_size bytes, verified by listing the bucket)"
}
failed=0
if b2_ready; then
  upload_to_b2 "$final" postgres "$size" || failed=1
  if [ "$have_config" = 1 ]; then upload_to_b2 "$env_final" config "$config_size" || failed=1; fi
else
  failed=1
fi
exit "$failed"
