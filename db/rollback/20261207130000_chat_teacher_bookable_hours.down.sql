-- Rollback of 20261207130000_chat_teacher_bookable_hours.sql.
-- Restores the three previous function bodies VERBATIM (extracted from 20261018140000 and 20261028200000) and drops the
-- two new functions. Nothing is stored by the migration, so nothing is lost. After it, a teacher with a work pattern
-- but no availability windows is again refused a weekly time ("set the teacher's availability first") and the
-- checklist again counts an hourly pattern as availability -- the behaviour before 2026-12-07.
-- Run it ONLY after the API of this change is rolled back too: that API reads chat.teacher_zone().

-- teacher_free_slots and teacher_free_weekly_slots (20261018140000_chat_pd011_scheduling.sql)
create or replace function chat.teacher_free_slots(
  p_teacher uuid, p_from timestamptz, p_until timestamptz, p_duration integer, p_step integer
)
returns table (starts_at timestamptz)
language sql
stable
as $$
  with tz as (
    select min(a.timezone) as name from chat.teacher_availability a where a.teacher_id = p_teacher
  ),
  days as (
    select d::date as day
      from tz, generate_series((p_from at time zone tz.name)::date, (p_until at time zone tz.name)::date, interval '1 day') d
     where tz.name is not null
  ),
  candidates as (
    select ((days.day + make_interval(mins => m)) at time zone a.timezone) as starts_at
      from days
      join chat.teacher_availability a
        on a.teacher_id = p_teacher and a.weekday = extract(isodow from days.day)
      cross join lateral generate_series(a.start_minute, a.end_minute - p_duration, p_step) m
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

-- Free regular weekly times: working windows minus the active regular slots of
-- the teacher's OTHER learners. Answered in the teacher's zone.
create or replace function chat.teacher_free_weekly_slots(
  p_teacher uuid, p_duration integer, p_step integer, p_except_learner uuid
)
returns table (weekday smallint, start_minute integer, timezone text)
language sql
stable
as $$
  select a.weekday, m::integer, a.timezone
    from chat.teacher_availability a
    cross join lateral generate_series(a.start_minute, a.end_minute - p_duration, p_step) m
   where a.teacher_id = p_teacher
     and not exists (
       select 1 from chat.learner_schedule_slot s
        where s.teacher_id = p_teacher
          and s.learner_id is distinct from p_except_learner
          and (s.valid_to is null or s.valid_to > current_date)
          and s.weekday = a.weekday
          and int4range(s.start_minute, s.start_minute + s.duration_minutes) && int4range(m, m + p_duration))
   order by a.weekday, m;
$$;

-- teacher_setup_state (20261028200000_chat_pd043_offboarding_and_setup.sql)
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
    'availability', exists (select 1 from chat.teacher_availability v where v.teacher_id = t.id)
                    or exists (select 1 from pattern where category = 'hourly'),
    'profile', exists (select 1 from chat.teacher_professional_profile pp where pp.teacher_id = t.id),
    -- PD-38's category and PD-18's salary type say the same thing: hourly is hourly.
    'payMatchesShift', not exists (
      select 1 from pattern, terms where (pattern.category = 'hourly') <> (terms.salary_type = 'hourly'))
  )
  from t;
$$;

drop function if exists chat.teacher_zone(uuid);
drop function if exists chat.teacher_bookable_windows(uuid);
