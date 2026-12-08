#!/usr/bin/env bash
# Apply the migrations of a release checkout that are not yet in chat.schema_migrations, then load the pinned Quran text.
# Does nothing (and does not touch any role) when nothing is pending. Called by deploy.sh; can be run by hand.
#   deploy-migrate.sh <release-dir>          apply
#   deploy-migrate.sh <release-dir> --list   only list what is pending
# The migrations create roles and extensions, which the app role cannot do, so it is made SUPERUSER for the duration
# of the run and ALWAYS made NOSUPERUSER again (EXIT trap). Migrations run in order, each in one transaction with its ledger row.
set -Eeuo pipefail
REL="${1:?usage: deploy-migrate.sh <release-dir> [--list]}"
cd /srv/jawwid; set -a; . ./.env; set +a
PG() { docker exec -i jawwid-postgres psql -U postgres -v ON_ERROR_STOP=1 -qtA "$@"; }
[ -d "$REL/supabase/migrations" ] || { echo "migrate: $REL has no supabase/migrations" >&2; exit 1; }
files="$(find "$REL/supabase/migrations" -maxdepth 1 -name '*.sql' -printf '%f\n' | sed 's/\.sql$//' | sort)"
applied="$(PG -d "$POSTGRES_DB" -c 'select version from chat.schema_migrations' | sort)"
pending="$(comm -23 <(printf '%s\n' "$files") <(printf '%s\n' "$applied"))"
# A migration the database has applied but this checkout lacks means the checkout is OLDER than the database (a rollback).
# Forward-only migrations keep older code working (CUTOVER.md); say so and carry on.
unknown="$(comm -13 <(printf '%s\n' "$files") <(printf '%s\n' "$applied") | wc -l)"
[ "$unknown" = 0 ] || echo "migrate: note: the database holds $unknown migration(s) this release does not have (an older release; nothing is undone)"
if [ -z "$pending" ]; then echo "migrate: none pending"; else echo "migrate: $(printf '%s\n' "$pending" | wc -l) pending:"; printf '  %s\n' $pending; fi
[ "${2:-}" = "--list" ] && exit 0
export PGPASSWORD="$APP_DB_PASSWORD"
export PSQL="docker exec -i -e PGPASSWORD jawwid-postgres psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U $APP_DB_USER -d $POSTGRES_DB"
if [ -n "$pending" ]; then
  sup() { docker exec -i jawwid-postgres psql -U postgres -d "$POSTGRES_DB" -qtAc "alter role $APP_DB_USER $1" >/dev/null; }
  trap 'sup NOSUPERUSER; echo "migrate: app role is NOSUPERUSER again"' EXIT
  sup SUPERUSER
  bash "$REL/scripts/db/preflight-role-capability.sh" | tail -1
  MIGRATIONS_DIR="$REL/supabase/migrations" bash "$REL/scripts/db/apply.sh" | grep -v '^  skip'
  echo "migrate: $(PG -d "$POSTGRES_DB" -c 'select count(*) from chat.schema_migrations') migrations in the ledger"
fi
bash "$REL/scripts/db/load-quran.sh" 2>&1 | tail -2
