-- PD-63 stage 3: the apology allowance.
--
-- Every absence now stores exactly one BASIS (why it is the kind of absence it is), and whether the lesson counts derives
-- from the basis -- there is no separate per-month counter:
--
--   unapologised             a no-show with no apology                    -> counts (consumed), no make-up
--   apology_within_allowance a student's apology inside the monthly allowance -> does not count, a make-up is owed
--   apology_over_allowance   a student's apology past the allowance           -> counts (consumed), no make-up
--   teacher_apology          a teacher's apology or no-show                   -> never counts, a make-up is owed
--   paused                   a lesson suspended (payment hold)                -> never counts
--
-- The allowance is chat.config `lessons.apology_allowance_per_month`, counted per child per calendar month in the academy's
-- zone (chat.academy_month, Africa/Cairo); a lesson belongs to the month of its SCHEDULED time. It lives only there.
--
-- The basis is written by a trigger in the same update as the outcome, so every path that writes an outcome (a report, an
-- excuse, a ruling, a correction) gets one. A decision in chat.lesson_count_decision (stage 1) always wins over the default.
--
-- A make-up is now owed for a student's apology only while the lesson does not count.
--
-- Not touched: any lesson's outcome, any package ledger row, any balance (the backfill gives every EXISTING apology the
-- within-allowance basis, so nothing already filed changes from "made up" to "consumed"); the decision log; the reasons table.
--
-- Rollback: db/rollback/20261210120000_chat_apology_allowance.down.sql.

insert into chat.config (key, value, scope, description) values
  ('lessons.apology_allowance_per_month', '2'::jsonb, 'lessons',
   'PD-63: how many of a child''s apologies per calendar month (academy zone) are made up. Later ones consume the lesson, with no make-up. Manager-editable.')
on conflict (key) do nothing;

alter table chat.lesson add column if not exists absence_basis text
  check (absence_basis in ('unapologised', 'apology_within_allowance', 'apology_over_allowance', 'teacher_apology', 'paused'));

comment on column chat.lesson.absence_basis is
  'PD-63 stage 3: why an absent lesson is the kind of absence it is. Written with the outcome by chat.lesson_sets_absence_basis; the counting rule derives from it.';

-- ---------------------------------------------------------------------------
-- The basis follows the outcome.
-- ---------------------------------------------------------------------------
create or replace function chat.lesson_sets_absence_basis()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
declare
  v_prior integer;
begin
  if tg_op = 'UPDATE' and new.outcome is not distinct from old.outcome then
    new.absence_basis := old.absence_basis;
    return new;
  end if;
  new.absence_basis := case new.outcome
    when 'student_no_show' then 'unapologised'
    when 'teacher_apology' then 'teacher_apology'
    when 'teacher_no_show' then 'teacher_apology'
    when 'suspended' then 'paused'
    else null end;
  if new.outcome = 'student_apology' then
    if new.kind = 'trial' or new.learner_id is null then
      new.absence_basis := 'apology_within_allowance';   -- a prospect's trial is no package lesson
    else
      -- ONE LOCK ORDER (20261026140000): the child's access row first; two apologies cannot both be "the second".
      insert into chat.learner_access (learner_id, organization_id, family_id)
      select l.id, l.organization_id, l.family_id from chat.learner l where l.id = new.learner_id
      on conflict (learner_id) do nothing;
      perform 1 from chat.learner_access where learner_id = new.learner_id for update;
      select count(*) into v_prior
        from chat.lesson o
       where o.learner_id = new.learner_id
         and o.id <> new.id
         and o.kind <> 'trial'
         and o.absence_basis in ('apology_within_allowance', 'apology_over_allowance')
         and chat.academy_month(o.starts_at) = chat.academy_month(new.starts_at);
      new.absence_basis := case when v_prior < chat.config_num('lessons.apology_allowance_per_month')
                                then 'apology_within_allowance' else 'apology_over_allowance' end;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function chat.lesson_sets_absence_basis() from public;

