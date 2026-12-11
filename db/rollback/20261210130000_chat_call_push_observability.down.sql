-- Rollback of 20261210130000_chat_call_push_observability.sql: drops the two record tables and the reported device state.
-- Nothing else reads them; the API change that writes them is rolled back with it. DESTRUCTIVE for the records themselves.
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261210130000_chat_call_push_observability.down.sql
drop table if exists chat.call_ring_report;
drop table if exists chat.push_attempt;
alter table chat.device_token
  drop column if exists app_version,
  drop column if exists build_sha,
  drop column if exists notifications_enabled,
  drop column if exists call_channel_importance,
  drop column if exists call_channel_sound,
  drop column if exists ringer_mode,
  drop column if exists dnd_filter,
  drop column if exists full_screen_ok,
  drop column if exists state_reported_at;
