-- A teacher with a work pattern but no availability windows is schedulable (owner, 2026-12-07).
--
-- THE CASE. An hourly teacher was onboarded with a work pattern and no availability windows. Every weekly time
-- staff tried to give her was refused with "set the teacher's availability first" (it was parked in
-- chat.learner_requested_time), while her set-up checklist said `availability: true` -- the checklist counted an
-- hourly PATTERN as availability, the scheduling functions read only chat.teacher_availability.
--
-- THE RULE, in one place -- chat.teacher_bookable_windows(teacher):
--   1. the teacher has availability windows      -> exactly those (they take precedence; nothing is added);
--   2. else a work pattern is in force today     -> a shift teacher's shift windows (teacher_work_window);
--                                                   an hourly teacher has no fixed hours (PD-38: her working
--                                                   hours ARE her availability), so every day, all day, in the
--                                                   pattern's zone;
--   3. else nothing.
-- Day offs, leave and booked time still apply on top (teacher_free_slots / teacher_free_weekly_slots).
--
-- WHAT CHANGES
--   new   chat.teacher_bookable_windows(uuid)  the rule above.
--   new   chat.teacher_zone(uuid)              the zone a teacher's weekly times and dates are read in: the zone of
--                                              the bookable windows, else the zone of her latest pattern.
--   edit  chat.teacher_free_slots              reads the windows through the rule (was: the table).
--   edit  chat.teacher_free_weekly_slots       the same.
--   edit  chat.teacher_setup_state             `availability` IS the rule: true exactly when a weekly time can be set.
--                                              Nothing else in the checklist changes.
-- No table, column, constraint, trigger or data changes. Idempotent (create or replace). Rollback:
-- db/rollback/20261207130000_chat_teacher_bookable_hours.down.sql restores the three previous bodies verbatim and
-- drops the two new functions; it loses nothing, because nothing is stored.
-- A teacher WITH availability windows sees no difference at all: rule 1 returns the same rows the table did.

-- ---------------------------------------------------------------------------
-- 1. The rule
-- ---------------------------------------------------------------------------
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
    -- The pattern in force on the academy's today (the exclusion constraint keeps it to one), as the
    -- set-up checklist's `shift` item reads it.
    select p.id, p.category, p.timezone
      from chat.teacher_work_pattern p
     where p.teacher_id = p_teacher
       and p.valid_from <= chat.academy_today()
       and (p.valid_to is null or p.valid_to > chat.academy_today())
  )
  select o.weekday, o.start_minute, o.end_minute, o.timezone, 'availability'::text
    from own o
  union all
  select w.weekday, w.start_minute, w.end_minute, p.timezone, 'shift'::text
    from inforce p
    join chat.teacher_work_window w on w.pattern_id = p.id
   where p.category <> 'hourly'
     and not exists (select 1 from own)
  union all
  select d::smallint, 0, 1440, p.timezone, 'open'::text
    from inforce p
   cross join generate_series(1, 7) d
   where p.category = 'hourly'
     and not exists (select 1 from own);
$$;

comment on function chat.teacher_bookable_windows(uuid) is
  'The weekly windows a teacher may be given regular lessons in: her availability windows if she has any, else the shift windows of the pattern in force (an hourly pattern: every day, all day, in its zone), else none. The one rule behind free times, weekly options, isFree and the set-up checklist.';

-- The zone a teacher's weekly times and dates are read in.
create or replace function chat.teacher_zone(p_teacher uuid)
returns text
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(
    (select min(b.timezone) from chat.teacher_bookable_windows(p_teacher) b),
    (select p.timezone
       from chat.teacher_work_pattern p
      where p.teacher_id = p_teacher
      order by (p.valid_from <= chat.academy_today() and (p.valid_to is null or p.valid_to > chat.academy_today())) desc,
               p.valid_from desc
      limit 1));
$$;

comment on function chat.teacher_zone(uuid) is
  'The time zone of a teacher''s bookable windows, else of her latest work pattern; null when she has neither.';

-- ---------------------------------------------------------------------------
-- 2. Free times read the windows through the rule (bodies as 20261018140000, only the source of the windows changed)
-- ---------------------------------------------------------------------------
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

create or replace function chat.teacher_free_weekly_slots(
  p_teacher uuid, p_duration integer, p_step integer, p_except_learner uuid
)
returns table (weekday smallint, start_minute integer, timezone text)
language sql
stable
set search_path = chat, pg_temp
as $$
  select w.weekday, m::integer, w.timezone
    from chat.teacher_bookable_windows(p_teacher) w
    cross join lateral generate_series(w.start_minute, w.end_minute - p_duration, p_step) m
   where not exists (
       select 1 from chat.learner_schedule_slot s
        where s.teacher_id = p_teacher
          and s.learner_id is distinct from p_except_learner
          and (s.valid_to is null or s.valid_to > current_date)
          and s.weekday = w.weekday
          and int4range(s.start_minute, s.start_minute + s.duration_minutes) && int4range(m, m + p_duration))
   order by w.weekday, m;
$$;

-- ---------------------------------------------------------------------------
-- 3. The checklist tells the truth (body as 20261028200000; only `availability` changes)
-- ---------------------------------------------------------------------------
create or replace function chat.teacher_setup_state(p_teacher uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  with t as (select * from chat.teacher where id = p_teacher),
       pattern as (
         select w.category from chat.teacher_work_pattern w, t
          where w.teacher_id = t.id and w.valid_from <= chat.academy_today()
            and (w.valid_to is null or w.valid_to > chat.academy_today())
       ),
       terms as (
         select p.salary_type from chat.teacher_pay_terms p, t
          where p.teacher_id = t.id and p.effective_month <= chat.academy_month(now())
          order by p.effective_month desc, p.created_at desc
          limit 1
       )
  select jsonb_build_object(
    'signedIn', coalesce((select a.status = 'active' from chat.account a where a.id = t.account_id), false),
    'supervisor', exists (
      select 1 from chat.teacher_supervisor_assignment a
        join chat.staff s on s.id = a.supervisor_id and s.is_active and s.left_at is null
        join chat.department_member m on m.staff_id = s.id and m.position = 'supervisor'
        join chat.department d on d.id = m.department_id and d.kind = 'teachers'
       where a.teacher_id = t.id),
    'contact', exists (select 1 from chat.teacher_file f where f.teacher_id = t.id and num_nonnulls(f.phone, f.email) > 0),
    'payTerms', exists (select 1 from terms),
    'payoutAccount', exists (select 1 from chat.teacher_payout_account o where o.teacher_id = t.id),
    'leaveAllowance', exists (
      select 1 from chat.teacher_leave_allowance l
       where l.teacher_id = t.id and l.leave_year = extract(year from chat.academy_today())::int),
    'shift', exists (select 1 from pattern),
    -- True exactly when a weekly time can be set: the SAME rule the scheduling functions read.
    'availability', exists (select 1 from chat.teacher_bookable_windows(t.id)),
    'profile', exists (select 1 from chat.teacher_professional_profile pp where pp.teacher_id = t.id),
    -- PD-38's category and PD-18's salary type say the same thing: hourly is hourly.
    'payMatchesShift', not exists (
      select 1 from pattern, terms where (pattern.category = 'hourly') <> (terms.salary_type = 'hourly'))
  )
  from t;
$$;

-- ---------------------------------------------------------------------------
-- Server-only, like their neighbours
-- ---------------------------------------------------------------------------
revoke all on function chat.teacher_bookable_windows(uuid) from public;
revoke all on function chat.teacher_zone(uuid) from public;
