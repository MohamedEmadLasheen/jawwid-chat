#!/usr/bin/env bash
# Reads the Backblaze bucket from the bucket side, with the credentials in /srv/jawwid/.env (never printed).
#   b2.sh ls                     list objects: size, time, key
#   b2.sh get <key> <dest-dir>   download one object (key as listed, e.g. postgres/jawwid_chat-<stamp>.dump.enc)
#   b2.sh put <file> <key>       upload one file
set -euo pipefail
ENV_FILE="${JAWWID_ENV_FILE:-/srv/jawwid/.env}"
set -a; . "$ENV_FILE"; set +a
for v in B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET B2_REGION B2_ENDPOINT; do
  val="${!v:-}"; { [ -n "$val" ] && [ "$val" != CHANGE_ME ]; } || { echo "b2.sh: $v is not configured" >&2; exit 1; }
done
export RCLONE_CONFIG_B2S3_TYPE=s3 RCLONE_CONFIG_B2S3_PROVIDER=Other RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET=true \
       RCLONE_CONFIG_B2S3_ENDPOINT="$B2_ENDPOINT" RCLONE_CONFIG_B2S3_REGION="$B2_REGION" \
       RCLONE_CONFIG_B2S3_ACCESS_KEY_ID="$B2_KEY_ID" RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY="$B2_APPLICATION_KEY"
RC=(docker run --rm -e RCLONE_CONFIG_B2S3_TYPE -e RCLONE_CONFIG_B2S3_PROVIDER -e RCLONE_CONFIG_B2S3_NO_CHECK_BUCKET
    -e RCLONE_CONFIG_B2S3_ENDPOINT -e RCLONE_CONFIG_B2S3_REGION -e RCLONE_CONFIG_B2S3_ACCESS_KEY_ID -e RCLONE_CONFIG_B2S3_SECRET_ACCESS_KEY)
IMG="${RCLONE_IMAGE:-rclone/rclone:1}"
case "${1:-}" in
  ls)  "${RC[@]}" "$IMG" lsl "b2s3:$B2_BUCKET" ;;
  get) key="${2:?usage: b2.sh get <key> <dest-dir>}"; dest="${3:?usage: b2.sh get <key> <dest-dir>}"; mkdir -p "$dest"
       "${RC[@]}" -v "$(readlink -f "$dest"):/out" "$IMG" copyto "b2s3:$B2_BUCKET/$key" "/out/$(basename "$key")" ;;
  put) file="${2:?usage: b2.sh put <file> <key>}"; key="${3:?usage: b2.sh put <file> <key>}"
       "${RC[@]}" -v "$(dirname "$(readlink -f "$file")"):/in:ro" "$IMG" copyto "/in/$(basename "$file")" "b2s3:$B2_BUCKET/$key" >/dev/null 2>&1 ;;
  *)   echo "usage: b2.sh ls | get <key> <dest-dir> | put <file> <key>" >&2; exit 2 ;;
esac
