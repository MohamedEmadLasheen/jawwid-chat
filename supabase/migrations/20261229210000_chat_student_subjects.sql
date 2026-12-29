-- PD-97: several subjects per private (1:1) student. Design: docs/product/student-multi-subjects.md.
--
-- ADDITIVE. A student with no chat.learner_subject row behaves exactly as before: learner.teacher_id is the teacher,
-- chat.learner_subscription the packages, chat.package_lock the lock ("the primary subject", subject_id NULL everywhere).
-- An ADDED subject has its own teacher, packages (chat.subject_package), lock (chat.subject_lock), schedule slots and lessons
-- (chat.lesson.subject_id). Added subjects never touch learner_subscription, so no commission, balance or card of the primary
-- subject changes (owner, 2026-12-29: no commission for an added subject for now).
--
-- Several guards are long and are redefined by other open work (#872 redefines chat.guard_lesson), so they are PATCHED in place:
-- the live definition is read, one exact piece of text is replaced, and the migration fails loudly when the text is not found.
-- Rollback: db/rollback/20261229210000_chat_student_subjects.down.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. The subject of a student
-- ---------------------------------------------------------------------------
create table chat.learner_subject (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references chat.organization (id),
  learner_id       uuid not null references chat.learner (id) on delete cascade,
  -- No foreign key: a course is never deleted (a guard says so) and guard_learner_subject checks it on insert; a foreign key would make
  -- `truncate chat.course cascade` (used by older specs) reach lessons and rewards.
  course_id        uuid not null,
  teacher_id       uuid not null references chat.teacher (id),
  -- Case A: the subject's own group chat. Case B (same teacher): the student's existing chat. Set once the chat exists.
  conversation_id  uuid references chat.conversation (id),
  -- Rule 2: normally NULL = the student's supervisor (chat.learner_supervision); set = the supervisor of this subject only.
  supervisor_id    uuid references chat.staff (id),
  created_by       uuid not null references chat.staff (id),
  created_at       timestamptz not null default now(),
  ended_at         timestamptz
);
comment on table chat.learner_subject is
  'PD-97: an ADDED subject of a private student. The first (primary) subject has no row: it is learner.teacher_id + learner_enrollment.';
create unique index learner_subject_one_live_per_course on chat.learner_subject (learner_id, course_id) where ended_at is null;
create index learner_subject_learner_idx on chat.learner_subject (learner_id) where ended_at is null;
create index learner_subject_conversation_idx on chat.learner_subject (conversation_id) where conversation_id is not null;
alter table chat.learner_subject enable row level security;
revoke all on chat.learner_subject from public, anon, authenticated, chat_app;

create or replace function chat.guard_learner_subject()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_learner chat.learner%rowtype;
begin
  select * into v_learner from chat.learner where id = new.learner_id;
  if tg_op = 'INSERT' then
    if v_learner.organization_id is distinct from new.organization_id
       or not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id
                        and t.is_active and t.left_at is null)
       or not exists (select 1 from chat.course c where c.id = new.course_id and c.organization_id = new.organization_id and c.is_active)
       or (new.supervisor_id is not null and not exists (select 1 from chat.staff s where s.id = new.supervisor_id
                        and s.organization_id = new.organization_id and s.is_active and s.left_at is null)) then
      raise exception 'a subject belongs to its student''s organization, with an active teacher, course and supervisor'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if (new.id, new.organization_id, new.learner_id, new.course_id, new.created_by, new.created_at)
     is distinct from (old.id, old.organization_id, old.learner_id, old.course_id, old.created_by, old.created_at) then
    raise exception 'a subject keeps its student and course' using errcode = 'check_violation';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended subject is final' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger learner_subject_is_coherent before insert or update on chat.learner_subject
  for each row execute function chat.guard_learner_subject();

