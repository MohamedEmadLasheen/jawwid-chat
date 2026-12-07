#!/usr/bin/env bash
# Restore an archive into this box as the live jawwid_chat. The same steps as the phase 6 import.
#   cutover-restore.sh <archive> --rehearse   restore into a scratch database, compare, drop it. Touches nothing live.
#   cutover-restore.sh <archive>              restore into jawwid_chat_import, compare with DigitalOcean (which must be frozen),
#                                             and only if EVERY table count matches: stop the api, swap names, start the api.
# The old database is kept as jawwid_chat_pre_cutover_<stamp>. Never starts the worker.
set -euo pipefail
cd /srv/jawwid; set -a; . ./.env; set +a
f="${1:?usage: cutover-restore.sh <archive.dump.enc> [--rehearse]}"; mode="${2:-}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
PG() { docker exec -i jawwid-postgres psql -U postgres -v ON_ERROR_STOP=1 -qtA "$@"; }
db=jawwid_chat_import; [ "$mode" = "--rehearse" ] && db=jawwid_chat_rehearsal
echo "== restore $(basename "$f") into $db"
PG -d postgres -c "drop database if exists $db" -c "create database $db owner $APP_DB_USER"
BACKUP_PASS="$BACKUP_ENCRYPTION_PASSPHRASE" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASS < "$f" \
  | docker exec -i jawwid-postgres pg_restore -U postgres -d "$db" --no-owner --role="$APP_DB_USER" --exit-on-error
echo "pg_restore: ok"
docker exec -i jawwid-postgres psql -U postgres -d "$db" -qtA -F '|' < /srv/jawwid/bin/counts.sql > /tmp/cut.local
/srv/jawwid/bin/do-psql.sh -qtA -F '|' < /srv/jawwid/bin/counts.sql > /tmp/cut.do
# sorted on both sides so a collation difference between the two servers cannot cause a false mismatch
sort -o /tmp/cut.do /tmp/cut.do; sort -o /tmp/cut.local /tmp/cut.local
same=1; diff /tmp/cut.do /tmp/cut.local > /tmp/cut.diff || same=0
echo "DigitalOcean: $(grep '^tables_in_chat' /tmp/cut.do) rows $(grep -v '^tables_in_chat' /tmp/cut.do | awk -F'|' '{s+=$2} END{print s}')   |   restored: $(grep '^tables_in_chat' /tmp/cut.local) rows $(grep -v '^tables_in_chat' /tmp/cut.local | awk -F'|' '{s+=$2} END{print s}')"
rm -f /tmp/cut.local /tmp/cut.do
if [ "$same" = 0 ]; then
  echo "COUNTS DIFFER (< DigitalOcean, > restored):"; head -20 /tmp/cut.diff; rm -f /tmp/cut.diff
  if [ "$mode" = "--rehearse" ]; then echo "(rehearsal: expected if DigitalOcean took writes since the archive was made)"; PG -d postgres -c "drop database $db"; exit 0; fi
  echo "ABORTING before any swap: the live api is untouched. The restored copy stays as $db for inspection." >&2; exit 1
fi
rm -f /tmp/cut.diff; echo "all table counts identical"
if [ "$mode" = "--rehearse" ]; then PG -d postgres -c "drop database $db"; echo "rehearsal database dropped"; exit 0; fi
echo "== swap (the api is down from here until it is healthy again)"
restart_api() { docker compose --profile app up -d --no-deps api >/dev/null 2>&1 || true; }
trap restart_api ERR
docker compose --profile app stop api >/dev/null
PG -d postgres -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname in ('jawwid_chat','$db') and pid <> pg_backend_pid()" >/dev/null
PG -d postgres -c "alter database jawwid_chat rename to jawwid_chat_pre_cutover_$stamp" -c "alter database $db rename to jawwid_chat"
PG -d postgres -c "alter role $APP_DB_USER in database jawwid_chat set search_path = chat, public"
trap - ERR
docker compose --profile app up -d --no-deps api >/dev/null
for i in $(seq 1 40); do [ "$(docker inspect -f '{{.State.Health.Status}}' jawwid-api)" = healthy ] && break; sleep 3; done
[ "$(docker inspect -f '{{.State.Health.Status}}' jawwid-api)" = healthy ] || {
  echo "API NOT HEALTHY. Roll back the swap with:" >&2
  echo "  docker compose --profile app stop api; docker exec jawwid-postgres psql -U postgres -d postgres -c \"alter database jawwid_chat rename to jawwid_chat_bad_$stamp\" -c \"alter database jawwid_chat_pre_cutover_$stamp rename to jawwid_chat\"; docker compose --profile app up -d --no-deps api" >&2; exit 1; }
echo "api healthy on the restored data; chat.account rows as the app role sees them: $(docker exec -e PGPASSWORD="$APP_DB_PASSWORD" jawwid-postgres psql -h 127.0.0.1 -U "$APP_DB_USER" -d jawwid_chat -qtA -c 'select count(*) from chat.account')"
echo "previous database kept as jawwid_chat_pre_cutover_$stamp"
