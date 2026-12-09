-- The push the covering person receives says whom she covers and never until when (owner, 2026-12-08). Templates are
-- versioned and the highest version wins (TemplateService), so this adds version 2 and leaves version 1 as history.
-- Forward-only and idempotent. Rollback: db/rollback/20261208160000_chat_cover_notice_no_date.down.sql.
insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 2, v.title, v.body
  from (values
    ('cover_started', 'en', 'Jawwid', 'You''re covering {supervisor}''s {families} families.'),
    ('cover_started', 'ar', 'جَوِّد', 'أنت تغطي عائلات {supervisor} ({families}).')
  ) as v(key, locale, title, body)
 where not exists (
   select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale and t.version = 2);
