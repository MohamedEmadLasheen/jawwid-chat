-- PD-78 Change a lesson's length: merge it with the next one, or extend it.
--
--   * chat.lesson.weight (1 or 2): how many package lessons the lesson is. A merged lesson is 2. It is the ONE multiplier:
--     the balance (chat.learner_lessons_used), the statistics (chat.teacher_lesson_stats) and the report count
--     (chat.teacher_report_timeliness) sum it. Minutes (statistics, payroll hours) already read ends_at - starts_at.
--   * chat.lesson.original_minutes: the length before an extension (null when never extended).
--   * chat.lesson_length_change: one row per lesson changed, with who/when/why, the old and new end and weight; undone once
--     (undone_by/undone_at/undo_txid). Append-only otherwise. One live change per lesson.
--   * chat.guard_lesson honours a change row only in the transaction that wrote it (the same pattern as chat.lesson_correction):
--     it is the only lawful reason to change the end, weight or original length of a lesson, closed or not, and to reopen
--     the lesson a merge removed (rescheduled -> open).
--   * chat.lesson_length_rule: the length the package's still-to-come lessons get ("all remaining lessons"); chat.materialize_lessons
--     applies it to the lessons it creates later and records each one in the same batch, so one undo restores them all.
--   * The lesson a merge removes becomes `rescheduled` (not an absence, not an excuse, counted for nobody, hidden from lists).
--     chat.skip_moved_occurrence now also stops the weekly materializer from creating it again.
-- Forward-only. Rollback: db/rollback/20261219100000_chat_lesson_length_change.down.sql.

alter table chat.lesson
  add column weight smallint not null default 1 check (weight in (1, 2)),
  add column original_minutes integer check (original_minutes is null or original_minutes between 1 and 600);

create table chat.lesson_length_change (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references chat.organization (id),
  batch_id         uuid not null,
  lesson_id        uuid not null references chat.lesson (id),
  kind             text not null check (kind in ('merge', 'extend')),
  scope            text check (scope in ('this', 'rest')),
  merged_lesson_id uuid references chat.lesson (id),
  old_ends_at      timestamptz not null,
  new_ends_at      timestamptz not null,
  old_weight       smallint not null check (old_weight in (1, 2)),
  new_weight       smallint not null check (new_weight in (1, 2)),
  old_original_minutes integer,
  reason           text check (reason is null or length(btrim(reason)) between 1 and 1000),
  changed_by       uuid not null references chat.staff (id),
  changed_at       timestamptz not null default now(),
  undone_by        uuid references chat.staff (id),
  undone_at        timestamptz,
  txid             bigint not null default txid_current(),
  undo_txid        bigint,
  constraint lesson_length_change_merge_names_its_lesson check ((kind = 'merge') = (merged_lesson_id is not null)),
  constraint lesson_length_change_extend_has_a_scope check ((kind = 'extend') = (scope is not null)),
  constraint lesson_length_change_changes_something check (new_ends_at <> old_ends_at or new_weight <> old_weight),
  constraint lesson_length_change_undo_is_whole check ((undone_at is null) = (undone_by is null) and (undone_at is null) = (undo_txid is null))
);

comment on table chat.lesson_length_change is
  'PD-78: a supervisor''s merge or extension of one lesson. Honoured by chat.guard_lesson only in the transaction that wrote it (or undid it).';

create unique index lesson_length_change_one_live on chat.lesson_length_change (lesson_id) where undone_at is null;
create unique index lesson_length_change_one_merge_live on chat.lesson_length_change (merged_lesson_id) where undone_at is null and merged_lesson_id is not null;
create index lesson_length_change_batch_idx on chat.lesson_length_change (batch_id);

