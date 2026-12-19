-- Rollback of 20261224100000_chat_push_brand_jawwid: the Arabic templates' titles spell the name in Arabic again (the
-- canonical spelling, جَوِّد). English templates and the occasion greetings were never touched.
update chat.notification_template
   set title = replace(title, 'Jawwid', 'جَوِّد')
 where locale = 'ar'
   and key !~ 'occasion'
   and title like '%Jawwid%';
