-- Rollback of 20261212100000_chat_teacher_time_is_flexible.sql.
-- Restores the bodies of 20261207130000_chat_teacher_bookable_hours.sql VERBATIM: availability windows (else an
-- in-force work pattern) bound the bookable times again, and a day off closes its day. Nothing was stored.
-- Run it ONLY after the API of this change is rolled back too.

create or replace function chat.teacher_bookable_windows(p_teacher uuid)
returns table (weekday smallint, start_minute integer, end_minute integer, timezone text, source text)
language sql
stable
set search_path = chat, pg_temp
as $$
  with own as (
    select a.weekday, a.start_minute, a.end_minute, a.timezone
      from chat.teacher_availability a
     where a.teacher_id = p_teacher
  ),
  inforce as (
    -- Only the ZONE is read from a pattern, never its hours: the pattern in force on the academy's today (the
    -- exclusion constraint keeps it to one), else the next one that begins later. A pattern that has ended counts for nothing.
    select p.id, p.category, p.timezone
      from chat.teacher_work_pattern p
     where p.teacher_id = p_teacher
       and (p.valid_to is null or p.valid_to > chat.academy_today())
     order by (p.valid_from <= chat.academy_today()) desc, p.valid_from asc
     limit 1
  )
  select o.weekday, o.start_minute, o.end_minute, o.timezone, 'availability'::text
    from own o
  union all
  select d::smallint, 0, 1440, p.timezone, 'open'::text
    from inforce p
   cross join generate_series(1, 7) d
   where not exists (select 1 from own);
$$;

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
     where not exists (select 1 from chat.teacher_day_off o where o.teacher_id = p_teacher and o.day = days.day)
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
