-- The TITLE of every push says "Jawwid" in English letters, in Arabic pushes too (owner, 2026-12-19). Body texts keep the
-- Arabic name. Templates are versioned and the highest active version wins (TemplateService), so this adds a NEW version
-- on top of each Arabic template whose title still spells the name in Arabic and leaves older versions as history. The
-- occasion greetings are left alone (owner-approved wording; their sender label is validated by occasion-rules.ts).
-- Forward-only and idempotent. Rollback: db/rollback/20261224100000_chat_push_brand_jawwid.down.sql.
insert into chat.notification_template (key, locale, version, title, body)
select t.key, t.locale, t.version + 1,
       regexp_replace(t.title, 'جوّيد|جَوِّد|جوِّد', 'Jawwid', 'g'),
       t.body
  from chat.notification_template t
 where t.locale = 'ar'
   and t.is_active
   and t.key !~ 'occasion'
   and t.version = (select max(v.version) from chat.notification_template v
                     where v.key = t.key and v.locale = t.locale and v.is_active)
   and t.title ~ 'جوّيد|جَوِّد|جوِّد'
on conflict (key, locale, version) do nothing;
