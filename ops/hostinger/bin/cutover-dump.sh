#!/usr/bin/env bash
# Final dump of the DigitalOcean database -> an encrypted archive here (and in the bucket). Read-only on DigitalOcean.
#   cutover-dump.sh --check   only the connectivity probe: database name and chat.account rows
#   cutover-dump.sh           the dump
set -euo pipefail
cd /srv/jawwid; set -a; . ./.env; set +a
if [ "${1:-}" = "--check" ]; then
  /srv/jawwid/bin/do-psql.sh -qtA -F '|' -c "select current_database(), (select count(*) from chat.account)"; exit 0
fi
URI="$(python3 -c 'import json;print(json.load(open("/srv/jawwid/.env.fromdo"))["DATABASE_URL"],end="")')"
ts="$(date -u +%Y%m%dT%H%M%SZ)"; out="/srv/jawwid/backups/final-do-$ts.dump.enc"; tmp="$out.partial"
trap 'rm -f -- "${tmp:?}"' EXIT
REMOTE_URI="$URI" BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" bash -c '
  set -o pipefail
  docker exec -e REMOTE_URI jawwid-postgres sh -c "pg_dump \"\$REMOTE_URI\" -Fc --no-password" \
   | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASS' > "$tmp"
[ "$(stat -c %s "$tmp")" -gt 100000 ] || { echo "dump is suspiciously small, refusing" >&2; exit 1; }
mv "$tmp" "$out"; chmod 600 "$out"; sha256sum "$out" | cut -d' ' -f1 > "$out.sha256"
# Verify by listing the decrypted archive FROM A FILE: pg_restore -l reading a pipe prints "error writing output file".
vt="$(mktemp /tmp/verify.XXXXXX)"; chmod 600 "$vt"; trap 'rm -f -- "${tmp:?}" "${vt:?}"' EXIT
BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASS < "$out" > "$vt"
n="$(docker exec -i jawwid-postgres pg_restore -l < "$vt" | grep -cE '^[0-9]+; ')"
[ "$n" -gt 1000 ] || { echo "pg_restore -l lists only $n entries, refusing" >&2; exit 1; }
echo "dump: $out ($(stat -c %s "$out") bytes, $n TOC entries, sha256 $(cat "$out.sha256" | cut -c1-12)...)"
if /srv/jawwid/bin/b2.sh put "$out" "postgres/$(basename "$out")" && /srv/jawwid/bin/b2.sh put "$out.sha256" "postgres/$(basename "$out").sha256"; then
  echo "copied to the bucket: postgres/$(basename "$out")"; else echo "WARNING: bucket copy failed (the local archive is fine)" >&2; fi
