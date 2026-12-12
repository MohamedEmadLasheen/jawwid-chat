-- A teacher's time is flexible: only a lesson the teacher already has closes a time (owner, 2026-12-12).
--
-- BEFORE (20261207130000): a teacher could be given a weekly or one-off time only inside her availability windows,
-- or -- with none -- only if a work pattern was in force; a teacher with neither could be given nothing
-- ("set her availability first"), and a day off closed the whole day.
--
-- NOW: nothing about working hours decides whether a time is open.
--   chat.teacher_bookable_windows(teacher)  every day, all day, for every teacher, in the zone of her latest work
--                                           pattern, else the academy's zone (chat.config schedule.timezone), else Cairo.
--                                           Availability rows and shift hours are NOT read.
--   chat.teacher_free_slots                 no longer skips a teacher's day off (booked time still closes a start).
--   chat.teacher_free_weekly_slots          unchanged: it reads the windows above, so every weekday and time is a
--                                           candidate and only another standing weekly lesson of the teacher closes it.
--   chat.teacher_setup_state                unchanged: `availability` is "a weekly time can be set", now always true.
-- The working-hours tables (chat.teacher_availability, its archive, chat.teacher_work_pattern, chat.teacher_day_off)
-- keep their rows, readable for reporting; nothing here depends on them.
-- No table, column, constraint or data changes. Idempotent (create or replace).
-- Rollback: db/rollback/20261212100000_chat_teacher_time_is_flexible.down.sql restores the 20261207130000 bodies.

create or replace function chat.teacher_bookable_windows(p_teacher uuid)
returns table (weekday smallint, start_minute integer, end_minute integer, timezone text, source text)
language sql
stable
set search_path = chat, pg_temp
as $$
  select d::smallint, 0, 1440,
         coalesce(
           (select p.timezone from chat.teacher_work_pattern p
             where p.teacher_id = p_teacher
             order by p.valid_from desc limit 1),
           (select c.value #>> '{}' from chat.config c where c.key = 'schedule.timezone'),
           'Africa/Cairo'),
         'open'::text
    from generate_series(1, 7) d;
$$;

comment on function chat.teacher_bookable_windows(uuid) is
  'Every day, all day, for every teacher (owner, 2026-12-12: only a lesson the teacher already has closes a time). The zone is that of her latest work pattern, else the academy''s. Availability rows and shift hours are never read.';

create or replace function chat.teacher_free_slots(
  p_teacher uuid, p_from timestamptz, p_until timestamptz, p_duration integer, p_step integer
)
returns table (starts_at timestamptz)
language sql
stable
set search_path = chat, pg_temp
as $$
  with w as (
    select * from chat.teacher_bookable_windows(p_teacher)
  ),
  tz as (
    select min(w.timezone) as name from w
  ),
  days as (
    select d::date as day
      from tz, generate_series((p_from at time zone tz.name)::date, (p_until at time zone tz.name)::date, interval '1 day') d
     where tz.name is not null
  ),
  candidates as (
    select ((days.day + make_interval(mins => m)) at time zone w.timezone) as starts_at
      from days
      join w on w.weekday = extract(isodow from days.day)
      cross join lateral generate_series(w.start_minute, w.end_minute - p_duration, p_step) m
  )
  select c.starts_at
    from candidates c
   where c.starts_at >= p_from
     and c.starts_at < p_until
     and not exists (
       select 1 from chat.lesson l
        where l.teacher_id = p_teacher
          and (l.outcome is null or l.outcome in ('held', 'student_no_show', 'teacher_no_show'))
          and tstzrange(l.starts_at, l.ends_at) && tstzrange(c.starts_at, c.starts_at + make_interval(mins => p_duration)))
   order by c.starts_at;
$$;

revoke all on function chat.teacher_bookable_windows(uuid) from public;
revoke all on function chat.teacher_free_slots(uuid, timestamptz, timestamptz, integer, integer) from public;
