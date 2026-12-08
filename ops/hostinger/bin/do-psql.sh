#!/usr/bin/env bash
# psql against the DigitalOcean database; credentials come from /srv/jawwid/.env.fromdo (DATABASE_URL), never printed.
# READ-ONLY by default (the session is forced read-only). DO_PSQL_WRITE=1 lifts that, for the cutover freeze/unfreeze only.
set -euo pipefail
URI="$(python3 -c 'import json;print(json.load(open("/srv/jawwid/.env.fromdo"))["DATABASE_URL"],end="")')"
OPTS="-c statement_timeout=${DO_PSQL_TIMEOUT_MS:-120000}"
[ "${DO_PSQL_WRITE:-0}" = 1 ] || OPTS="$OPTS -c default_transaction_read_only=on"
REMOTE_URI="$URI" PGOPTIONS="$OPTS" exec docker exec -e REMOTE_URI -e PGOPTIONS -i jawwid-postgres \
  sh -c 'exec psql "$REMOTE_URI" -v ON_ERROR_STOP=1 "$@"' sh "$@"
