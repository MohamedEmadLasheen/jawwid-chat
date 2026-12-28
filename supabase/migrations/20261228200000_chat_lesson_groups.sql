-- PD-94 Group lessons (monthly groups and fixed courses): the database side.
--
-- A group lesson is ONE chat.lesson row (group_id set, learner_id and prospect_id null, kind 'regular'): the teacher's slot is
-- taken once, the teacher double-booking constraint and the "a held lesson has a report" constraints apply unchanged, and there
-- is ONE report per lesson. The students are the group's members (chat.lesson_group_member); what happened to each one is a
-- line of chat.lesson_attendance. The lesson's own outcome is the whole group's (held, teacher cancelled, rescheduled...);
-- a student's absence is never the lesson's outcome (guard_lesson refuses student_no_show / student_apology on a group lesson).
--
-- Everything that counts a lesson for ONE learner (chat.learner_lessons_used, package locks, the apology allowance, make-ups)
-- keys on lesson.learner_id and so never sees a group lesson. A group student's balance is its own ledger,
-- chat.lesson_group_credit, minus the lessons counted in chat.lesson_attendance.
--
-- Payroll marks a group lesson by lesson.group_id IS NOT NULL (so the "rate by number of students" tiers can exclude it).
--
-- Names: "lesson group" in code. "Group" already means a chat group in this repository; the table, the type and the chat
-- ('class_group') are kept apart on purpose.
-- Rollback: db/rollback/20261228200000_chat_lesson_groups.down.sql.

