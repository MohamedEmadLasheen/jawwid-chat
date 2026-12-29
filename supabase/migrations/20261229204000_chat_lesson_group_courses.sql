-- PD-94 (courses): a course can hold several subjects (each with its own teacher and weekly times), a group lesson can go to a
-- substitute teacher, a group can have several supervisors (each with a written responsibility), and the group teacher rate can be
-- set per teacher. Existing groups are untouched: their own subject/teacher stay on chat.lesson_group (the FIRST subject) and
-- their one supervisor stays lesson_group.supervisor_id (the FIRST supervisor); the new tables hold only the EXTRA ones.

-- 1. Extra subjects of a course. The group's own subject + teacher (lesson_group.subject / teacher_id) remain the first subject.
create table chat.lesson_group_subject (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  group_id        uuid not null references chat.lesson_group (id),
  subject         text not null check (length(btrim(subject)) between 1 and 120),
  teacher_id      uuid not null references chat.teacher (id),
  position        integer not null default 1,
  removed_at      timestamptz,
  created_by      uuid not null references chat.staff (id),
  created_at      timestamptz not null default now()
);
create index lesson_group_subject_group_idx on chat.lesson_group_subject (group_id) where removed_at is null;

-- The weekly time of an extra subject names it; null = the group's first subject.
alter table chat.lesson_group_slot add column subject_id uuid references chat.lesson_group_subject (id);
create index lesson_group_slot_subject_idx on chat.lesson_group_slot (subject_id) where subject_id is not null;

-- 2. Extra supervisors of a group, each with a written note of what they are responsible for (a note, not a permission).
create table chat.lesson_group_supervisor (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  group_id        uuid not null references chat.lesson_group (id),
  staff_id        uuid not null references chat.staff (id),
  responsibility  text check (responsibility is null or length(responsibility) <= 300),
  position        integer not null default 1,
  removed_at      timestamptz,
  added_by        uuid not null references chat.staff (id),
  created_at      timestamptz not null default now()
);
create unique index lesson_group_supervisor_one_live on chat.lesson_group_supervisor (group_id, staff_id) where removed_at is null;

