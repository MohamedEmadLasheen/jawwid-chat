set -euo pipefail
cd /srv/jawwid; set -a; . ./.env; set +a
export PGPASSWORD="$APP_DB_PASSWORD"
export PSQL="docker exec -i -e PGPASSWORD jawwid-postgres psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U $APP_DB_USER -d $POSTGRES_DB"
sup() { docker exec -i jawwid-postgres psql -U postgres -d "$POSTGRES_DB" -qtAc "alter role $APP_DB_USER $1"; }
trap 'sup NOSUPERUSER; echo "superuser revoked (trap)"' EXIT
sup SUPERUSER
bash app/scripts/db/preflight-role-capability.sh 2>&1 | tail -3
bash app/scripts/db/apply.sh 2>&1 | tail -5
echo "applied: $($PSQL -qtAc 'select count(*) from chat.schema_migrations')"