create or replace function chat.guard_lesson_length_change()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
declare
  v_lesson chat.lesson%rowtype;
  prior    chat.lesson_length_change%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'a length change is never deleted' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    select * into v_lesson from chat.lesson where id = new.lesson_id;
    if v_lesson.id is null or v_lesson.organization_id is distinct from new.organization_id then
      raise exception 'a length change belongs to its lesson''s organization' using errcode = 'insufficient_privilege';
    end if;
    if v_lesson.kind not in ('regular', 'makeup') then
      raise exception 'only a student''s regular or make-up lesson changes length' using errcode = 'check_violation';
    end if;
    -- Who may is the API's rule (the child's supervisor, their active backup, the managers above, the super admin: a backup is a
    -- link, not a department seat); the database refuses anyone who is not active staff of the lesson's organization.
    if not exists (select 1 from chat.staff s where s.id = new.changed_by and s.organization_id = new.organization_id
                      and s.is_active and s.left_at is null) then
      raise exception 'a lesson''s length is changed by active staff of its organization' using errcode = 'insufficient_privilege';
    end if;
    new.changed_at := now();
    new.txid := txid_current();
    new.undone_at := null; new.undone_by := null; new.undo_txid := null;
    return new;
  end if;
  -- UPDATE: only the one-time undo.
  prior := old;
  if prior.undone_at is not null then
    raise exception 'a length change is undone once' using errcode = 'check_violation';
  end if;
  if (new.id, new.organization_id, new.batch_id, new.lesson_id, new.kind, new.scope, new.merged_lesson_id, new.old_ends_at, new.new_ends_at,
      new.old_weight, new.new_weight, new.old_original_minutes, new.reason, new.changed_by, new.changed_at, new.txid)
     is distinct from
     (prior.id, prior.organization_id, prior.batch_id, prior.lesson_id, prior.kind, prior.scope, prior.merged_lesson_id, prior.old_ends_at, prior.new_ends_at,
      prior.old_weight, prior.new_weight, prior.old_original_minutes, prior.reason, prior.changed_by, prior.changed_at, prior.txid) then
    raise exception 'a length change is never edited' using errcode = 'check_violation';
  end if;
  if new.undone_by is null or not exists (select 1 from chat.staff s where s.id = new.undone_by and s.organization_id = new.organization_id
                                             and s.is_active and s.left_at is null) then
    raise exception 'a lesson''s length is changed by active staff of its organization' using errcode = 'insufficient_privilege';
  end if;
  new.undone_at := now();
  new.undo_txid := txid_current();
  return new;
end;
$$;

create trigger lesson_length_change_is_coherent
  before insert or update or delete on chat.lesson_length_change
  for each row execute function chat.guard_lesson_length_change();

alter table chat.lesson_length_change enable row level security;
revoke all on chat.lesson_length_change from public, anon, authenticated, chat_app;
revoke all on function chat.guard_lesson_length_change() from public;

-- ---------------------------------------------------------------------------
-- The lesson guard: as 20261026110000, plus the length-change authority (see the PD-78 blocks).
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
begin
  if tg_op = 'INSERT' then
    select * into v_teacher from chat.teacher where id = new.teacher_id;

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
      new.created_by_kind, new.schedule_slot_id, new.created_at, new.moved_from)
     is distinct from
     (old.id, old.organization_id, old.learner_id, old.prospect_id, old.kind, old.makeup_for, old.created_by,
      old.created_by_kind, old.schedule_slot_id, old.created_at, old.moved_from) then
    raise exception 'a lesson''s identity never changes' using errcode = 'check_violation';
  end if;

  -- PD-78: a supervisor's length change (chat.lesson_length_change, written in THIS transaction) is the one lawful reason to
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

  -- PD-78: undoing a merge puts the lesson it removed back on the schedule (rescheduled -> open), nothing else.
  if v_unmerge and old.outcome = 'rescheduled' and new.outcome is null then
    new.outcome_note := null;
    new.outcome_by_kind := null;
    new.outcome_by := null;
    new.outcome_at := null;
    new.apology_timing := null;
    return new;
  end if;

  if new.teacher_id is distinct from old.teacher_id then
    if new.kind = 'trial' then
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

-- ---------------------------------------------------------------------------
-- A lesson a merge removed is not re-created by the weekly materializer.
-- ---------------------------------------------------------------------------
create or replace function chat.skip_moved_occurrence()
returns trigger
language plpgsql
as $$
begin
  if new.created_by_kind = 'system' and new.schedule_slot_id is not null and new.learner_id is not null and exists (
    select 1 from chat.lesson x
     where x.learner_id = new.learner_id
       and x.starts_at = new.starts_at
       and (x.outcome is null
            or x.outcome not in ('suspended', 'rescheduled')
            or (x.outcome = 'rescheduled' and exists (select 1 from chat.lesson y where y.moved_from = x.id))
            -- PD-78: merged into the lesson before it: not created again.
            or (x.outcome = 'rescheduled' and exists (
                  select 1 from chat.lesson_length_change c where c.merged_lesson_id = x.id and c.undone_at is null)))) then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function chat.skip_moved_occurrence() from public;

