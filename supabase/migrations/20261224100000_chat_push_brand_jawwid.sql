-- The TITLE of every push says "Jawwid" in English letters, in Arabic pushes too (owner, 2026-12-19). Body texts keep the
-- Arabic name. Only the title column of the Arabic templates is rewritten, in place: no new version, so the set of
-- template rows and every body stay exactly as they were. The occasion greetings are left alone (owner-approved wording;
-- their sender label is validated by occasion-rules.ts). Idempotent (a title already saying Jawwid does not match).
-- Rollback: db/rollback/20261224100000_chat_push_brand_jawwid.down.sql.
update chat.notification_template
   set title = regexp_replace(title, 'جوّيد|جَوِّد|جوِّد', 'Jawwid', 'g')
 where locale = 'ar'
   and key !~ 'occasion'
   and title ~ 'جوّيد|جَوِّد|جوِّد';