-- The teacher a lesson / slot of this (subject, learner) must have. NULL subject = the student's own teacher (today's rule).
create or replace function chat.lesson_teacher_ok(p_subject uuid, p_learner uuid, p_teacher uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select case when p_subject is null
    then exists (select 1 from chat.learner l where l.id = p_learner and l.teacher_id = p_teacher)
    else exists (select 1 from chat.learner_subject s
                  where s.id = p_subject and s.learner_id = p_learner and s.teacher_id = p_teacher and s.ended_at is null)
  end;
$$;

-- Rule 2: the supervisor of one subject (the student's supervisor unless a different one was chosen for it).
create or replace function chat.subject_supervisor(p_subject uuid)
returns uuid
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(s.supervisor_id, (select ls.supervisor_id from chat.learner_supervision ls where ls.learner_id = s.learner_id))
    from chat.learner_subject s where s.id = p_subject;
$$;

-- ---------------------------------------------------------------------------
-- 2. subject_id on what is per subject (all nullable: NULL = the primary subject)
-- ---------------------------------------------------------------------------
alter table chat.lesson                add column subject_id uuid references chat.learner_subject (id);
alter table chat.learner_schedule_slot add column subject_id uuid references chat.learner_subject (id);
alter table chat.conversation          add column subject_id uuid references chat.learner_subject (id);
alter table chat.payment_request       add column subject_id uuid references chat.learner_subject (id);
alter table chat.renewal_request       add column subject_id uuid references chat.learner_subject (id);
create index lesson_subject_idx on chat.lesson (subject_id) where subject_id is not null;
create index learner_schedule_slot_subject_idx on chat.learner_schedule_slot (subject_id) where subject_id is not null;

-- Case A: one live student group per (student, subject).
drop index chat.conversation_one_group_per_learner;
create unique index conversation_one_group_per_learner
  on chat.conversation (learner_id, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where type = 'student_group' and archived_at is null;

-- A renewal request per subject per day.
alter table chat.renewal_request drop constraint renewal_request_once_a_day;
create unique index renewal_request_once_a_day on chat.renewal_request
  (learner_id, coalesce(subject_id, '00000000-0000-0000-0000-000000000000'::uuid), requested_on);

-- subject_id never changes after insert; a make-up keeps the subject of the lesson it replaces.
create or replace function chat.guard_subject_fixed()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.subject_id is distinct from old.subject_id then
    raise exception 'the subject of a lesson or lesson time never changes' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and new.subject_id is not null
     and not exists (select 1 from chat.learner_subject s where s.id = new.subject_id and s.learner_id = new.learner_id) then
    raise exception 'a subject belongs to the student of the lesson' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- One trigger function per table (AGENTS.md): the make-up rule reads lesson.makeup_for, so it lives in its own function.
create or replace function chat.guard_lesson_makeup_subject()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if new.makeup_for is not null
     and not exists (select 1 from chat.lesson m where m.id = new.makeup_for and m.subject_id is not distinct from new.subject_id) then
    raise exception 'a make-up keeps the subject of the lesson it replaces' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger lesson_makeup_keeps_subject before insert on chat.lesson
  for each row execute function chat.guard_lesson_makeup_subject();
create trigger lesson_subject_is_fixed before insert or update on chat.lesson
  for each row execute function chat.guard_subject_fixed();
create trigger learner_schedule_slot_subject_is_fixed before insert or update on chat.learner_schedule_slot
  for each row execute function chat.guard_subject_fixed();

-- ---------------------------------------------------------------------------
-- 3. Teacher checks: patch the live definitions in place
-- ---------------------------------------------------------------------------
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_from text, p_to text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_sig);
begin
  if position(p_from in v_def) = 0 then
    raise exception 'PD-97: expected text not found in %: %', p_sig, p_from;
  end if;
  execute replace(v_def, p_from, p_to);
end;
$$;

select pg_temp.patch_fn('chat.guard_lesson()'::regprocedure,
  'if v_learner.teacher_id is distinct from new.teacher_id then',
  'if not chat.lesson_teacher_ok(new.subject_id, new.learner_id, new.teacher_id) then');
select pg_temp.patch_fn('chat.guard_lesson()'::regprocedure,
  'elsif not exists (select 1 from chat.learner l where l.id = new.learner_id and l.teacher_id = new.teacher_id) then',
  'elsif not chat.lesson_teacher_ok(new.subject_id, new.learner_id, new.teacher_id) then');
select pg_temp.patch_fn('chat.guard_learner_schedule_slot()'::regprocedure,
  'if v_learner.teacher_id is distinct from new.teacher_id then',
  'if not chat.lesson_teacher_ok(new.subject_id, new.learner_id, new.teacher_id) then');
-- The materializer: a slot of an added subject is taught by that subject's teacher, and its lessons carry the subject.
select pg_temp.patch_fn('chat.materialize_lessons(timestamptz, timestamptz)'::regprocedure,
  'join chat.learner l on l.id = o.learner_id and l.teacher_id = o.teacher_id',
  'join chat.learner l on l.id = o.learner_id and chat.lesson_teacher_ok(o.subject_id, o.learner_id, o.teacher_id)');
select pg_temp.patch_fn('chat.materialize_lessons(timestamptz, timestamptz)'::regprocedure,
  'created_by_kind, created_by, schedule_slot_id, original_minutes)',
  'created_by_kind, created_by, schedule_slot_id, original_minutes, subject_id)');
select pg_temp.patch_fn('chat.materialize_lessons(timestamptz, timestamptz)'::regprocedure,
  's.id, case when s.longer then s.duration_minutes end',
  's.id, case when s.longer then s.duration_minutes end, s.subject_id');

-- ---------------------------------------------------------------------------
-- 4. Packages, lock and exceptional lessons of an added subject
-- ---------------------------------------------------------------------------
create table chat.subject_package (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references chat.organization (id),
  subject_id       uuid not null references chat.learner_subject (id) on delete cascade,
  learner_id       uuid not null references chat.learner (id) on delete cascade,
  lessons_included integer not null check (lessons_included between 1 and 1000),
  plan_months      smallint,
  starts_on        date not null,
  source           text not null check (source in ('manual', 'payment_request')),
  request_id       uuid,  -- the payment request (no foreign key: it is truncated by older specs and never deleted)
  note             text,
  created_by       uuid references chat.staff (id),
  created_at       timestamptz not null default now(),
  voided_at        timestamptz,
  void_reason      text
);
comment on table chat.subject_package is
  'PD-97: a package of an ADDED subject. The primary subject keeps chat.learner_subscription. Earns no commission.';
create index subject_package_subject_idx on chat.subject_package (subject_id, starts_on, created_at);
create unique index subject_package_request_once on chat.subject_package (request_id) where request_id is not null and voided_at is null;
alter table chat.subject_package enable row level security;
revoke all on chat.subject_package from public, anon, authenticated, chat_app;

create table chat.subject_lock (
  subject_id       uuid primary key references chat.learner_subject (id) on delete cascade,
  learner_id       uuid not null references chat.learner (id) on delete cascade,
  organization_id  uuid not null references chat.organization (id),
  state            text not null check (state in ('locked', 'open')),
  locked_at        timestamptz,
  extra_until_used integer,
  changed_at       timestamptz not null default now()
);
alter table chat.subject_lock enable row level security;
revoke all on chat.subject_lock from public, anon, authenticated, chat_app;

create table chat.subject_extra_grant (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  subject_id      uuid not null references chat.learner_subject (id) on delete cascade,
  learner_id      uuid not null references chat.learner (id) on delete cascade,
  lessons         integer not null check (lessons between 1 and 100),
  reason          text not null check (length(btrim(reason)) between 1 and 500),
  granted_by      uuid not null references chat.staff (id),
  granted_at      timestamptz not null default now(),
  used_before     integer not null,
  until_used      integer not null
);
alter table chat.subject_extra_grant enable row level security;
revoke all on chat.subject_extra_grant from public, anon, authenticated, chat_app;

-- The primary subject counts only its own lessons (a student with no added subject is unchanged: all lessons have subject_id NULL).
create or replace function chat.learner_lessons_used(p_learner uuid, p_from date)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(sum(l.weight), 0)::integer from chat.lesson l
   where l.learner_id = p_learner
     and l.subject_id is null
     and chat.lesson_counts(l)
     and (l.starts_at at time zone chat.pd030_zone())::date >= p_from;
$$;

create or replace function chat.subject_lessons_used(p_subject uuid, p_from date)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(sum(l.weight), 0)::integer from chat.lesson l
   where l.subject_id = p_subject
     and chat.lesson_counts(l)
     and (l.starts_at at time zone chat.pd030_zone())::date >= p_from;
$$;

-- Lessons left in one subject's packages (null when it has none).
create or replace function chat.subject_balance(p_subject uuid)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select sum(p.lessons_included)::integer - chat.subject_lessons_used(p_subject, min(p.starts_on))
    from chat.subject_package p where p.subject_id = p_subject and p.voided_at is null;
$$;

create or replace function chat.can_grant_subject_extra_lessons(p_staff uuid, p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  select exists (
    select 1 from chat.staff s
      join chat.learner_subject j on j.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null and j.id = p_subject
       and (s.role = 'super_admin'
            or chat.staff_acts_for(s.id, chat.subject_supervisor(j.id), now()) in ('self', 'backup', 'manager')));
$$;

create or replace function chat.refresh_subject_lock(p_subject uuid, p_may_lock boolean)
returns text
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_s        chat.learner_subject%rowtype;
  v_from     date;
  v_included integer;
  v_used     integer;
  v_balance  integer;
  r          chat.subject_lock%rowtype;
begin
  select * into v_s from chat.learner_subject where id = p_subject;
  if v_s.id is null then
    return null;
  end if;
  select min(p.starts_on), sum(p.lessons_included)::integer into v_from, v_included
    from chat.subject_package p where p.subject_id = p_subject and p.voided_at is null;
  if v_from is null then
    return null;
  end if;
  v_used := chat.subject_lessons_used(p_subject, v_from);
  v_balance := v_included - v_used;
  select * into r from chat.subject_lock where subject_id = p_subject for update;
  if v_balance > 0 then
    if r.subject_id is not null and (r.state = 'locked' or r.extra_until_used is not null) then
      update chat.subject_lock set state = 'open', extra_until_used = null, changed_at = now() where subject_id = p_subject;
    end if;
    return 'open';
  end if;
  if not p_may_lock then
    return coalesce(r.state, 'open');
  end if;
  if r.state = 'locked' then
    return 'locked';
  end if;
  if r.extra_until_used is not null and v_used < r.extra_until_used then
    return 'open';
  end if;
  insert into chat.subject_lock (subject_id, learner_id, organization_id, state, locked_at, extra_until_used)
  values (p_subject, v_s.learner_id, v_s.organization_id, 'locked', now(), null)
  on conflict (subject_id) do update set state = 'locked', locked_at = now(), extra_until_used = null, changed_at = now();
  return 'locked';
end;
$$;

create or replace function chat.grant_subject_extra_lessons(p_subject uuid, p_staff uuid, p_lessons integer, p_reason text)
returns integer
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_s        chat.learner_subject%rowtype;
  v_from     date;
  v_included integer;
  v_used     integer;
  v_until    integer;
  r          chat.subject_lock%rowtype;
begin
  if p_lessons is null or p_lessons < 1 or p_lessons > 100 then
    raise exception 'extra lessons: a whole number from 1 to 100' using errcode = '22023';
  end if;
  if not chat.can_grant_subject_extra_lessons(p_staff, p_subject) then
    raise exception 'extra lessons are granted by the subject''s supervisor, her backup, the department manager or the super admin'
      using errcode = '42501';
  end if;
  select * into v_s from chat.learner_subject where id = p_subject for update;
  select min(p.starts_on), sum(p.lessons_included)::integer into v_from, v_included
    from chat.subject_package p where p.subject_id = p_subject and p.voided_at is null;
  if v_from is null then
    raise exception 'this subject has no standing package' using errcode = '22023';
  end if;
  v_used := chat.subject_lessons_used(p_subject, v_from);
  select * into r from chat.subject_lock where subject_id = p_subject for update;
  v_until := greatest(v_used, v_included, coalesce(r.extra_until_used, 0)) + p_lessons;
  insert into chat.subject_extra_grant (organization_id, subject_id, learner_id, lessons, reason, granted_by, used_before, until_used)
  values (v_s.organization_id, p_subject, v_s.learner_id, p_lessons, btrim(p_reason), p_staff, v_used, v_until);
  insert into chat.subject_lock (subject_id, learner_id, organization_id, state, locked_at, extra_until_used)
  values (p_subject, v_s.learner_id, v_s.organization_id, 'open', null, v_until)
  on conflict (subject_id) do update set state = 'open', extra_until_used = v_until, changed_at = now();
  return v_until - v_used;
end;
$$;

create or replace function chat.subject_extras_left(p_subject uuid)
returns integer
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  select coalesce((
    select greatest(k.extra_until_used - chat.subject_lessons_used(p_subject,
             (select min(p.starts_on) from chat.subject_package p where p.subject_id = p_subject and p.voided_at is null)), 0)
      from chat.subject_lock k
     where k.subject_id = p_subject and k.state = 'open' and k.extra_until_used is not null), 0);
$$;

-- One subject closed (its package ended). Mirrors chat.learner_package_closed's exceptions.
create or replace function chat.subject_package_closed(p_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  select exists (
    select 1 from chat.learner_subject j
      join chat.subject_lock k on k.subject_id = j.id and k.state = 'locked'
     where j.id = p_subject and j.ended_at is null
       and (chat.caller_is_server_side()
            or j.learner_id in (select l.id from chat.learner l where l.family_id in (select chat.current_contact_family_ids()))
            or (chat.current_staff_id() is not null and j.organization_id = chat.current_organization_id()))
       and exists (select 1 from chat.subject_package p where p.subject_id = j.id and p.voided_at is null)
       and not exists (select 1 from chat.learner_suspension z
                        where z.learner_id = j.learner_id and z.status = 'active' and z.kind = 'temporary'
                          and chat.pd030_today() >= z.starts_on and chat.pd030_today() < z.return_on)
       and not exists (select 1 from chat.subscription_exception e
                        where e.learner_id = j.learner_id and e.revoked_at is null and e.valid_until >= chat.pd030_today()
                          and e.kind in ('balance', 'both')));
$$;

-- A lesson report locks / unlocks its OWN subject only; a primary lesson goes the old way.
create or replace function chat.pd030_lesson_refreshes_access()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  if new.learner_id is not null and new.kind <> 'trial' and new.outcome is distinct from old.outcome then
    if new.subject_id is not null then
      perform chat.refresh_subject_lock(new.subject_id, new.outcome is not null and chat.lesson_counts(new));
    else
      perform chat.refresh_package_lock(new.learner_id, new.outcome is not null and chat.lesson_counts(new));
      perform chat.refresh_learner_access(new.learner_id);
    end if;
  end if;
  return null;
end;
$$;

-- The chat: a subject's own chat (case A) follows that subject; a chat that holds several subjects (case B) is closed only when
-- EVERY unit in it that has a package is closed (rule 1): the primary package plus each added subject of the same chat.
create or replace function chat.conversation_package_closed(p_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  with conv as (
    select c.id, c.family_id, c.learner_id, c.subject_id from chat.conversation c
     where c.id = p_conversation and c.type in ('family_group', 'student_group')
  ), named as (
    select cl.learner_id from chat.conversation_learner cl join conv on conv.id = cl.conversation_id
    union
    select conv.learner_id from conv where conv.learner_id is not null
  ), children as (
    select learner_id from named
    union
    select l.id from chat.learner l join conv on conv.family_id = l.family_id
     where not exists (select 1 from named)
  ), units as (
    -- primary packages (not for a chat that belongs to one added subject)
    select chat.learner_package_closed(ch.learner_id) as closed
      from children ch, conv
     where conv.subject_id is null
       and exists (select 1 from chat.learner_subscription s where s.learner_id = ch.learner_id and s.voided_at is null)
    union all
    -- added subjects whose chat is this one
    select chat.subject_package_closed(j.id)
      from chat.learner_subject j, conv
     where j.ended_at is null and (j.id = conv.subject_id or (conv.subject_id is null and j.conversation_id = conv.id))
       and exists (select 1 from chat.subject_package p where p.subject_id = j.id and p.voided_at is null)
  )
  select exists (select 1 from units) and not exists (select 1 from units where not closed);
$$;

-- A payment request of an added subject credits that subject, never the primary package.
select pg_temp.patch_fn('chat.pd030_request_credits_lessons()'::regprocedure,
  'if new.lessons_included is null or new.learner_id is null or new.family_id is null then',
  'if new.lessons_included is null or new.learner_id is null or new.family_id is null or new.subject_id is not null then');

create or replace function chat.subject_request_credits_lessons()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  if new.subject_id is null or new.lessons_included is null or new.learner_id is null then
    return null;
  end if;
  if new.paid_at is not null and new.cancelled_at is null and (tg_op = 'INSERT' or old.paid_at is null) then
    insert into chat.subject_package (organization_id, subject_id, learner_id, lessons_included, plan_months, starts_on, source, request_id)
    values (new.organization_id, new.subject_id, new.learner_id, new.lessons_included, new.plan_months,
            coalesce(new.period_start, chat.pd030_today()), 'payment_request', new.id)
    on conflict (request_id) where request_id is not null and voided_at is null do nothing;
    perform chat.refresh_subject_lock(new.subject_id, false);
  elsif tg_op = 'UPDATE' and old.paid_at is not null and new.paid_at is null then
    update chat.subject_package set voided_at = now(), void_reason = 'the payment for it was voided'
     where request_id = new.id and voided_at is null;
    perform chat.refresh_subject_lock(new.subject_id, false);
  end if;
  return null;
end;
$$;
create trigger payment_request_credits_subject
  after insert or update on chat.payment_request
  for each row execute function chat.subject_request_credits_lessons();

-- A package added by staff unlocks / opens its subject.
create or replace function chat.subject_package_refreshes_lock()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  perform chat.refresh_subject_lock(new.subject_id, false);
  return null;
end;
$$;
create trigger subject_package_refreshes_lock
  after insert or update on chat.subject_package
  for each row execute function chat.subject_package_refreshes_lock();

-- ---------------------------------------------------------------------------
-- 5. (API layer) The schedule hides a CLOSED SUBJECT's lessons only, and a closed primary package no longer hides subject lessons.
--    The current definition of chat.calendar_lessons is patched in place, like the guards above.
-- ---------------------------------------------------------------------------
select pg_temp.patch_fn('chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz)'::regprocedure,
  'where p.learner_id = l.learner_id and p.state = ''locked''',
  'where p.learner_id = l.learner_id and l.subject_id is null and p.state = ''locked''');
select pg_temp.patch_fn('chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz)'::regprocedure,
  'and l.outcome is null and l.kind <> ''trial'' and l.starts_at >= p.locked_at)',
  'and l.outcome is null and l.kind <> ''trial'' and l.starts_at >= p.locked_at)
               and not exists (select 1 from chat.subject_lock sk
                                where sk.subject_id = l.subject_id and sk.state = ''locked''
                                  and l.outcome is null and l.starts_at >= sk.locked_at)');

-- ---------------------------------------------------------------------------
-- 6. (API layer) Teacher pay: a student whose ADDED subject is taught by another teacher counts for that teacher too.
--    The subject's teacher has the student from the day the subject was added until it ended. The same student with the same
--    teacher through both the primary subject and an added one is still ONE student (distinct days are counted, not rows).
--    A teacher change of an added subject credits the new teacher for the subject's whole life (no transfer history is kept).
-- ---------------------------------------------------------------------------
select pg_temp.patch_fn('chat.teacher_student_days(uuid[], date)'::regprocedure,
  'from segs sg',
  'from (select * from segs
          union all
          select j.learner_id, j.teacher_id, (j.created_at at time zone z.tz)::date,
                 coalesce((j.ended_at at time zone z.tz)::date - 1, ''infinity''::date)
            from chat.learner_subject j cross join z
            join chat.learner n on n.id = j.learner_id and n.purged_at is null) sg');
select pg_temp.patch_fn('chat.teacher_student_days(uuid[], date)'::regprocedure,
  'count(*)::integer',
  'count(distinct md.d)::integer');

-- ---------------------------------------------------------------------------
-- 7. (API layer) Moving the student to another PRIMARY teacher (chat.transfer_learner) touches the primary subject only: its
--    weekly times, its open lessons and the student's own chat. A subject has its own teacher and keeps its times and lessons
--    (without this the transfer would try to give a subject's lessons to the new primary teacher and the guard would refuse).
-- ---------------------------------------------------------------------------
select pg_temp.patch_fn('chat.transfer_learner(uuid, uuid, text, text, text, uuid)'::regprocedure,
  'where c.type = ''student_group'' and c.learner_id = p_learner_id and c.archived_at is null',
  'where c.type = ''student_group'' and c.learner_id = p_learner_id and c.subject_id is null and c.archived_at is null');
select pg_temp.patch_fn('chat.transfer_learner(uuid, uuid, text, text, text, uuid)'::regprocedure,
  'where s.learner_id = p_learner_id and s.valid_to is null;',
  'where s.learner_id = p_learner_id and s.subject_id is null and s.valid_to is null;');
select pg_temp.patch_fn('chat.transfer_learner(uuid, uuid, text, text, text, uuid)'::regprocedure,
  'where l.learner_id = p_learner_id and l.outcome is null and l.starts_at > now()',
  'where l.learner_id = p_learner_id and l.subject_id is null and l.outcome is null and l.starts_at > now()');

-- ---------------------------------------------------------------------------
-- 8. (API layer) A subject changes teacher: the subject's weekly times end today, its future open lessons follow the new teacher
--    where she is free (else they are rescheduled), and the subject's OWN chat swaps the teacher. The caller creates the new
--    weekly times (a slot is ended, never edited). Refused for a subject that shares the student's chat (case B).
-- ---------------------------------------------------------------------------
create or replace function chat.change_subject_teacher(p_subject uuid, p_to_teacher uuid, p_actor uuid)
returns table (conversation_id uuid, removed_teacher_id uuid)
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_actor  uuid := chat.trusted_staff_actor(p_actor);
  v_s      chat.learner_subject%rowtype;
  v_to     chat.teacher%rowtype;
  v_conv   chat.conversation%rowtype;
  v_lesson record;
begin
  select * into v_s from chat.learner_subject where id = p_subject for update;
  if v_s.id is null or v_s.ended_at is not null then
    raise exception 'subject % does not exist', p_subject using errcode = 'no_data_found';
  end if;
  select * into v_to from chat.teacher where id = p_to_teacher;
  if v_to.id is null or v_to.organization_id is distinct from v_s.organization_id then
    raise exception 'the new teacher belongs to the student''s organization' using errcode = 'insufficient_privilege';
  end if;
  if not v_to.is_active or v_to.left_at is not null then
    raise exception 'an inactive teacher cannot take a subject' using errcode = 'check_violation';
  end if;
  if v_s.teacher_id = p_to_teacher then
    raise exception 'the subject already has this teacher' using errcode = 'check_violation';
  end if;
  if v_s.conversation_id is not null then
    select * into v_conv from chat.conversation where id = v_s.conversation_id;
    if v_conv.subject_id is distinct from p_subject then
      raise exception 'this subject shares the student''s chat; its teacher cannot change here' using errcode = 'check_violation';
    end if;
  end if;
  update chat.learner_subject set teacher_id = p_to_teacher where id = p_subject;

  if v_conv.id is not null then
    update chat.conversation_member m set left_at = now()
     where m.conversation_id = v_conv.id and m.actor_id = v_s.teacher_id and m.left_at is null;
    if found then
      conversation_id := v_conv.id; removed_teacher_id := v_s.teacher_id; return next;
    end if;
    if not exists (select 1 from chat.conversation_member m
                    where m.conversation_id = v_conv.id and m.actor_id = p_to_teacher and m.left_at is null) then
      insert into chat.conversation_member (conversation_id, actor_id, actor_kind, member_role)
      values (v_conv.id, p_to_teacher, 'teacher', 'teacher');
    end if;
  end if;

  update chat.learner_schedule_slot s
     set valid_to = greatest(s.valid_from, (now() at time zone s.timezone)::date)
   where s.subject_id = p_subject and s.valid_to is null;

  for v_lesson in
    select l.id, l.starts_at, l.ends_at from chat.lesson l
     where l.subject_id = p_subject and l.outcome is null and l.starts_at > now()
     order by l.starts_at
  loop
    if exists (
      select 1 from chat.lesson x
       where x.teacher_id = p_to_teacher
         and (x.outcome is null or x.outcome in ('held', 'student_no_show', 'teacher_no_show'))
         and tstzrange(x.starts_at, x.ends_at) && tstzrange(v_lesson.starts_at, v_lesson.ends_at)) then
      update chat.lesson set outcome = 'rescheduled', outcome_note = 'teacher changed; the new teacher is not free then',
             outcome_by_kind = 'staff', outcome_by = v_actor, outcome_at = now()
       where id = v_lesson.id;
    else
      update chat.lesson set teacher_id = p_to_teacher, reminders_scheduled_at = null where id = v_lesson.id;
    end if;
    update chat.notification set status = 'cancelled'
     where status = 'scheduled' and dedupe_key like '%:' || v_lesson.id::text || ':%';
  end loop;
end;
$$;
revoke all on function chat.change_subject_teacher(uuid, uuid, uuid) from public;
grant execute on function chat.change_subject_teacher(uuid, uuid, uuid) to chat_app;

-- ---------------------------------------------------------------------------
-- 9. (API layer) Package notices of an ADDED subject: closed / reopened, once per change, named by subject (chat.package_event.subject_id).
--    The primary subject's own events (chat.refresh_package_events) read only its own rows.
-- ---------------------------------------------------------------------------
alter table chat.package_event add column subject_id uuid references chat.learner_subject (id) on delete cascade;
create index package_event_subject_idx on chat.package_event (subject_id, at desc) where subject_id is not null;

select pg_temp.patch_fn('chat.refresh_package_events(uuid)'::regprocedure,
  'where e.learner_id = p_learner and e.kind in (''closed'', ''reopened'')',
  'where e.learner_id = p_learner and e.subject_id is null and e.kind in (''closed'', ''reopened'')');

create or replace function chat.refresh_subject_events(p_subject uuid)
returns void
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_s        chat.learner_subject%rowtype;
  v_family   uuid;
  v_key      uuid;
  v_included integer;
  v_closed   boolean;
  v_last     text;
begin
  select * into v_s from chat.learner_subject where id = p_subject;
  if v_s.id is null then
    return;
  end if;
  select l.family_id into v_family from chat.learner l where l.id = v_s.learner_id;
  select p.id into v_key from chat.subject_package p
   where p.subject_id = p_subject and p.voided_at is null order by p.created_at desc, p.id desc limit 1;
  if v_key is null then
    return;
  end if;
  select sum(p.lessons_included)::integer into v_included from chat.subject_package p where p.subject_id = p_subject and p.voided_at is null;
  v_closed := chat.subject_package_closed(p_subject);
  select e.kind into v_last from chat.package_event e
   where e.subject_id = p_subject and e.kind in ('closed', 'reopened') order by e.at desc, e.id desc limit 1;
  if v_closed and v_last is distinct from 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, subject_id)
    values (v_s.organization_id, v_s.learner_id, v_family, v_key, 'closed', v_included, p_subject);
  elsif not v_closed and v_last = 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, subject_id)
    values (v_s.organization_id, v_s.learner_id, v_family, v_key, 'reopened', v_included, p_subject);
  end if;
end;
$$;
revoke all on function chat.refresh_subject_events(uuid) from public;

create or replace function chat.subject_lock_writes_events()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  perform chat.refresh_subject_events(new.subject_id);
  return null;
end;
$$;
create trigger subject_lock_writes_events
  after insert or update on chat.subject_lock
  for each row execute function chat.subject_lock_writes_events();

do $$
declare f text;
begin
  foreach f in array array[
    'chat.lesson_teacher_ok(uuid, uuid, uuid)', 'chat.subject_supervisor(uuid)', 'chat.subject_lessons_used(uuid, date)',
    'chat.subject_balance(uuid)', 'chat.can_grant_subject_extra_lessons(uuid, uuid)',
    'chat.grant_subject_extra_lessons(uuid, uuid, integer, text)', 'chat.subject_extras_left(uuid)', 'chat.subject_package_closed(uuid)']
  loop
    execute format('revoke all on function %s from public', f);
    execute format('grant execute on function %s to chat_app', f);
  end loop;
end $$;

-- Definer functions only the database itself calls (triggers and other definer functions): not executable by a request role.
revoke all on function chat.refresh_subject_lock(uuid, boolean) from public, chat_app;
revoke all on function chat.subject_lock_writes_events() from public, chat_app;
revoke all on function chat.subject_package_refreshes_lock() from public, chat_app;
revoke all on function chat.subject_request_credits_lessons() from public, chat_app;
revoke all on function chat.refresh_subject_events(uuid) from chat_app;

-- Account purge (PD-73): these uuid columns are not personal data of an account and have no foreign key.
select pg_temp.patch_fn('chat._purge_polymorphic_ignored()'::regprocedure,
  '(''learner_access'', ''overdue_instalment_id''),',
  '(''learner_access'', ''overdue_instalment_id''), (''learner_subject'', ''course_id''), (''subject_package'', ''request_id''),');
