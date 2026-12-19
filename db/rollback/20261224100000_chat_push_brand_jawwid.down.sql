-- Rollback of 20261224100000_chat_push_brand_jawwid: removes the Arabic template versions that migration added (each is the
-- highest version of its key, and the version below it still spells the name in Arabic), so the earlier text wins again.
delete from chat.notification_template n
 where n.locale = 'ar'
   and n.key !~ 'occasion'
   and (n.title ~ 'Jawwid' or n.body ~ 'Jawwid')
   and exists (
     select 1 from chat.notification_template p
      where p.key = n.key and p.locale = n.locale and p.version = n.version - 1
        and (p.title ~ 'جوّيد|جَوِّد|جوِّد' or p.body ~ 'جوّيد|جَوِّد|جوِّد')
   );
