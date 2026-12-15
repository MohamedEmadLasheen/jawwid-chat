-- PD-74 phase 2: the greeting texts, and the switch that ships OFF.
--   * Templates (Arabic primary, English): the push text (occasion_birthday, occasion_anniversary) and the Center text
--     (inbox.occasion_birthday, inbox.occasion_anniversary), version 1. {sender} is "جَوِّد" / "Jawwid" (to staff: "إدارة جَوِّد" /
--     "Jawwid management"); {name} is the person greeted; {duration} is "سنة كاملة" for one year and follows the number after
--     that. An administrator edits them in Admin Web; a save adds a new version, never rewrites one.
--   * chat.config occasions.greetings_enabled = false: nothing is sent until the super admin turns it on.
-- The academy's Arabic name is written exactly "جَوِّد" (with its diacritics) in every Arabic text.
-- Forward-only. Rollback: db/rollback/20261215110000_chat_occasion_greetings.down.sql (run it only after the API of this change is rolled back).
do $pre$
begin
  if to_regclass('chat.notification_template') is null or to_regclass('chat.config') is null then
    raise exception 'occasion greetings precondition failed: notification_template or config missing';
  end if;
  if to_regclass('chat.person_occasion') is null then
    raise exception 'occasion greetings precondition failed: chat.person_occasion missing (20261215100000)';
  end if;
end
$pre$;

insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('occasion_birthday', 'ar', '{sender}', 'بارك الله في عمرك يا {name}، وجعله عمرًا في طاعته ومع كتابه.'),
    ('occasion_birthday', 'en', '{sender}', 'May Allah bless your life, {name}, and make it a life of obedience to Him and of companionship with His Book.'),
    ('inbox.occasion_birthday', 'ar', '{sender}', 'بارك الله في عمرك يا {name}، وجعله عمرًا في طاعته ومع كتابه.'),
    ('inbox.occasion_birthday', 'en', '{sender}', 'May Allah bless your life, {name}, and make it a life of obedience to Him and of companionship with His Book.'),
    ('occasion_anniversary', 'ar', '{sender}', '{duration} مع جَوِّد يا {name}، جزاكم الله خيرًا، ونسأل الله أن يجعل القرآن ربيع قلوبكم.'),
    ('occasion_anniversary', 'en', '{sender}', '{duration} with Jawwid, {name}. May Allah reward you with goodness, and make the Quran the spring of your hearts.'),
    ('inbox.occasion_anniversary', 'ar', '{sender}', '{duration} مع جَوِّد يا {name}، جزاكم الله خيرًا، ونسأل الله أن يجعل القرآن ربيع قلوبكم.'),
    ('inbox.occasion_anniversary', 'en', '{sender}', '{duration} with Jawwid, {name}. May Allah reward you with goodness, and make the Quran the spring of your hearts.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

insert into chat.config (key, value, scope, description)
values ('occasions.greetings_enabled', 'false'::jsonb, 'global', 'PD-74: automatic birthday and join-anniversary greetings. Off until the super admin turns it on in Admin Web (Occasions).')
on conflict (key) do nothing;

do $assert$
begin
  if (select count(*) from chat.notification_template where key in ('occasion_birthday', 'occasion_anniversary', 'inbox.occasion_birthday', 'inbox.occasion_anniversary')) < 8 then
    raise exception 'occasion templates were not seeded';
  end if;
  if exists (select 1 from chat.notification_template where key like '%occasion_%' and (title like '%جويد%' or body like '%جويد%')) then
    raise exception 'an occasion template misspells the academy name';
  end if;
  if (select value from chat.config where key = 'occasions.greetings_enabled') is distinct from 'false'::jsonb then
    raise exception 'occasions.greetings_enabled must ship false';
  end if;
end
$assert$;