-- ---------------------------------------------------------------------------
-- 1. The group, its members, its weekly times
-- ---------------------------------------------------------------------------
create table chat.lesson_group (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  kind             text not null check (kind in ('monthly', 'course')),
  name             text not null check (length(btrim(name)) between 1 and 120),
  subject          text not null check (length(btrim(subject)) between 1 and 120),
  teacher_id       uuid not null references chat.teacher (id),
  -- The ONE supervisor who follows the whole group, whoever supervises its students.
  supervisor_id    uuid not null references chat.staff (id),
  -- Optional, editable; null = no limit. Never a system-wide limit.
  max_students     integer check (max_students is null or max_students >= 2),
  price_minor      bigint not null check (price_minor >= 0),
  currency         text not null default 'EGP' check (currency ~ '^[A-Z]{3}$'),
  -- A course: start, end and the number of lessons; one price for the whole course. A monthly group: lessons per cycle is
  -- what its weekly times give; it has no end.
  starts_on        date,
  ends_on          date,
  lessons_total    integer check (lessons_total is null or lessons_total >= 1),
  -- none | private (a private trial before subscribing) | group (one trial for the whole group)
  trial_mode       text not null default 'none' check (trial_mode in ('none', 'private', 'group')),
  closed_at        timestamptz,
  created_by       uuid not null references chat.staff (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint lesson_group_course_has_dates_and_lessons
    check ((kind = 'course') = (starts_on is not null and ends_on is not null and lessons_total is not null)),
  constraint lesson_group_course_ends_after_it_starts check (ends_on is null or ends_on >= starts_on)
);
comment on table chat.lesson_group is
  'PD-94: a monthly group or a fixed course. Its lessons are chat.lesson rows with group_id; its students are lesson_group_member.';
create index lesson_group_teacher_idx on chat.lesson_group (teacher_id) where closed_at is null;
create index lesson_group_supervisor_idx on chat.lesson_group (supervisor_id) where closed_at is null;

create table chat.lesson_group_member (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references chat.lesson_group (id),
  learner_id    uuid not null references chat.learner (id),
  -- What THIS student pays per cycle (monthly) or for the whole course. Lower than the group's price, or zero, only as a
  -- grant or an offer.
  price_minor   bigint not null check (price_minor >= 0),
  price_kind    text not null default 'normal' check (price_kind in ('normal', 'grant', 'offer')),
  joined_on     date not null,
  left_on       date,
  -- A monthly group: the day this student's next payment is due (each student renews on their own date). A course: null.
  renewal_on    date,
  added_by      uuid not null references chat.staff (id),
  created_at    timestamptz not null default now(),
  constraint lesson_group_member_span check (left_on is null or left_on >= joined_on),
  constraint lesson_group_member_normal_price_is_not_a_grant check (price_kind <> 'normal' or price_minor >= 0)
);
create unique index lesson_group_member_one_live on chat.lesson_group_member (group_id, learner_id) where left_on is null;
create index lesson_group_member_learner_idx on chat.lesson_group_member (learner_id) where left_on is null;

create table chat.lesson_group_slot (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references chat.organization (id),
  group_id          uuid not null references chat.lesson_group (id),
  weekday           smallint not null check (weekday between 1 and 7),
  start_minute      integer not null check (start_minute between 0 and 1439),
  duration_minutes  integer not null check (duration_minutes between 15 and 240),
  timezone          text not null,
  valid_from        date not null,
  valid_to          date,
  created_by        uuid not null references chat.staff (id),
  created_at        timestamptz not null default now(),
  constraint lesson_group_slot_has_a_span check (valid_to is null or valid_to >= valid_from)
);
create index lesson_group_slot_group_idx on chat.lesson_group_slot (group_id) where valid_to is null;

-- The group's hourly rate for its teacher. Its OWN table (never teacher_pay_terms, whose one-amount CHECK is for the teacher's
-- own pay), written and read only by the pay gate (the Teachers department manager and the super admin). Append-only: a change
-- is a new row.
create table chat.lesson_group_pay (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  group_id        uuid not null references chat.lesson_group (id),
  hourly_rate     numeric(12,2) not null check (hourly_rate >= 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  effective_from  date not null,
  created_by      uuid not null references chat.staff (id),
  created_at      timestamptz not null default now()
);
create index lesson_group_pay_group_idx on chat.lesson_group_pay (group_id, effective_from desc);

-- A student's own ledger in a group: lessons bought (or granted) and what they cost. A late joiner is credited only the
-- remaining lessons; moving between groups or to private carries the remaining VALUE (price_minor / lessons_included per lesson).
create table chat.lesson_group_credit (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references chat.organization (id),
  member_id         uuid not null references chat.lesson_group_member (id),
  lessons_included  integer not null check (lessons_included >= 0),
  price_minor       bigint not null check (price_minor >= 0),
  starts_on         date not null,
  -- payment_request: paid through the payment flow. staff: a grant or an offer recorded by staff (no payment).
  -- carried: the value of lessons moved here from a private package or another group.
  source            text not null check (source in ('payment_request', 'staff', 'carried')),
  request_id        uuid,
  carried_from      text,
  voided_at         timestamptz,
  void_reason       text,
  created_by        uuid references chat.staff (id),
  created_at        timestamptz not null default now(),
  constraint lesson_group_credit_request_source check ((source = 'payment_request') = (request_id is not null))
);
create unique index lesson_group_credit_one_per_request on chat.lesson_group_credit (request_id)
  where request_id is not null and voided_at is null;
create index lesson_group_credit_member_idx on chat.lesson_group_credit (member_id);

-- ---------------------------------------------------------------------------
-- 2. The lesson: group_id, group_slot_id; a group lesson has no single student
-- ---------------------------------------------------------------------------
alter table chat.lesson
  add column group_id uuid references chat.lesson_group (id),
  add column group_slot_id uuid references chat.lesson_group_slot (id);

alter table chat.lesson drop constraint lesson_trial_is_for_a_prospect;
alter table chat.lesson add constraint lesson_trial_is_for_a_prospect
  check ((kind = 'trial') = (prospect_id is not null)
     and (learner_id is null) = (kind = 'trial' or group_id is not null)
     and (group_id is null or (kind = 'regular' and prospect_id is null)));

create index lesson_group_lessons_idx on chat.lesson (group_id, starts_at) where group_id is not null;
create unique index lesson_group_one_per_occurrence on chat.lesson (group_slot_id, starts_at)
  where group_slot_id is not null and (outcome is null or outcome not in ('suspended', 'rescheduled'));

-- A group trial: ONE trial lesson for the whole group (kind 'trial', the prospect of the first booking) is linked to the group.
-- The lesson itself stays a trial. The teacher is paid at the group rate if at least one student subscribes.
alter table chat.trial_prospect add column lesson_group_id uuid references chat.lesson_group (id);

-- ---------------------------------------------------------------------------
-- 3. Attendance: one line per student per group lesson
-- ---------------------------------------------------------------------------
create table chat.lesson_attendance (
  lesson_id     uuid not null references chat.lesson (id),
  learner_id    uuid not null references chat.learner (id),
  organization_id uuid not null references chat.organization (id),
  present       boolean not null default true,
  -- An absent student's lesson is counted, with no make-up.
  counted       boolean not null default true,
  -- Seen only by this student's family and the staff who already see this student's reports. Never on the group's card.
  private_note  text check (private_note is null or length(btrim(private_note)) between 1 and 2000),
  noted_by      uuid,
  recorded_by   uuid not null,
  recorded_at   timestamptz not null default now(),
  primary key (lesson_id, learner_id)
);
create index lesson_attendance_learner_idx on chat.lesson_attendance (learner_id);

-- ---------------------------------------------------------------------------
-- 4. A substitute teacher for one group lesson (recorded in the transaction that changes the lesson's teacher)
-- ---------------------------------------------------------------------------
create table chat.lesson_substitute (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references chat.organization (id),
  lesson_id             uuid not null references chat.lesson (id),
  original_teacher_id   uuid not null references chat.teacher (id),
  substitute_teacher_id uuid not null references chat.teacher (id),
  reason                text,
  set_by                uuid not null references chat.staff (id),
  set_at                timestamptz not null default now(),
  txid                  bigint not null default txid_current(),
  undone_at             timestamptz
);
create unique index lesson_substitute_one_live on chat.lesson_substitute (lesson_id) where undone_at is null;

-- ---------------------------------------------------------------------------
-- 5. A group payment: a payment request names the member it pays for
-- ---------------------------------------------------------------------------
alter table chat.payment_request add column lesson_group_member_id uuid references chat.lesson_group_member (id);
alter table chat.payment_request add column lesson_group_lessons integer check (lesson_group_lessons is null or lesson_group_lessons >= 1);

create or replace function chat.lesson_group_request_credits()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  if new.lesson_group_member_id is null or new.lesson_group_lessons is null then
    return null;
  end if;
  if new.paid_at is not null and new.cancelled_at is null
     and (tg_op = 'INSERT' or old.paid_at is null) then
    insert into chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source, request_id)
    values (new.organization_id, new.lesson_group_member_id, new.lesson_group_lessons, new.amount_minor,
            coalesce(new.period_start, current_date), 'payment_request', new.id)
    on conflict (request_id) where request_id is not null and voided_at is null do nothing;
  elsif tg_op = 'UPDATE' and old.paid_at is not null and new.paid_at is null then
    update chat.lesson_group_credit
       set voided_at = now(), void_reason = 'the payment for it was voided'
     where request_id = new.id and voided_at is null;
  end if;
  return null;
end;
$$;
create trigger payment_request_credits_group_lessons
  after insert or update on chat.payment_request
  for each row execute function chat.lesson_group_request_credits();
revoke all on function chat.lesson_group_request_credits() from public;

-- ---------------------------------------------------------------------------
-- 6. Guards: members, attendance
-- ---------------------------------------------------------------------------
create or replace function chat.guard_lesson_group_member()
returns trigger
language plpgsql
as $$
declare
  v_group chat.lesson_group%rowtype;
  v_learner chat.learner%rowtype;
begin
  select * into v_group from chat.lesson_group where id = new.group_id;
  select * into v_learner from chat.learner where id = new.learner_id;
  if tg_op = 'UPDATE' and (new.group_id, new.learner_id, new.joined_on, new.added_by)
                          is distinct from (old.group_id, old.learner_id, old.joined_on, old.added_by) then
    raise exception 'a group member''s identity never changes' using errcode = 'check_violation';
  end if;
  if v_group.organization_id is distinct from v_learner.organization_id then
    raise exception 'a group and its students share one organization' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' or (old.left_on is not null and new.left_on is null) then
    if v_group.closed_at is not null then
      raise exception 'a closed group takes no new student' using errcode = 'check_violation';
    end if;
    if v_group.max_students is not null and (
         select count(*) from chat.lesson_group_member m
          where m.group_id = new.group_id and m.left_on is null and m.id is distinct from new.id) >= v_group.max_students then
      raise exception 'the group is full' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
create trigger lesson_group_member_is_coherent
  before insert or update on chat.lesson_group_member
  for each row execute function chat.guard_lesson_group_member();
revoke all on function chat.guard_lesson_group_member() from public;

create or replace function chat.guard_lesson_attendance()
returns trigger
language plpgsql
as $$
declare
  v_lesson chat.lesson%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'attendance is never deleted' using errcode = 'check_violation';
  end if;
  select * into v_lesson from chat.lesson where id = new.lesson_id;
  if v_lesson.group_id is null then
    raise exception 'attendance lines belong to group lessons' using errcode = 'check_violation';
  end if;
  if new.organization_id is distinct from v_lesson.organization_id then
    raise exception 'attendance and its lesson share one organization' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' and not exists (
       select 1 from chat.lesson_group_member m
        where m.group_id = v_lesson.group_id and m.learner_id = new.learner_id
          and m.joined_on <= (v_lesson.starts_at at time zone 'UTC')::date + 1
          and (m.left_on is null or m.left_on >= (v_lesson.starts_at at time zone 'UTC')::date - 1)) then
    raise exception 'only a member of the group is marked present or absent' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and (new.lesson_id, new.learner_id) is distinct from (old.lesson_id, old.learner_id) then
    raise exception 'an attendance line''s identity never changes' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger lesson_attendance_is_coherent
  before insert or update or delete on chat.lesson_attendance
  for each row execute function chat.guard_lesson_attendance();
