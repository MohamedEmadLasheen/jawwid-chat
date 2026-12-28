-- PD-92: the hourly rate of a teacher depends on the number of students. Forward-only.
-- Rollback: db/rollback/20261228110000_chat_teacher_rate_by_students.down.sql (only after the API of this change is rolled back).
--
--   * chat.course.category: Quran / Arabic foundation / other Arabic / other. Empty stays empty (read as "other"): nothing is guessed.
--   * chat.teacher_file.student_scope: which students a teacher teaches: arab, non_arab or both. Empty: no tier.
--   * chat.learner_arab_mark: "this student is an Arab" (true) / "is not" (false); no row = not marked. Server-only.
--   * chat.payroll_student_adjust: a super admin or the teachers manager adds or removes ONE student from ONE teacher's count of ONE month,
--     with a reason. Server-only.
--   * chat.config 'payroll.student_tiers': the 15-day number, the tier limits and prices, and the first month the tiers pay (2027-01).
--   * chat.teacher_student_days(teachers, month): per teacher and student, the days of the academy month the student was active with the
--     teacher. The teacher of a day: the transfer history (chat.learner_transfer), the current teacher from the last transfer on; before the
--     first transfer, the transfer's "from" teacher (the current teacher for a learner never transferred), from the day the learner was created.
--     A day of a pause or a stop (chat.learner_suspension) is not active; a purged learner has none.
--   * Who changed what is chat.payroll_event (append-only, PD-87).

alter table chat.course
  add column if not exists category text
    constraint course_category_shape check (category in ('quran', 'arabic_foundation', 'arabic_other', 'other'));

alter table chat.teacher_file
  add column if not exists student_scope text
    constraint teacher_file_student_scope_shape check (student_scope in ('arab', 'non_arab', 'both'));

create table if not exists chat.learner_arab_mark (
  learner_id      uuid primary key references chat.learner (id),
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  is_arab         boolean not null,
  set_by          uuid not null references chat.staff (id),
  set_at          timestamptz not null default now()
);

create table if not exists chat.payroll_student_adjust (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  teacher_id      uuid not null references chat.teacher (id),
  learner_id      uuid not null references chat.learner (id),
  month           date not null check (month = date_trunc('month', month)::date),
  action          text not null check (action in ('add', 'remove')),
  reason          text not null check (length(btrim(reason)) between 1 and 200),
  set_by          uuid not null references chat.staff (id),
  set_at          timestamptz not null default now(),
  primary key (teacher_id, learner_id, month)
);

insert into chat.config (key, value, scope, description)
values ('payroll.student_tiers',
        jsonb_build_object('min_days', 15, 'start_month', '2027-01-01',
          'tiers', jsonb_build_array(
            jsonb_build_object('from', 0, 'rate_minor', 8000),
            jsonb_build_object('from', 26, 'rate_minor', 9000),
            jsonb_build_object('from', 36, 'rate_minor', 10000))),
        'global',
        'PD-92: hourly teachers: the days a student must be active in the month to count, the student-count tiers (from = the first count of the tier, rate_minor = EGP piastres per hour) and the first month the tiers pay.')
on conflict (key) do nothing;

create or replace function chat.teacher_student_days(p_teachers uuid[], p_first date)
returns table (teacher_id uuid, learner_id uuid, days integer)
language sql stable
set search_path = chat, pg_temp
as $$
  with z as (
    select coalesce((select c.value #>> '{}' from chat.config c where c.key = 'schedule.timezone'), 'Africa/Cairo') as tz
  ),
  tr as (
    select t.learner_id, (t.created_at at time zone z.tz)::date as d, t.from_teacher_id, t.to_teacher_id,
           row_number() over (partition by t.learner_id order by t.created_at, t.id) as n,
           count(*) over (partition by t.learner_id) as total
      from chat.learner_transfer t cross join z
  ),
  segs as (
    select l.id as learner_id,
           case when f.n is null then l.teacher_id else f.from_teacher_id end as teacher_id,
           (l.created_at at time zone z.tz)::date as d_from,
           case when f.n is null then 'infinity'::date else f.d - 1 end as d_to
      from chat.learner l cross join z
      left join tr f on f.learner_id = l.id and f.n = 1
     where l.purged_at is null
    union all
    select x.learner_id,
           case when x.n = x.total then l.teacher_id else x.to_teacher_id end,
           x.d,
           coalesce((select y.d - 1 from tr y where y.learner_id = x.learner_id and y.n = x.n + 1), 'infinity'::date)
      from tr x join chat.learner l on l.id = x.learner_id
     where l.purged_at is null
  ),
  pauses as (
    select s.learner_id, s.starts_on as d_from,
           case when s.status = 'ended' then (s.ended_at at time zone z.tz)::date
                when s.kind = 'temporary' then s.return_on
                else 'infinity'::date end as d_to
      from chat.learner_suspension s cross join z
  ),
  month_days as (
    select g::date as d from generate_series(p_first, (p_first + interval '1 month' - interval '1 day')::date, interval '1 day') g
  )
  select sg.teacher_id, sg.learner_id, count(*)::integer
    from segs sg
    join month_days md on md.d between sg.d_from and sg.d_to
   where sg.teacher_id = any (p_teachers)
     and not exists (select 1 from pauses p where p.learner_id = sg.learner_id and md.d >= p.d_from and md.d < p.d_to)
   group by sg.teacher_id, sg.learner_id
$$;

alter table chat.learner_arab_mark enable row level security;
alter table chat.payroll_student_adjust enable row level security;
revoke all on chat.learner_arab_mark, chat.payroll_student_adjust from public, anon, authenticated, chat_app;
revoke all on function chat.teacher_student_days(uuid[], date) from public, anon, authenticated, chat_app;
comment on table chat.learner_arab_mark is 'PD-92: a student is marked Arab (true) or not Arab (false); no row = not marked. Server-only.';
comment on table chat.payroll_student_adjust is 'PD-92: one student added to or removed from one teacher''s tier count for one month, with the reason. Server-only.';
