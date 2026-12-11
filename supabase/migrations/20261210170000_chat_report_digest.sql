-- PD-67 (lesson management, stage 6): the end-of-day digest of reports a teacher has not sent.
--
-- WHAT THIS ADDS
--   chat.report_digest              one row per teacher per local day: the digest went out. The row is the memory -- a restart, a
--                                   second worker or a re-run of the sweep cannot send the same day's digest twice.
--   chat.report_digest_due(now)     who is due: every active teacher whose own local clock (chat.teacher_zone, else the academy's
--                                   zone) has reached `lessons.report_digest_hour` today, who has not had today's digest, and who
--                                   has at least one lesson that ended with no report. A teacher with nothing missing gets nothing.
--   chat.config                     + lessons.report_digest_hour (21 = 9 pm in the teacher's own zone; outside 0-23 switches the
--                                   digest off). Manager-editable, like the apology allowance.
--   chat.notification_template      + report_digest, report_digest_named (ar, en). The push carries a count; the lock-screen
--                                   variant (names on) lists the children.
--
-- WHAT THIS DOES NOT TOUCH: lessons, reports, the counting rule, any existing function or table. Rollback:
-- db/rollback/20261210170000_chat_report_digest.down.sql.

set local lock_timeout = '5s';

insert into chat.config (key, value, scope, description) values
  ('lessons.report_digest_hour', '21'::jsonb, 'lessons',
   'PD-67: the hour (0-23) of the teacher''s own day at which she is sent the list of reports she has not sent yet. Outside 0-23: no digest. Manager-editable.')
on conflict (key) do nothing;

insert into chat.notification_template (key, locale, version, title, body) values
  ('report_digest', 'ar', 1, 'جَوِّد', 'عدد التقارير التي لم تُرسَل بعد: {count}. افتح الحصص لإرسالها.'),
  ('report_digest', 'en', 1, 'Jawwid', 'Reports still to send: {count}. Open your lessons to send them.'),
  ('report_digest_named', 'ar', 1, 'جَوِّد', 'عدد التقارير التي لم تُرسَل بعد: {count} ({child}).'),
  ('report_digest_named', 'en', 1, 'Jawwid', 'Reports still to send: {count} ({child}).')
on conflict (key, locale, version) do nothing;

create table chat.report_digest (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  teacher_id      uuid not null references chat.teacher (id) on delete cascade,
  local_day       date not null,
  missing_count   integer not null check (missing_count > 0),
  sent_at         timestamptz not null default now(),
  constraint report_digest_once_a_day unique (teacher_id, local_day)
);
comment on table chat.report_digest is
  'PD-67: the end-of-day digest of unsent reports went to this teacher on this local day. One per teacher per day.';
alter table chat.report_digest enable row level security;
revoke all on chat.report_digest from public, anon, authenticated, chat_app;

create or replace function chat.report_digest_due(p_now timestamptz default now())
returns table (teacher_id uuid, organization_id uuid, local_day date, missing integer, names text[], oldest timestamptz)
language sql
stable
set search_path = chat, pg_temp
as $$
  with cfg as (select chat.config_num('lessons.report_digest_hour') as hour),
  t as (
    select te.id, te.organization_id,
           coalesce(chat.teacher_zone(te.id),
                    (select c.value #>> '{}' from chat.config c where c.key = 'schedule.timezone'),
                    'Africa/Cairo') as zone
      from chat.teacher te
     where te.is_active
  ), due as (
    select t.id, t.organization_id, (p_now at time zone t.zone)::date as day
      from t, cfg
     where cfg.hour between 0 and 23
       and extract(hour from (p_now at time zone t.zone)) >= cfg.hour
  )
  select d.id, d.organization_id, d.day, count(*)::int,
         array_agg(coalesce(lr.name, '') order by l.ends_at),
         min(l.ends_at)
    from due d
    join chat.lesson l on l.teacher_id = d.id and l.outcome is null and l.ends_at < p_now and l.kind <> 'trial'
    left join chat.learner lr on lr.id = l.learner_id
   where not exists (select 1 from chat.report_digest r where r.teacher_id = d.id and r.local_day = d.day)
   group by d.id, d.organization_id, d.day;
$$;
revoke all on function chat.report_digest_due(timestamptz) from public;
grant execute on function chat.report_digest_due(timestamptz) to chat_app;