-- After chat.lesson_locks_access_first (triggers fire by name), so the child's access row is already held.
create trigger lesson_sets_absence_basis
  before insert or update of outcome on chat.lesson
  for each row execute function chat.lesson_sets_absence_basis();

-- Existing absences get their basis. Every EXISTING apology was made up when it was filed, so it keeps that: the allowance
-- applies to apologies filed from now on (it does count them toward the month they fall in).
update chat.lesson set absence_basis = case outcome
    when 'student_no_show' then 'unapologised'
    when 'student_apology' then 'apology_within_allowance'
    when 'teacher_apology' then 'teacher_apology'
    when 'teacher_no_show' then 'teacher_apology'
    when 'suspended' then 'paused' end
 where outcome in ('student_no_show', 'student_apology', 'teacher_apology', 'teacher_no_show', 'suspended')
   and absence_basis is null;

-- The update above queues chat.lesson's deferred constraint triggers (lesson_held_has_report and the like) for every row it
-- touches, and an ALTER TABLE on a table with queued trigger events fails with "cannot ALTER TABLE "lesson" because it has
-- pending trigger events". An empty database never sees this, so CI passed; production has lesson rows (the 2026-12-10
-- deploy rolled this migration back on it). Run the queued checks NOW instead of at commit: the same checks, the same rows,
-- the same transaction, so nothing is weakened and a violation still aborts the migration. Same fix as 20261021000100 and
-- 20261031160000. Chosen over splitting the ALTER into its own transaction (the runner applies one file per transaction, so
-- that would need a second file and would leave a window where the data is filled but the constraint is missing) and over
-- adding the constraint first (it would reject the rows the update has not filled yet).
set constraints all immediate;

alter table chat.lesson add constraint lesson_absence_basis_matches_outcome check (
  case outcome
    when 'student_no_show' then absence_basis = 'unapologised'
    when 'student_apology' then absence_basis in ('apology_within_allowance', 'apology_over_allowance')
    when 'teacher_apology' then absence_basis = 'teacher_apology'
    when 'teacher_no_show' then absence_basis = 'teacher_apology'
    when 'suspended' then absence_basis = 'paused'
    else absence_basis is null end);

-- ---------------------------------------------------------------------------
-- The ONE rule, now from the basis. (Replaces chat.lesson_counts_default(text, text) of 20261210100000.)
-- ---------------------------------------------------------------------------
create or replace function chat.lesson_counts_default(p_kind text, p_outcome text, p_basis text)
returns boolean
language sql
immutable
set search_path = chat, pg_temp
as $$
  -- A lesson with no outcome has no report and so costs nothing; a trial is never a package lesson.
  select coalesce(p_kind in ('regular', 'makeup')
                  and (p_outcome = 'held' or p_basis in ('unapologised', 'apology_over_allowance')), false);
$$;
revoke all on function chat.lesson_counts_default(text, text, text) from public;

create or replace function chat.lesson_counts(p_lesson chat.lesson)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce(
    (select d.decision = 'counted'
       from chat.lesson_count_decision d
      where d.lesson_id = p_lesson.id
        and p_lesson.kind in ('regular', 'makeup')
        and d.lesson_outcome is not distinct from p_lesson.outcome
      order by d.decided_at desc, d.id desc
      limit 1),
    chat.lesson_counts_default(p_lesson.kind, p_lesson.outcome, p_lesson.absence_basis));
$$;

drop function chat.lesson_counts_default(text, text);