revoke all on function chat.guard_lesson_attendance() from public;

-- ---------------------------------------------------------------------------
-- 7. The lesson guard (as 20261219100000, plus the group arms) and "owes a make-up"
-- ---------------------------------------------------------------------------
create or replace function chat.guard_lesson()
returns trigger
language plpgsql
as $$
declare
  v_learner chat.learner%rowtype;
  v_teacher chat.teacher%rowtype;
  v_missed  chat.lesson%rowtype;
  v_excused boolean;
  v_corr    chat.lesson_correction%rowtype;
  v_from    chat.lesson%rowtype;
  v_len     boolean;
  v_unmerge boolean;
  v_group   chat.lesson_group%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_teacher from chat.teacher where id = new.teacher_id;

    if new.group_id is not null then
      -- GROUP LESSONS (PD-94): one lesson of a lesson group, taught by the group's own teacher. No single learner, so the
      -- learner's-assigned-teacher rule does not apply; the group's members are its students.
      select * into v_group from chat.lesson_group where id = new.group_id;
      if v_group.id is null or v_group.organization_id is distinct from new.organization_id
         or v_teacher.organization_id is distinct from new.organization_id then
        raise exception 'a group lesson, its group and its teacher share one organization' using errcode = 'insufficient_privilege';
      end if;
      if new.kind <> 'regular' or new.learner_id is not null or new.prospect_id is not null or new.makeup_for is not null then
        raise exception 'a group lesson is a regular lesson of the group, with no single student' using errcode = 'check_violation';
      end if;
      if new.teacher_id is distinct from v_group.teacher_id then
        raise exception 'a group lesson is taught by the group''s teacher' using errcode = 'check_violation';
      end if;
      if new.created_by_kind not in ('staff', 'system')
         or (new.created_by_kind = 'staff' and not exists (select 1 from chat.staff s where s.id = new.created_by and s.organization_id = new.organization_id)) then
        raise exception 'a group lesson is booked by staff or the system' using errcode = 'insufficient_privilege';
      end if;
      if not v_teacher.is_active or v_teacher.left_at is not null then
        raise exception 'an inactive teacher cannot be given a lesson' using errcode = 'check_violation';
      end if;
      if new.outcome is not null or new.apology_timing is not null then
        raise exception 'a lesson is born open' using errcode = 'check_violation';
      end if;
      return new;
    end if;

    if new.kind = 'trial' then
      -- A trial: a prospect and a teacher of this organization, booked by staff.
      if v_teacher.organization_id is distinct from new.organization_id
         or not exists (select 1 from chat.trial_prospect p where p.id = new.prospect_id and p.organization_id = new.organization_id) then
        raise exception 'a trial, its prospect and its teacher share one organization' using errcode = 'insufficient_privilege';
      end if;
      if new.created_by_kind <> 'staff'
         or not exists (select 1 from chat.staff s where s.id = new.created_by and s.organization_id = new.organization_id) then
        raise exception 'a trial is booked by staff' using errcode = 'check_violation';
      end if;
      if not v_teacher.is_active or v_teacher.left_at is not null then
        raise exception 'an inactive teacher cannot be given a lesson' using errcode = 'check_violation';
      end if;
      if new.outcome is not null then
        raise exception 'a lesson is born open' using errcode = 'check_violation';
      end if;
      return new;
    end if;

    select * into v_learner from chat.learner where id = new.learner_id;
    if v_learner.organization_id is distinct from new.organization_id
       or v_teacher.organization_id is distinct from new.organization_id then
      raise exception 'a lesson, its learner, its teacher and its author share one organization'
        using errcode = 'insufficient_privilege';
    end if;
    if new.created_by_kind = 'staff'
       and not exists (select 1 from chat.staff s where s.id = new.created_by and s.organization_id = new.organization_id) then
      raise exception 'a lesson, its learner, its teacher and its author share one organization'
        using errcode = 'insufficient_privilege';
    end if;
    if new.created_by_kind in ('contact', 'teacher') then
      if new.created_by_kind = 'contact'
         and not exists (select 1 from chat.contact c where c.id = new.created_by and c.family_id = v_learner.family_id
                            and c.is_active and c.can_message) then
        raise exception 'a family books lessons only for its own children' using errcode = 'insufficient_privilege';
      end if;
      if new.created_by_kind = 'teacher' and new.created_by is distinct from new.teacher_id then
        raise exception 'a teacher books make-ups only for their own lessons' using errcode = 'insufficient_privilege';
      end if;
      if new.moved_from is null then
        select * into v_missed from chat.lesson where id = new.makeup_for;
        if new.kind <> 'makeup' or v_missed.outcome is null
           or v_missed.outcome not in ('teacher_apology', 'teacher_no_show', 'student_apology') then
          raise exception 'only the make-up an apologised or teacher-cancelled lesson owes is booked here'
            using errcode = 'check_violation';
        end if;
      end if;
      if new.starts_at <= now() then
        raise exception 'a make-up is booked in the future' using errcode = 'check_violation';
      end if;
    end if;
    -- PD-31: a moved lesson continues the one it replaces -- same learner, kind
    -- and missed lesson -- which was moved away (rescheduled) in THIS
    -- transaction (outcome_at is now(), the transaction's clock), and is in the
    -- future. So an old rescheduled lesson can never be "continued" to slip past
    -- the make-up rule. A system lesson is never a move.
    if new.moved_from is not null then
      select * into v_from from chat.lesson where id = new.moved_from;
      if v_from.id is null or v_from.learner_id is distinct from new.learner_id
         or v_from.kind is distinct from new.kind or v_from.makeup_for is distinct from new.makeup_for
         or v_from.outcome is distinct from 'rescheduled' or v_from.outcome_at is distinct from now()
         or new.created_by_kind = 'system' then
        raise exception 'a moved lesson continues a lesson of the same learner that was moved away'
          using errcode = 'check_violation';
      end if;
      if new.starts_at <= now() then
        raise exception 'a lesson is moved to the future' using errcode = 'check_violation';
      end if;
    end if;
    if new.created_by_kind = 'system' and new.schedule_slot_id is null then
      raise exception 'the system creates lessons only from a schedule slot' using errcode = 'check_violation';
    end if;
    if not v_teacher.is_active or v_teacher.left_at is not null then
      raise exception 'an inactive teacher cannot be given a lesson' using errcode = 'check_violation';
    end if;
    if v_learner.teacher_id is distinct from new.teacher_id then
      raise exception 'a lesson is taught by the learner''s assigned teacher' using errcode = 'check_violation';
    end if;
    if new.makeup_for is not null and not exists (
      select 1 from chat.lesson m where m.id = new.makeup_for and m.learner_id = new.learner_id
    ) then
      raise exception 'a make-up replaces a lesson of the same learner' using errcode = 'check_violation';
    end if;
    if new.outcome is not null or new.apology_timing is not null then
      raise exception 'a lesson is born open' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  -- UPDATE
  if (new.id, new.organization_id, new.learner_id, new.prospect_id, new.kind, new.makeup_for, new.created_by,
      new.created_by_kind, new.schedule_slot_id, new.created_at, new.moved_from, new.group_id, new.group_slot_id)
     is distinct from
     (old.id, old.organization_id, old.learner_id, old.prospect_id, old.kind, old.makeup_for, old.created_by,
      old.created_by_kind, old.schedule_slot_id, old.created_at, old.moved_from, old.group_id, old.group_slot_id) then
    raise exception 'a lesson''s identity never changes' using errcode = 'check_violation';
  end if;

  -- PD-79: a supervisor's length change (chat.lesson_length_change, written in THIS transaction) is the one lawful reason to
  -- change a lesson's end, its weight or its original length -- even after it was closed -- and to put a merged-away lesson back.
  select exists (
    select 1 from chat.lesson_length_change c
     where c.lesson_id = new.id and (c.txid = txid_current() or c.undo_txid = txid_current())
  ) into v_len;
  select exists (
    select 1 from chat.lesson_length_change c
     where c.merged_lesson_id = new.id and c.undo_txid = txid_current()
  ) into v_unmerge;

  if (new.weight, new.original_minutes) is distinct from (old.weight, old.original_minutes) and not v_len then
    raise exception 'a lesson''s weight and length change only through a recorded length change' using errcode = 'check_violation';
  end if;

  if old.outcome is not null
     and (new.teacher_id, new.starts_at) is distinct from (old.teacher_id, old.starts_at) then
    raise exception 'a closed lesson cannot be moved' using errcode = 'check_violation';
  end if;
  if old.outcome is not null and new.ends_at is distinct from old.ends_at and not v_len then
    raise exception 'a closed lesson cannot be moved' using errcode = 'check_violation';
  end if;

  -- PD-79: undoing a merge puts the lesson it removed back on the schedule (rescheduled -> open), nothing else.
  if v_unmerge and old.outcome = 'rescheduled' and new.outcome is null then
    new.outcome_note := null;
    new.outcome_by_kind := null;
    new.outcome_by := null;
    new.outcome_at := null;
    new.apology_timing := null;
    return new;
  end if;

  if new.teacher_id is distinct from old.teacher_id then
    if new.group_id is not null then
      -- A group lesson goes to a substitute only when the supervisor recorded it in THIS transaction (chat.lesson_substitute).
      if old.outcome is not null or not exists (
           select 1 from chat.lesson_substitute s
            where s.lesson_id = new.id and s.substitute_teacher_id = new.teacher_id and s.txid = txid_current() and s.undone_at is null)
         or not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id
                          and t.is_active and t.left_at is null) then
        raise exception 'a group lesson goes to a substitute teacher only by a recorded substitution' using errcode = 'check_violation';
      end if;
    elsif new.kind = 'trial' then
      -- A trial may be handed to another active teacher of the organization.
      if not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id
                       and t.is_active and t.left_at is null) then
        raise exception 'a trial moves only to an active teacher of its organization' using errcode = 'check_violation';
      end if;
    elsif not exists (select 1 from chat.learner l where l.id = new.learner_id and l.teacher_id = new.teacher_id) then
      raise exception 'a lesson moves only to the learner''s assigned teacher' using errcode = 'check_violation';
    end if;
  end if;

  if new.outcome is not distinct from old.outcome then
    if (new.outcome_note, new.outcome_by_kind, new.outcome_by, new.outcome_at, new.apology_timing)
       is distinct from (old.outcome_note, old.outcome_by_kind, old.outcome_by, old.outcome_at, old.apology_timing) then
      raise exception 'an outcome is written once' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.outcome is null then
    raise exception 'a closed lesson is never reopened' using errcode = 'check_violation';
  end if;

  if new.group_id is not null and new.outcome in ('student_apology', 'student_no_show') then
    raise exception 'a student''s absence from a group lesson is a line of its attendance, not the lesson''s outcome'
      using errcode = 'check_violation';
  end if;

  select exists (
    select 1 from chat.lesson_ruling r
     where r.lesson_id = new.id and r.kind = 'late_apology' and r.decision = 'excused'
  ) into v_excused;

  select * into v_corr from chat.lesson_correction c
   where c.lesson_id = new.id and c.txid = txid_current()
     and c.from_outcome is not distinct from old.outcome and c.to_outcome = new.outcome
   order by c.corrected_at desc
   limit 1;

  if old.outcome = 'voided' then
    raise exception 'a voided lesson is final' using errcode = 'check_violation';
  end if;

  if new.outcome = 'voided' and v_corr.id is null then
    raise exception 'a lesson is voided only by a recorded correction' using errcode = 'check_violation';
  end if;

  if old.outcome is not null then
    if new.kind = 'trial' and (old.outcome = 'held' or old.outcome = 'student_no_show') and (new.outcome = 'held' or new.outcome = 'student_no_show')
       and chat.caller_is_server_side() and coalesce(current_setting('chat.correcting_trial', true), '') = 'on' then
      -- Trial journey (20261021100000): a supervisor's correction of a trial's
      -- attendance, made only through TrialService's correction (history in
      -- chat.trial_outcome_revision).
      null;
    -- PD-15: two changes are lawful for a learner's lesson: an absence the
    -- supervisor excused, and a correction recorded in this very transaction.
    elsif not ((old.outcome = 'student_no_show' and new.outcome = 'student_apology' and v_excused)
               or v_corr.id is not null) then
      raise exception 'an outcome is written once; only an excusing ruling or a recorded correction changes it'
        using errcode = 'check_violation';
    end if;
  elsif new.outcome in ('held', 'student_no_show', 'teacher_no_show') then
    if now() < old.starts_at then
      raise exception 'a lesson that has not started cannot be held or missed' using errcode = 'check_violation';
    end if;
  elsif new.outcome = 'student_apology' then
    if now() >= old.starts_at and not v_excused then
      raise exception 'an apology after the start is a late apology, decided by a ruling'
        using errcode = 'check_violation';
    end if;
  elsif new.outcome = 'teacher_apology' then
    if now() >= old.starts_at then
      raise exception 'a teacher apology after the start is a teacher absence' using errcode = 'check_violation';
    end if;
  elsif new.outcome in ('rescheduled', 'suspended') then
    if now() >= old.starts_at then
      raise exception 'only a lesson that has not started can be moved or suspended' using errcode = 'check_violation';
    end if;
  end if;

  new.apology_timing := case
    when new.outcome <> 'student_apology' then null
    when v_corr.id is not null then v_corr.apology_timing
    when now() < old.starts_at then 'before_start'
    else 'after_start'
  end;
  new.outcome_at := now();
  return new;
