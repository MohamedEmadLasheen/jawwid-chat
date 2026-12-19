-- The push says "Jawwid" in English letters, in Arabic pushes too (owner, 2026-12-19): the title line of every Arabic
-- template, and the academy's name where an Arabic body spells it (the missed-call body). Templates are versioned and the
-- highest active version wins (TemplateService), so this adds a NEW version on top of each Arabic template that still
-- spells the name in Arabic and leaves the older versions as history. The occasion greetings are left alone: their
-- wording is owner-approved text and their sender label is validated by occasion-rules.ts.
-- Forward-only and idempotent (a template already saying Jawwid is not touched again).
-- Rollback: db/rollback/20261224100000_chat_push_brand_jawwid.down.sql.
insert into chat.notification_template (key, locale, version, title, body)
select t.key, t.locale, t.version + 1,
       regexp_replace(t.title, 'جوّيد|جَوِّد|جوِّد', 'Jawwid', 'g'),
       regexp_replace(t.body,  'جوّيد|جَوِّد|جوِّد', 'Jawwid', 'g')
  from chat.notification_template t
 where t.locale = 'ar'
   and t.is_active
   and t.key !~ 'occasion'
   and t.version = (select max(v.version) from chat.notification_template v
                     where v.key = t.key and v.locale = t.locale and v.is_active)
   and (t.title ~ 'جوّيد|جَوِّد|جوِّد' or t.body ~ 'جوّيد|جَوِّد|جوِّد')
on conflict (key, locale, version) do nothing;
