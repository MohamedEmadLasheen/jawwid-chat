-- Rollback of 20261209150000_chat_call_push_academy_label.sql: DEACTIVATE (never delete) the rows it added, so the
-- previous generic incoming_call version renders again. The incoming_call_academy key is simply no longer chosen once
-- the worker change is rolled back with it.
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261209150000_chat_call_push_academy_label.down.sql
update chat.notification_template t
   set is_active = false
  from (values
    ('incoming_call_academy', 'en', 'Jawwid Academy ✓', 'Incoming voice call'),
    ('incoming_call_academy', 'ar', 'Jawwid Academy ✓', 'مكالمة صوتية واردة'),
    ('incoming_call',         'en', 'Jawwid',            'Incoming voice call'),
    ('incoming_call',         'ar', 'جَوِّد',             'مكالمة صوتية واردة')
  ) as v(key, locale, title, body)
 where t.key = v.key and t.locale = v.locale and t.title = v.title and t.body = v.body;

delete from chat.schema_migrations where version = '20261209150000_chat_call_push_academy_label';