-- ---------------------------------------------------------------------------
-- The ONE multiplier: the balance, the statistics and the report count sum chat.lesson.weight.
-- ---------------------------------------------------------------------------
create or replace function chat.learner_lessons_used(p_learner uuid, p_from date)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(sum(l.weight), 0)::integer from chat.lesson l
   where l.learner_id = p_learner
     and chat.lesson_counts(l)
     and (l.starts_at at time zone chat.pd030_zone())::date >= p_from;
$$;

drop function chat.teacher_lesson_stats(uuid, timestamptz, timestamptz);
create function chat.teacher_lesson_stats(p_org uuid, p_from timestamptz, p_to timestamptz)
returns table (
  teacher_id uuid,
  category text,
  kind text,
  duration_minutes integer,
  counted boolean,
  lessons integer,
  minutes integer
)
language sql
stable
as $$
  select l.teacher_id,
         chat.lesson_category(l.outcome, l.starts_at) as category,
         l.kind,
         (extract(epoch from (l.ends_at - l.starts_at)) / 60)::integer as duration_minutes,
         chat.lesson_counts(l) as counted,
         sum(l.weight)::integer as lessons,
         sum(extract(epoch from (l.ends_at - l.starts_at)) / 60)::integer as minutes
    from chat.lesson l
   where l.organization_id = p_org
     and l.starts_at >= p_from and l.starts_at < p_to
     and l.outcome is distinct from 'voided'
   group by 1, 2, 3, 4, 5;
$$;
revoke all on function chat.teacher_lesson_stats(uuid, timestamptz, timestamptz) from public;

create or replace function chat.teacher_report_timeliness(
  p_org uuid, p_from timestamptz, p_to timestamptz, p_grace interval
)
returns table (teacher_id uuid, reports integer, on_time integer, median_delay_minutes integer)
language sql
stable
as $$
  select l.teacher_id,
         sum(l.weight)::integer,
         (sum(l.weight) filter (where r.submitted_at <= l.ends_at + p_grace))::integer,
         (percentile_cont(0.5) within group (
            order by greatest(0, extract(epoch from (r.submitted_at - l.ends_at)) / 60)))::integer
    from chat.lesson l
    join chat.lesson_report r on r.lesson_id = l.id and r.deleted_at is null
   where l.organization_id = p_org
     and l.outcome = 'held'
     and l.starts_at >= p_from and l.starts_at < p_to
   group by l.teacher_id;
$$;

-- ---------------------------------------------------------------------------
-- "All the remaining lessons": the lessons the weekly job has not created yet.
--   chat.lesson_length_rule keeps the new length for the lessons still to come in the package (lessons_left of them, after
--   from_starts_at). chat.materialize_lessons gives each lesson it creates under a live rule the longer length AND the same
--   recorded length change an existing lesson gets (same batch), so one undo puts every one of them back and ends the rule.
-- ---------------------------------------------------------------------------
create table chat.lesson_length_rule (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  batch_id        uuid not null,
  learner_id      uuid not null references chat.learner (id),
  minutes         integer not null check (minutes between 15 and 240),
  lessons_left    integer not null check (lessons_left >= 0),
  from_starts_at  timestamptz not null,
  changed_by      uuid not null references chat.staff (id),
  created_at      timestamptz not null default now(),
  ended_at        timestamptz,
  ended_reason    text check (ended_reason in ('used', 'undone', 'replaced')),
  constraint lesson_length_rule_end_is_whole check ((ended_at is null) = (ended_reason is null))
);
comment on table chat.lesson_length_rule is
  'PD-78: the length the package''s still-to-come lessons get ("all remaining lessons"); used up, undone or replaced by a newer rule.';
create unique index lesson_length_rule_one_live on chat.lesson_length_rule (learner_id) where ended_at is null;
create unique index lesson_length_rule_batch_idx on chat.lesson_length_rule (batch_id);
alter table chat.lesson_length_rule enable row level security;
revoke all on chat.lesson_length_rule from public, anon, authenticated, chat_app;

