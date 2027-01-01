-- PD-93 amendment (owner, 2026-12-31): a flexible student count for the teachers' 80/90/100 tiers.
--
--   * chat.payroll_teacher_course: the subjects (courses) a teacher's tier count takes in besides the ones that count by themselves
--     (category 'quran' or 'arabic_foundation'). One row = "count this subject's students with the rest, and pay its hours at the tier rate". It lasts every month
--     until a person removes it. Server-only; every change is also written to chat.payroll_event.
--   * chat.teacher_student_subject_days(teachers, month): the same days as chat.teacher_student_days, but one row per teacher, student and
--     SUBJECT (the primary subject, or an added one), with the day numbers the subject was active and two facts for the notices:
--       - a day is NOT active while the student is paused or stopped (chat.learner_suspension), as before;
--       - a day is NOT active while the subject's package is closed -- the package ended and was not renewed, i.e. its group is locked.
--         The closed span is read from chat.package_event ('closed' ... the next 'reopened'), an append-only history written once per
--         change with its own time (the primary subject: subject_id is null; an added subject: its subject_id). It starts on the day of
--         the 'closed' event and ends the day before the 'reopened' one.
--     A student whose subject overlaps the month is a row even with no active day, so the list can say why.
--     closed_since / paused_since: the day a closed package / a pause or stop began, only while it is still in force at the month's end (or
--     today, for the current month): a student who has renewed or returned has no notice.
--   The old chat.teacher_student_days is left as it is.
--   closed_unsure_since: the same, for a closed package of a family that may pay outside Chat; its days are NOT dropped (notice only).
-- Rollback: db/rollback/20261231170000_chat_payroll_flexible_student_count.down.sql.

set local lock_timeout = '5s';

create table if not exists chat.payroll_teacher_course (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  teacher_id      uuid not null references chat.teacher (id),
  course_id       uuid not null references chat.course (id),
  set_by          uuid not null references chat.staff (id),
  set_at          timestamptz not null default now(),
  primary key (teacher_id, course_id)
);
alter table chat.payroll_teacher_course enable row level security;
revoke all on chat.payroll_teacher_course from public, anon, authenticated, chat_app;
comment on table chat.payroll_teacher_course is
  'PD-93 amendment: a subject whose students this teacher''s tier count takes in (and whose hours are paid at the tier rate), every month, until removed. Server-only.';

