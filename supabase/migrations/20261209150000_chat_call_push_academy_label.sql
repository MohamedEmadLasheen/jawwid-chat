-- The locked-phone call card and the call push name the ACADEMY, never a person (owner, 2026-12-09; the 2026-10-14 push
-- privacy rule stands): the academy's name with its check when the SERVER says the caller is the official academy account,
-- a neutral label otherwise, and "Incoming voice call" beneath either. The caller's own name and role appear only inside
-- the app, on the in-app call screen.
--
-- Two template changes, both versioned (nothing deleted or rewritten):
--   * incoming_call_academy (new key): "Jawwid Academy ✓" / "Incoming voice call". Chosen by the outbox worker from
--     chat.staff.is_official_academy -- never by a name.
--   * incoming_call (a new version): the neutral label "Jawwid" / "جَوِّد" and the same state line.
-- Forward-only. Rollback: db/rollback/20261209150000_chat_call_push_academy_label.down.sql.
do $pre$
begin
  if to_regclass('chat.notification_template') is null then
    raise exception 'call push label precondition failed: chat.notification_template missing';
  end if;
end
$pre$;

insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale,
       coalesce((select max(t.version) from chat.notification_template t where t.key = v.key and t.locale = v.locale), 0) + 1,
       v.title, v.body
  from (values
    ('incoming_call_academy', 'en', 'Jawwid Academy ✓', 'Incoming voice call'),
    ('incoming_call_academy', 'ar', 'Jawwid Academy ✓', 'مكالمة صوتية واردة'),
    ('incoming_call',         'en', 'Jawwid',            'Incoming voice call'),
    ('incoming_call',         'ar', 'جَوِّد',             'مكالمة صوتية واردة')
  ) as v(key, locale, title, body)
 where not exists (
   select 1 from chat.notification_template t
    where t.key = v.key and t.locale = v.locale and t.title = v.title and t.body = v.body and t.is_active);

-- Prove it: what a call push renders names nobody.
do $assert$
declare
  v_bad text;
begin
  select string_agg(t.key || '/' || t.locale, ', ') into v_bad
    from (select distinct on (key, locale) key, locale, title, body
            from chat.notification_template
           where is_active and key in ('incoming_call', 'incoming_call_academy')
           order by key, locale, version desc) t
   where t.title ~ '\{\w+\}' or t.body ~ '\{\w+\}';
  if v_bad is not null then
    raise exception 'call push label: an active call template still carries a placeholder: %', v_bad;
  end if;
end
$assert$;
