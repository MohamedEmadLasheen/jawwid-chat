-- Rollback of 20261209160000_chat_calls_every_staff_role.sql: remove the one bundle row it added. Those roles lose
-- calls.use again; nothing else depended on it.
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261209160000_chat_calls_every_staff_role.down.sql
select set_config('chat.pd040_catalogue_change', 'on', true);
delete from chat.legacy_permission_bundle
 where tier = 'legacy_department' and department_kind = 'none' and permission_key = 'calls.use';
select set_config('chat.pd040_catalogue_change', 'off', true);

delete from chat.schema_migrations where version = '20261209160000_chat_calls_every_staff_role';