create or replace function chat.materialize_lessons(p_from timestamptz, p_until timestamptz)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('chat.materialize_lessons'));
  with occurrences as (
    select s.*, d::date as day, ((d::date + make_interval(mins => s.start_minute)) at time zone s.timezone) as at
      from chat.learner_schedule_slot s
      cross join lateral generate_series(
        greatest(s.valid_from, (p_from at time zone s.timezone)::date),
        least(coalesce(s.valid_to - 1, 'infinity'::date), (p_until at time zone s.timezone)::date),
        interval '1 day') d
     where extract(isodow from d) = s.weekday
  ), eligible as (
    select o.* from occurrences o
      join chat.learner l on l.id = o.learner_id and l.teacher_id = o.teacher_id
      join chat.teacher t on t.id = o.teacher_id and t.is_active and t.left_at is null
     where o.at >= p_from and o.at < p_until
       and not chat.learner_suspended_on(o.learner_id, o.day)
       and not exists (select 1 from chat.teacher_day_off off where off.teacher_id = o.teacher_id and off.day = o.day)
       and not exists (
         select 1 from chat.lesson x
          where x.teacher_id = o.teacher_id
            and (x.outcome is null or x.outcome in ('held', 'student_no_show', 'teacher_no_show'))
            and tstzrange(x.starts_at, x.ends_at) && tstzrange(o.at, o.at + make_interval(mins => o.duration_minutes)))
  ), fresh as (
    -- Under a live rule (set by someone still on the staff) the next lessons_left lessons of the learner, after the rule's start.
    select e.*, r.id as rule_id, r.minutes as rule_minutes,
           case when r.id is not null and e.at > r.from_starts_at
                then row_number() over (partition by e.learner_id, (e.at > r.from_starts_at) order by e.at) end as rn,
           r.lessons_left
      from eligible e
      left join chat.lesson_length_rule r
        on r.learner_id = e.learner_id and r.ended_at is null
       and exists (select 1 from chat.staff st where st.id = r.changed_by and st.is_active and st.left_at is null)
  ), sized as (
    -- The longer length only when it does not run into another lesson of the teacher; otherwise the slot's own length.
    select f.*, (f.rn is not null and f.rn <= f.lessons_left and f.rule_minutes <> f.duration_minutes
                 and not exists (
                   select 1 from chat.lesson x
                    where x.teacher_id = f.teacher_id
                      and (x.outcome is null or x.outcome in ('held', 'student_no_show', 'teacher_no_show'))
                      and tstzrange(x.starts_at, x.ends_at) && tstzrange(f.at, f.at + make_interval(mins => f.rule_minutes)))) as longer
      from fresh f
  )
  insert into chat.lesson (organization_id, learner_id, teacher_id, kind, starts_at, ends_at,
                           created_by_kind, created_by, schedule_slot_id, original_minutes)
  select s.organization_id, s.learner_id, s.teacher_id, 'regular', s.at,
         s.at + make_interval(mins => case when s.longer then s.rule_minutes else s.duration_minutes end),
         'system', null, s.id, case when s.longer then s.duration_minutes end
    from sized s
  on conflict (schedule_slot_id, starts_at) where outcome is null or outcome not in ('suspended', 'rescheduled')
  do nothing;
  get diagnostics v_count = row_count;

  -- The lessons just created longer carry no recorded change yet (an extended lesson always has one): record them in the rule's
  -- batch, so an undo of that batch puts them back, and count them off the rule.
  with recorded as (
    insert into chat.lesson_length_change (organization_id, batch_id, lesson_id, kind, scope, old_ends_at, new_ends_at,
                                           old_weight, new_weight, old_original_minutes, reason, changed_by)
    select l.organization_id, r.batch_id, l.id, 'extend', 'rest', l.starts_at + make_interval(mins => l.original_minutes), l.ends_at,
           1, 1, null, 'the package''s longer lessons continue', r.changed_by
      from chat.lesson l
      join chat.lesson_length_rule r on r.learner_id = l.learner_id and r.ended_at is null
     where l.kind = 'regular' and l.schedule_slot_id is not null and l.outcome is null and l.original_minutes is not null
       and l.starts_at > r.from_starts_at
       and not exists (select 1 from chat.lesson_length_change c where c.lesson_id = l.id and c.undone_at is null)
    returning batch_id
  )
  update chat.lesson_length_rule r
     set lessons_left = greatest(r.lessons_left - c.n, 0),
         ended_at = case when r.lessons_left - c.n <= 0 then now() end,
         ended_reason = case when r.lessons_left - c.n <= 0 then 'used' end
    from (select batch_id, count(*)::integer as n from recorded group by batch_id) c
   where r.batch_id = c.batch_id and r.ended_at is null;
  return v_count;
end;
$$;
revoke all on function chat.materialize_lessons(timestamptz, timestamptz) from public;

-- The account purge classifies every uuid column with no foreign key: the batch ids follow nobody.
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
    -- PD-78: a batch groups the rows of one length change; it names no account or person.
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id')
  ) v (child, col)
$$;

insert into chat.message_card_kind (kind) values ('lesson_length_changed') on conflict do nothing;