end;
$$;

revoke all on function chat.guard_lesson() from public;

-- A group lesson never owes a make-up (a teacher's miss postpones the whole group; an absent student's lesson is counted).
create or replace function chat.lesson_owes_makeup(p_lesson uuid, p_causes text[])
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce((
    select l.kind <> 'trial'
           and l.group_id is null
           and chat.lesson_is_makeup_cause(l.outcome, l.cancel_cause, p_causes)
           and not (l.outcome = 'student_apology' and chat.lesson_counts(l))
           and not exists (
             select 1 from chat.lesson m
              where m.makeup_for = l.id and m.kind = 'makeup'
                and (m.outcome is null or m.outcome not in ('teacher_apology', 'teacher_no_show', 'admin_cancelled', 'rescheduled', 'voided')))
           and not exists (select 1 from chat.lesson_ruling r where r.lesson_id = l.id and r.kind = 'makeup_followup')
      from chat.lesson l
     where l.id = p_lesson), false);
$$;

-- ---------------------------------------------------------------------------
-- 8. Clashes: the teacher AND every student of the group
-- ---------------------------------------------------------------------------
-- Every live lesson (private, make-up or another group's) a student has in a time range. A trial has no learner and is not listed.
create or replace function chat.learner_busy(p_learner uuid, p_from timestamptz, p_to timestamptz, p_except_group uuid default null)
returns table (lesson_id uuid, starts_at timestamptz, ends_at timestamptz, group_id uuid)
language sql
stable
set search_path = chat, pg_temp
as $$
  select l.id, l.starts_at, l.ends_at, l.group_id
    from chat.lesson l
   where tstzrange(l.starts_at, l.ends_at) && tstzrange(p_from, p_to)
     and (l.outcome is null or l.outcome in ('held', 'student_no_show', 'teacher_no_show'))
     and l.kind in ('regular', 'makeup')
     and (l.group_id is distinct from p_except_group or p_except_group is null)
     and (l.learner_id = p_learner
          or (l.group_id is not null and exists (
                select 1 from chat.lesson_group_member m
                 where m.group_id = l.group_id and m.learner_id = p_learner
                   and m.joined_on <= (l.starts_at at time zone 'UTC')::date + 1
                   and (m.left_on is null or m.left_on >= (l.starts_at at time zone 'UTC')::date - 1))));
$$;
revoke all on function chat.learner_busy(uuid, timestamptz, timestamptz, uuid) from public;

-- The members of a group who are busy during a time range (for the group's own lessons and for new slots).
create or replace function chat.lesson_group_clashes(p_group uuid, p_from timestamptz, p_to timestamptz)
returns table (learner_id uuid, lesson_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = chat, pg_temp
as $$
  select m.learner_id, b.lesson_id, b.starts_at, b.ends_at
    from chat.lesson_group_member m
    cross join lateral chat.learner_busy(m.learner_id, p_from, p_to, p_group) b
   where m.group_id = p_group and m.left_on is null;
$$;
revoke all on function chat.lesson_group_clashes(uuid, timestamptz, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 9. Balance of one student in a group
-- ---------------------------------------------------------------------------
create or replace function chat.lesson_group_lessons_left(p_member uuid)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select (coalesce((select sum(c.lessons_included) from chat.lesson_group_credit c
                     where c.member_id = p_member and c.voided_at is null), 0)
          - coalesce((select count(*) from chat.lesson_group_member m
                       join chat.lesson l on l.group_id = m.group_id and l.starts_at >= m.joined_on::timestamptz
                       join chat.lesson_attendance a on a.lesson_id = l.id and a.learner_id = m.learner_id and a.counted
                      where m.id = p_member and l.outcome = 'held'), 0))::integer;
$$;
revoke all on function chat.lesson_group_lessons_left(uuid) from public;

-- ---------------------------------------------------------------------------
-- 10. Weekly times become lessons: ONE lesson per occurrence, for the whole group
-- ---------------------------------------------------------------------------
create or replace function chat.materialize_group_lessons(p_from timestamptz, p_until timestamptz)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('chat.materialize_group_lessons'));
  with occurrences as (
    select s.id as slot_id, s.organization_id, s.duration_minutes, s.timezone, g.id as group_id, g.teacher_id, g.kind as group_kind,
           g.starts_on, g.ends_on, g.lessons_total,
           d::date as day, ((d::date + make_interval(mins => s.start_minute)) at time zone s.timezone) as at
      from chat.lesson_group_slot s
      join chat.lesson_group g on g.id = s.group_id and g.closed_at is null
      cross join lateral generate_series(
        greatest(s.valid_from, coalesce(g.starts_on, s.valid_from), (p_from at time zone s.timezone)::date),
        least(coalesce(s.valid_to - 1, 'infinity'::date), coalesce(g.ends_on, 'infinity'::date), (p_until at time zone s.timezone)::date),
        interval '1 day') d
     where extract(isodow from d) = s.weekday
  ), eligible as (
    select o.*, row_number() over (partition by o.group_id order by o.at) as rn
      from occurrences o
      join chat.teacher t on t.id = o.teacher_id and t.is_active and t.left_at is null
     where o.at >= p_from and o.at < p_until
       and not exists (select 1 from chat.teacher_day_off off where off.teacher_id = o.teacher_id and off.day = o.day)
       and not exists (
         select 1 from chat.lesson x
          where x.teacher_id = o.teacher_id
            and (x.outcome is null or x.outcome in ('held', 'student_no_show', 'teacher_no_show'))
            and tstzrange(x.starts_at, x.ends_at) && tstzrange(o.at, o.at + make_interval(mins => o.duration_minutes)))
  )
  insert into chat.lesson (organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id, group_slot_id)
  select e.organization_id, null, e.teacher_id, 'regular', e.at, e.at + make_interval(mins => e.duration_minutes), 'system', null, e.group_id, e.slot_id
    from eligible e
   -- A course has exactly its number of lessons: the ones already booked (not moved or voided) count first.
   where e.group_kind = 'monthly'
      or (select count(*) from chat.lesson x where x.group_id = e.group_id
             and (x.outcome is null or x.outcome not in ('rescheduled', 'suspended', 'voided', 'teacher_apology', 'admin_cancelled')))
         + e.rn <= e.lessons_total
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function chat.materialize_group_lessons(timestamptz, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 11. Closed to the application's role until a service reaches it
-- ---------------------------------------------------------------------------
alter table chat.lesson_group enable row level security;
alter table chat.lesson_group_member enable row level security;
alter table chat.lesson_group_slot enable row level security;
alter table chat.lesson_group_pay enable row level security;
alter table chat.lesson_group_credit enable row level security;
alter table chat.lesson_attendance enable row level security;
alter table chat.lesson_substitute enable row level security;
revoke all on chat.lesson_group, chat.lesson_group_member, chat.lesson_group_slot, chat.lesson_group_pay,
  chat.lesson_group_credit, chat.lesson_attendance, chat.lesson_substitute from public, anon, authenticated, chat_app;

-- PD-73 (account purge) must know every uuid column without a foreign key. This is the list as of 20261228110000 (PD-92)
-- plus the three columns of the group lesson tables that are deliberately not followed.
create or replace function chat._purge_polymorphic_ignored()
returns table (child text, col text)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select * from (values
    ('appreciation_certificate', 'request_key'), ('audit_log', 'actor_id'), ('audit_log', 'entity_id'),
    ('audit_log', 'impersonation_id'), ('call', 'initiator_id'), ('config', 'updated_by'),
    ('content_report', 'subject_id'), ('conversation_seat', 'source_id'), ('event_log', 'actor_id'),
    ('family_instalment', 'plan_id'),
    ('learner_access', 'overdue_instalment_id'), ('learner_access_event', 'overdue_instalment_id'),
    ('learner_reward_event', 'client_event_id'), ('learner_subscription', 'payment_id'),
    ('learner_subscription', 'plan_ref'), ('learner_subscription', 'request_id'),
    ('legal_document_version', 'created_by'), ('lesson', 'created_by'), ('lesson', 'outcome_by'),
    ('lesson_report', 'entered_by'), ('lesson_report_revision', 'by_id'), ('lesson_ruling', 'opened_by'),
    ('material_open', 'opened_by'), ('memorization_mark', 'by_id'), ('message', 'deleted_by'),
    ('message_approval', 'requested_by'), ('message_mention', 'mentioned_by'),
    ('message_mention', 'resolved_by'), ('message_pin', 'pinned_by'), ('message_revision', 'edited_by'),
    ('notification_item', 'owner_id'), ('package_event', 'subscription_id'),
    ('principal_revocation', 'account_id'), ('principal_revocation', 'principal_id'),
    ('principal_revocation', 'requested_by'), ('push_attempt', 'call_id'), ('quick_reply', 'created_by'),
    ('quick_reply', 'updated_by'), ('report_correction_request', 'resolved_by'),
    ('schedule_change_request', 'requested_by'), ('scheduled_call', 'cancelled_by'),
    ('scheduled_call', 'created_by'), ('story_audience', 'ref_id'), ('supervision_case', 'subject_id'),
    ('supervisor_cover_line', 'message_id'), ('teacher_leave_request', 'ended_by'),
    ('apology_request', 'requested_by'), ('whiteboard_access_log', 'viewer_id'),
    ('whiteboard_asset', 'claim_token'), ('work_task', 'closed_by'), ('work_task', 'source_id'),
    ('work_task_event', 'actor_id'), ('work_task_event', 'from_assignee'), ('work_task_event', 'to_assignee'),
    ('work_task_package_episode', 'subscription_id'),
    ('money_in_posting', 'ref_id'),
    -- PD-92: a teacher application is a hiring record. Who acted on it, who wrote a saved text and the planned teacher id
    -- are history of the application, not personal data of an account: a purge of that account never follows them.
    ('teacher_application', 'planned_teacher_id'), ('teacher_application_event', 'actor_id'),
    ('teacher_application_message', 'created_by'), ('teacher_application_text', 'updated_by'),
    -- PD-79: a batch groups the rows of one length change; it names no account or person.
    -- PD-94: who recorded or noted an attendance line, and which payment request paid a group credit, are history of that
    -- group lesson, not personal data of an account: a purge never follows them.
    ('lesson_attendance', 'recorded_by'), ('lesson_attendance', 'noted_by'), ('lesson_group_credit', 'request_id'),
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;
