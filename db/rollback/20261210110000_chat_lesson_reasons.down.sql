-- Rollback of 20261210110000_chat_lesson_reasons.sql.
--
-- Puts the two hard-coded CHECKs and the earlier guards back, and KEEPS the reasons table (renamed, never dropped).
--
-- Rows already written with a code the old CHECK does not know (a student's `family` or `internet`) are kept as they are: the
-- CHECKs come back NOT VALID, which enforces them for every new write and update but does not rewrite or reject history.
-- A reason recorded on an absence (student_no_show / teacher_no_show) also stays; the old guard simply no longer allows a NEW
-- one. Roll the API back first (it reads the table).
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261210110000_chat_lesson_reasons.down.sql
drop trigger lesson_ruling_reason_code_exists on chat.lesson_ruling;
drop function chat.guard_lesson_ruling_reason_code();

-- As 20261030040000.
create or replace function chat.guard_lesson_excuse_category()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.excuse_category is not null and new.outcome is null then
      raise exception 'an excuse''s category is written with its outcome' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.excuse_category is distinct from old.excuse_category
     and new.outcome is not distinct from old.outcome then
    raise exception 'an excuse''s category is written with its outcome' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

alter table chat.lesson add constraint lesson_excuse_category_check
  check (excuse_category in ('travel', 'illness', 'exams', 'emergency', 'other')) not valid;
alter table chat.lesson_ruling add constraint lesson_ruling_excuse_category_check
  check (excuse_category in ('travel', 'illness', 'exams', 'emergency', 'other')) not valid;

-- As 20261210100000 (no reason check).
create or replace function chat.guard_lesson_count_decision()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
declare
  v_lesson chat.lesson%rowtype;
begin
  if tg_op <> 'INSERT' then
    raise exception 'a counting decision is never edited or deleted' using errcode = 'check_violation';
  end if;
  select * into v_lesson from chat.lesson where id = new.lesson_id;
  if v_lesson.id is null or v_lesson.organization_id is distinct from new.organization_id then
    raise exception 'a decision belongs to its lesson''s organization' using errcode = 'insufficient_privilege';
  end if;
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
  if chat.lesson_counts(v_lesson) is not distinct from (new.decision = 'counted') then
    raise exception 'the lesson already %', case when new.decision = 'counted' then 'counts' else 'does not count' end
      using errcode = 'check_violation';
  end if;
  new.lesson_outcome := v_lesson.outcome;
  new.decided_at := now();
  return new;
end;
$$;

-- Kept, not deleted. The table's own triggers and index names move with it.
drop trigger lesson_reason_is_kept on chat.lesson_reason;
drop function chat.guard_lesson_reason();
alter table chat.lesson_reason rename to lesson_reason_rolled_back;
alter index chat.lesson_reason_pkey rename to lesson_reason_rolled_back_pkey;
alter index chat.lesson_reason_one_per_side rename to lesson_reason_rolled_back_one_per_side;

delete from chat.schema_migrations where version = '20261210110000_chat_lesson_reasons';