-- 3. The note on the first supervisor, and the pay rate of one teacher (null teacher = the whole group's rate, as before).
alter table chat.lesson_group add column supervisor_responsibility text check (supervisor_responsibility is null or length(supervisor_responsibility) <= 300);
alter table chat.lesson_group_pay add column teacher_id uuid references chat.teacher (id);

-- A fixed substitute teacher per subject (optional): offered first when the subject's teacher cannot give a lesson. It is never put
-- on a lesson by itself, and it is never the subject's own teacher. The same teacher may teach several subjects and may be the
-- fixed substitute of another one: nothing here is unique per teacher.
alter table chat.lesson_group add column substitute_teacher_id uuid references chat.teacher (id);
alter table chat.lesson_group add constraint lesson_group_substitute_is_not_the_teacher check (substitute_teacher_id is distinct from teacher_id);
alter table chat.lesson_group_subject add column substitute_teacher_id uuid references chat.teacher (id);
alter table chat.lesson_group_subject add constraint lesson_group_subject_substitute_is_not_the_teacher check (substitute_teacher_id is distinct from teacher_id);

alter table chat.lesson_group_subject enable row level security;
alter table chat.lesson_group_supervisor enable row level security;
revoke all on chat.lesson_group_subject, chat.lesson_group_supervisor from public, anon, authenticated, chat_app;

-- 4. Who may teach a group lesson: the teacher of its subject.
create or replace function chat.group_lesson_teacher_ok(p_group uuid, p_slot uuid, p_teacher uuid)
returns boolean
language sql stable
as $$
  select p_teacher is not distinct from coalesce(
    (select sub.teacher_id from chat.lesson_group_slot s join chat.lesson_group_subject sub on sub.id = s.subject_id where s.id = p_slot),
    (select g.teacher_id from chat.lesson_group g where g.id = p_group));
$$;
revoke all on function chat.group_lesson_teacher_ok(uuid, uuid, uuid) from public;
grant execute on function chat.group_lesson_teacher_ok(uuid, uuid, uuid) to chat_app;


-- 5. Every supervisor of a group: the first one (lesson_group.supervisor_id) and the live extras.
create or replace function chat.lesson_group_supervisor_ids(p_group uuid)
returns uuid[]
language sql stable
as $$
  select coalesce(array_agg(x), '{}'::uuid[]) from (
    select g.supervisor_id as x from chat.lesson_group g where g.id = p_group
    union
    select e.staff_id from chat.lesson_group_supervisor e where e.group_id = p_group and e.removed_at is null) t;
$$;
revoke all on function chat.lesson_group_supervisor_ids(uuid) from public;
grant execute on function chat.lesson_group_supervisor_ids(uuid) to chat_app;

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
      if not chat.group_lesson_teacher_ok(new.group_id, new.group_slot_id, new.teacher_id) then
        raise exception 'a group lesson is taught by the teacher of its subject' using errcode = 'check_violation';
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
      -- A hand-over of the whole group (the group row already names the new teacher) moves its OPEN lessons too.
      if old.outcome is not null or not (
           exists (select 1 from chat.lesson_substitute s
                    where s.lesson_id = new.id and s.substitute_teacher_id = new.teacher_id and s.txid = txid_current() and s.undone_at is null)
           or (old.outcome is null and chat.group_lesson_teacher_ok(new.group_id, new.group_slot_id, new.teacher_id)))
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

create or replace function chat.materialize_group_lessons(p_from timestamptz, p_until timestamptz)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('chat.materialize_group_lessons'));
  with occurrences as (
    select s.id as slot_id, s.organization_id, s.duration_minutes, s.timezone, g.id as group_id, s.subject_id, coalesce(sub.teacher_id, g.teacher_id) as teacher_id, g.kind as group_kind,
           g.starts_on, g.ends_on, g.lessons_total,
           d::date as day, ((d::date + make_interval(mins => s.start_minute)) at time zone s.timezone) as at
      from chat.lesson_group_slot s
      join chat.lesson_group g on g.id = s.group_id and g.closed_at is null
      left join chat.lesson_group_subject sub on sub.id = s.subject_id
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
       -- A day staff cancelled (or the teacher apologised for) stays cancelled when the weekly time changes later.
       and not exists (
         select 1 from chat.lesson c
           left join chat.lesson_group_slot cs on cs.id = c.group_slot_id
          where c.group_id = o.group_id and c.outcome in ('admin_cancelled', 'teacher_apology')
            and cs.subject_id is not distinct from o.subject_id
            and (c.starts_at at time zone o.timezone)::date = o.day)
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

-- 6. The group chat admits the teacher of any subject of the group (the guard of 20261228200002 named only the first).
create or replace function chat.guard_class_group_member()
returns trigger
language plpgsql
as $$
declare
  v_conv  record;
  v_group record;
begin
  if new.left_at is not null then
    return new;
  end if;
  select id, type, organization_id, lesson_group_id into v_conv from chat.conversation where id = new.conversation_id;
  -- Only a chat that belongs to a lesson group is guarded here; a class_group without one keeps its older rules (BR-1).
  if v_conv.type is distinct from 'class_group' or v_conv.lesson_group_id is null then
    return new;
  end if;
  select id, teacher_id into v_group from chat.lesson_group where id = v_conv.lesson_group_id;
  if new.actor_kind = 'contact' then
    if new.member_role <> 'parent' or not exists (
         select 1
           from chat.contact ct
           join chat.learner l on l.family_id = ct.family_id and l.purged_at is null
           join chat.lesson_group_member gm on gm.learner_id = l.id and gm.group_id = v_group.id and gm.left_on is null
          where ct.id = new.actor_id and ct.organization_id = v_conv.organization_id) then
      raise exception 'a group chat admits only a parent of a family with a live student in the group'
        using errcode = 'check_violation';
    end if;
  elsif new.actor_kind = 'teacher' then
    -- PD-94 (courses): the teacher of ANY live subject of the group (its first subject's, or an extra subject's) is a member.
    if new.member_role <> 'teacher' or not (new.actor_id = v_group.teacher_id or exists (
         select 1 from chat.lesson_group_subject x where x.group_id = v_group.id and x.removed_at is null and x.teacher_id = new.actor_id)) then
      raise exception 'a group chat admits only the group''s own teacher' using errcode = 'check_violation';
    end if;
  elsif new.actor_kind = 'staff' then
    if new.member_role not in ('admin', 'observer') or not exists (
         select 1 from chat.staff s
          where s.id = new.actor_id and s.organization_id = v_conv.organization_id and s.is_active and s.left_at is null) then
      raise exception 'a group chat admits only active staff of its organization' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