-- A make-up is owed for a teacher's miss, and for a student's apology only while the lesson does not count.
create or replace function chat.lesson_owes_makeup(p_lesson uuid, p_causes text[])
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce((
    select l.kind <> 'trial'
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
-- A supervisor's decision: as 20261210110000, and a teacher's absence never counts, whatever is decided.
-- ---------------------------------------------------------------------------
create or replace function chat.guard_lesson_count_decision()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
declare
  v_lesson chat.lesson%rowtype;
  v_reason chat.lesson_reason%rowtype;
begin
  if tg_op <> 'INSERT' then
    raise exception 'a counting decision is never edited or deleted' using errcode = 'check_violation';
  end if;
  select * into v_lesson from chat.lesson where id = new.lesson_id;
  if v_lesson.id is null or v_lesson.organization_id is distinct from new.organization_id then
    raise exception 'a decision belongs to its lesson''s organization' using errcode = 'insufficient_privilege';
  end if;
  -- ONE LOCK ORDER (20261026140000): the child's access row first, then the lesson row.
  insert into chat.learner_access (learner_id, organization_id, family_id)
  select l.id, l.organization_id, l.family_id from chat.learner l where l.id = v_lesson.learner_id
  on conflict (learner_id) do nothing;
  perform 1 from chat.learner_access where learner_id = v_lesson.learner_id for update;
  select * into v_lesson from chat.lesson where id = new.lesson_id for update;

  if v_lesson.kind not in ('regular', 'makeup') then
    raise exception 'only a student''s regular or make-up lesson counts toward a package' using errcode = 'check_violation';
  end if;
  if not chat.can_correct_lessons(new.decided_by, new.organization_id) then
    raise exception 'whether a lesson counts is decided by the Teachers or Operations department or the super admin'
      using errcode = 'insufficient_privilege';
  end if;
  if v_lesson.outcome is null then
    raise exception 'a lesson with no report has no outcome to count' using errcode = 'check_violation';
  end if;
  if v_lesson.outcome in ('voided', 'rescheduled', 'suspended') then
    raise exception 'a % lesson is not counted either way', v_lesson.outcome using errcode = 'check_violation';
  end if;
  if v_lesson.absence_basis = 'teacher_apology' then
    raise exception 'a teacher''s absence never counts toward a package' using errcode = 'check_violation';
  end if;
  select * into v_reason from chat.lesson_reason r
   where r.kind = 'counting' and r.side = 'supervisor' and r.code = new.reason_code and r.is_active
     and (case when new.decision = 'counted' then 'count' else 'not_count' end) = any (r.actions);
  if v_reason.id is null then
    raise exception '"%" is not an active reason for this decision', new.reason_code using errcode = 'check_violation';
  end if;
  if v_reason.requires_text and new.reason_note is null then
    raise exception 'the reason "%" needs words', new.reason_code using errcode = 'check_violation';
  end if;
  if chat.lesson_counts(v_lesson) is not distinct from (new.decision = 'counted') then
    raise exception 'the lesson already %', case when new.decision = 'counted' then 'counts' else 'does not count' end
      using errcode = 'check_violation';
  end if;
  new.lesson_outcome := v_lesson.outcome;
  new.decided_at := now();
  return new;
end;
$$;
revoke all on function chat.guard_lesson_count_decision() from public;

-- Where this apology stands for the month: which one it is, out of how many (the supervisor's lesson panel).
create or replace function chat.apology_position(p_lesson uuid)
returns table (ordinal integer, allowance integer, month date)
language sql
stable
set search_path = chat, pg_temp
as $$
  select (select count(*)::integer from chat.lesson o
           where o.learner_id = l.learner_id and o.kind <> 'trial'
             and o.absence_basis in ('apology_within_allowance', 'apology_over_allowance')
             and chat.academy_month(o.starts_at) = chat.academy_month(l.starts_at)
             and (o.outcome_at, o.id) <= (l.outcome_at, l.id)),
         chat.config_num('lessons.apology_allowance_per_month')::integer,
         chat.academy_month(l.starts_at)
    from chat.lesson l
   where l.id = p_lesson and l.absence_basis in ('apology_within_allowance', 'apology_over_allowance');
$$;
revoke all on function chat.apology_position(uuid) from public;