create or replace function chat.teacher_student_subject_days(p_teachers uuid[], p_first date)
returns table (teacher_id uuid, learner_id uuid, subject_id uuid, course_id uuid, days integer[], closed_since date, paused_since date, closed_unsure_since date)
language sql stable
set search_path = chat, pg_temp
as $$
  with z as (
    select coalesce((select c.value #>> '{}' from chat.config c where c.key = 'schedule.timezone'), 'Africa/Cairo') as tz
  ),
  m as (select p_first as d1, (p_first + interval '1 month' - interval '1 day')::date as d2),
  tr as (
    select t.learner_id, (t.created_at at time zone z.tz)::date as d, t.from_teacher_id, t.to_teacher_id,
           row_number() over (partition by t.learner_id order by t.created_at, t.id) as n,
           count(*) over (partition by t.learner_id) as total
      from chat.learner_transfer t cross join z
  ),
  psegs as (
    select l.id as learner_id, null::uuid as subject_id,
           case when f.n is null then l.teacher_id else f.from_teacher_id end as teacher_id,
           (select e.course_id from chat.learner_enrollment e where e.learner_id = l.id) as course_id,
           (l.created_at at time zone z.tz)::date as d_from,
           case when f.n is null then 'infinity'::date else f.d - 1 end as d_to
      from chat.learner l cross join z
      left join tr f on f.learner_id = l.id and f.n = 1
     where l.purged_at is null
    union all
    select x.learner_id, null::uuid,
           case when x.n = x.total then l.teacher_id else x.to_teacher_id end,
           (select e.course_id from chat.learner_enrollment e where e.learner_id = l.id),
           x.d,
           coalesce((select y.d - 1 from tr y where y.learner_id = x.learner_id and y.n = x.n + 1), 'infinity'::date)
      from tr x join chat.learner l on l.id = x.learner_id
     where l.purged_at is null
  ),
  segs as (
    select * from psegs
    union all
    select j.learner_id, j.id, j.teacher_id, j.course_id, (j.created_at at time zone z.tz)::date,
           coalesce((j.ended_at at time zone z.tz)::date - 1, 'infinity'::date)
      from chat.learner_subject j cross join z
      join chat.learner n on n.id = j.learner_id and n.purged_at is null
  ),
  pauses as (
    select s.learner_id, s.starts_on as d_from,
           case when s.status = 'ended' then (s.ended_at at time zone z.tz)::date
                when s.kind = 'temporary' then s.return_on
                else 'infinity'::date end as d_to
      from chat.learner_suspension s cross join z
  ),
  ev as (
    select e.learner_id, e.subject_id, e.kind, (e.at at time zone z.tz)::date as d,
           lead((e.at at time zone z.tz)::date) over (partition by e.learner_id, e.subject_id order by e.at, e.id) as nd
      from chat.package_event e cross join z
     where e.kind in ('closed', 'reopened')
  ),
  -- unsure: the family shows signs of paying OUTSIDE Chat (Core's recurring billing: a live subscription Core told us about, or a matched
  -- Stripe subscription charge from 45 days before the close on). Chat's balance cannot see such a renewal, so "package ended" does not
  -- prove the student left: the days are kept and only a notice is shown (closed_unsure_since), staff decide.
  closed as (
    select e.learner_id, e.subject_id, e.d as c_from, coalesce(e.nd, 'infinity'::date) as c_to,
           (exists (select 1 from chat.subscription sb
                     where sb.family_id = ln.family_id and sb.core_subscription_id is not null
                       and sb.status in ('trialing', 'active', 'past_due', 'grace', 'unknown'))
            or exists (select 1 from chat.stripe_charge sc
                        where sc.family_id = ln.family_id and sc.status = 'matched' and sc.billing_reason like 'subscription\_%'
                          and sc.refunded_minor < sc.amount_minor and sc.paid_on >= e.d - 45)) as unsure
      from ev e join chat.learner ln on ln.id = e.learner_id where e.kind = 'closed'
  ),
  mine as (
    select sg.*, m.d1, m.d2 from segs sg cross join m
     where sg.teacher_id = any (p_teachers) and sg.d_from <= m.d2 and sg.d_to >= m.d1
  ),
  active as (
    select mi.teacher_id, mi.learner_id, mi.subject_id, mi.course_id, extract(day from g)::integer as dn
      from mine mi
      cross join lateral generate_series(greatest(mi.d1, mi.d_from), least(mi.d2, mi.d_to), interval '1 day') g
     where not exists (select 1 from pauses p where p.learner_id = mi.learner_id and g::date >= p.d_from and g::date < p.d_to)
       and not exists (select 1 from closed c where c.learner_id = mi.learner_id and c.subject_id is not distinct from mi.subject_id
                          and g::date >= c.c_from and g::date < c.c_to and not c.unsure)
  )
  select mi.teacher_id, mi.learner_id, mi.subject_id, mi.course_id,
         coalesce((select array_agg(distinct a.dn order by a.dn) from active a
                    where a.teacher_id = mi.teacher_id and a.learner_id = mi.learner_id and a.subject_id is not distinct from mi.subject_id), '{}'::integer[]),
         (select max(c.c_from) from closed c where not c.unsure and c.learner_id = mi.learner_id and c.subject_id is not distinct from mi.subject_id and c.c_from <= mi.d2 and c.c_to > least(mi.d2, (now() at time zone (select tz from z))::date)),
         (select max(p.d_from) from pauses p where p.learner_id = mi.learner_id and p.d_from <= mi.d2 and p.d_to > least(mi.d2, (now() at time zone (select tz from z))::date)),
         (select max(c.c_from) from closed c where c.unsure and c.learner_id = mi.learner_id and c.subject_id is not distinct from mi.subject_id and c.c_from <= mi.d2 and c.c_to > least(mi.d2, (now() at time zone (select tz from z))::date))
    from (select distinct on (teacher_id, learner_id, subject_id) * from mine order by teacher_id, learner_id, subject_id, d_from) mi
$$;
revoke all on function chat.teacher_student_subject_days(uuid[], date) from public, anon, authenticated, chat_app;
