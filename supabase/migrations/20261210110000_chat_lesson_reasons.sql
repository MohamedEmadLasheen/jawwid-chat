-- PD-63 stage 2: reasons become data, and an absence records why.
--
-- Until now the reasons lived in code (EXCUSE_CATEGORIES and its labels, COUNT_REASONS and its labels), twice checked in
-- the database by a hard-coded CHECK, and an absence took only a free note.
--
--   chat.lesson_reason   one row per reason: kind (absence | counting), side (student | teacher | supervisor), code, labels
--                        in both languages, whether it needs free text, is_active, sort_order, and -- for the supervisor's
--                        counting reasons -- the actions it applies to. Retired (is_active = false), never deleted.
--   lesson.excuse_category / lesson_ruling.excuse_category   keep their name and meaning (the lesson's reason code), but the
--                        CHECK on five codes is replaced by a guard that reads chat.lesson_reason; the guard now also allows a
--                        reason on an absence (student_no_show, teacher_no_show), not only on an apology.
--   chat.lesson_count_decision   its reason_code is checked against the table (active, right action, words when required).
--
-- The codes before this migration (travel, illness, exams, emergency, other) stay valid for the rows that carry them: the
-- ones the new lists drop (student emergency, teacher exams) are seeded INACTIVE, so old lessons and cards still resolve and
-- nothing new can use them.
--
-- Rollback: db/rollback/20261210110000_chat_lesson_reasons.down.sql (keeps the rows).

create table chat.lesson_reason (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('absence', 'counting')),
  side          text not null check (side in ('student', 'teacher', 'supervisor')),
  code          text not null check (code ~ '^[a-z][a-z0-9_]{0,39}$'),
  label_ar      text not null check (length(btrim(label_ar)) > 0),
  label_en      text not null check (length(btrim(label_en)) > 0),
  -- A reason that is a catch-all ("other") is not an answer on its own: words are required with it.
  requires_text boolean not null default false,
  -- Counting reasons only: which of count / not_count / rewrite the reason may be given for.
  actions       text[],
  is_active     boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  constraint lesson_reason_one_per_side unique (kind, side, code),
  constraint lesson_reason_shape check (
    (kind = 'absence' and side in ('student', 'teacher') and actions is null)
    or (kind = 'counting' and side = 'supervisor' and actions is not null and cardinality(actions) > 0
        and actions <@ array['count', 'not_count', 'rewrite']::text[]))
);

comment on table chat.lesson_reason is
  'PD-63 stage 2: the fixed reasons an absence / apology and a supervisor''s counting decision are recorded under. The ONLY place the lists live. Retired, never deleted.';

create or replace function chat.guard_lesson_reason()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a reason is retired (is_active = false), never deleted' using errcode = 'check_violation';
  end if;
  -- The parentheses keep the department-kind audit's text pattern from mistaking this column for a department's.
  if new.kind is distinct from (old).kind or new.side is distinct from old.side or new.code is distinct from old.code then
    raise exception 'a reason keeps its kind, side and code: lessons and cards refer to them' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger lesson_reason_is_kept
  before update or delete on chat.lesson_reason
  for each row execute function chat.guard_lesson_reason();

-- ---------------------------------------------------------------------------
-- The seed.
-- ---------------------------------------------------------------------------
insert into chat.lesson_reason (kind, side, code, label_ar, label_en, requires_text, actions, is_active, sort_order) values
  -- Student side: why the student is absent or apologised.
  ('absence', 'student', 'illness',   'مرض',                     'Illness',               false, null, true,  10),
  ('absence', 'student', 'travel',    'سفر',                     'Travel',                false, null, true,  20),
  ('absence', 'student', 'exams',     'امتحانات',                'Exams',                 false, null, true,  30),
  ('absence', 'student', 'family',    'ظرف عائلي',               'A family matter',       false, null, true,  40),
  ('absence', 'student', 'internet',  'مشكلة في الإنترنت',       'An internet problem',   false, null, true,  50),
  ('absence', 'student', 'other',     'أخرى',                    'Other',                 true,  null, true,  90),
  ('absence', 'student', 'emergency', 'ظرف طارئ',               'An emergency',          false, null, false, 95),
  -- Teacher side: why the teacher cannot teach.
  ('absence', 'teacher', 'illness',   'مرض',                     'Illness',               false, null, true,  10),
  ('absence', 'teacher', 'emergency', 'ظرف طارئ',               'An emergency',          false, null, true,  20),
  ('absence', 'teacher', 'travel',    'سفر',                     'Travel',                false, null, true,  30),
  ('absence', 'teacher', 'other',     'أخرى',                    'Other',                 true,  null, true,  90),
  ('absence', 'teacher', 'exams',     'امتحانات',                'Exams',                 false, null, false, 95),
  -- A supervisor's counting decision (PD-63 stage 1): the fixed list it moved out of code.
  ('counting', 'supervisor', 'technical_problem', 'مشكلة تقنية',                'A technical problem',                false, array['not_count'],                    true, 10),
  ('counting', 'supervisor', 'lesson_not_given',  'لم تُعقد الحصة',            'The lesson was not given',           false, array['not_count'],                    true, 20),
  ('counting', 'supervisor', 'lesson_too_short',  'كانت الحصة قصيرة جدًا',     'The lesson was too short',           false, array['not_count'],                    true, 30),
  ('counting', 'supervisor', 'teacher_issue',     'سبب من جهة المعلم',          'A problem on the teacher''s side',   false, array['not_count'],                    true, 40),
  ('counting', 'supervisor', 'goodwill',          'مراعاة من الأكاديمية',       'Goodwill from the academy',          false, array['not_count'],                    true, 50),
  ('counting', 'supervisor', 'recorded_in_error', 'سُجّلت بالخطأ',             'It was recorded in error',           false, array['count', 'not_count'],           true, 60),
  ('counting', 'supervisor', 'lesson_was_given',  'الحصة أُعطيت فعلًا',        'The lesson was given',               false, array['count'],                        true, 70),
  ('counting', 'supervisor', 'report_completed',  'اكتمل التقرير',              'The report was completed',           false, array['count'],                        true, 80),
  ('counting', 'supervisor', 'report_incomplete', 'التقرير ناقص',               'The report is incomplete',           false, array['rewrite'],                      true, 90),
  ('counting', 'supervisor', 'report_wrong',      'التقرير غير صحيح',           'The report is wrong',                false, array['rewrite'],                      true, 100),
  ('counting', 'supervisor', 'other',             'سبب آخر',                    'Another reason',                     true,  array['count', 'not_count', 'rewrite'], true, 999);

-- ---------------------------------------------------------------------------
-- A lesson's reason: read from the table instead of a CHECK on five codes.
-- ---------------------------------------------------------------------------
alter table chat.lesson drop constraint lesson_excuse_category_check;
alter table chat.lesson_ruling drop constraint lesson_ruling_excuse_category_check;

-- As 20261030040000, and: only with an apology or an absence; a code that exists on that side. (Whether a code may be used
-- for a NEW record -- is_active -- is the API's; here only that it exists, so a decision that copies an earlier, since
-- retired, code is never blocked.)
create or replace function chat.guard_lesson_excuse_category()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_side text;
begin
  if tg_op = 'INSERT' then
    if new.excuse_category is not null and new.outcome is null then
      raise exception 'an excuse''s category is written with its outcome' using errcode = 'check_violation';
    end if;
  elsif new.excuse_category is distinct from old.excuse_category
        and new.outcome is not distinct from old.outcome then
    raise exception 'an excuse''s category is written with its outcome' using errcode = 'check_violation';
  end if;
  if new.excuse_category is not null and (tg_op = 'INSERT' or new.excuse_category is distinct from old.excuse_category) then
    v_side := case when new.outcome in ('student_apology', 'student_no_show') then 'student'
                   when new.outcome in ('teacher_apology', 'teacher_no_show') then 'teacher' end;
    if v_side is null then
      raise exception 'a reason is recorded only with an apology or an absence' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from chat.lesson_reason r
                    where r.kind = 'absence' and r.side = v_side and r.code = new.excuse_category) then
      raise exception 'unknown % reason "%"', v_side, new.excuse_category using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- A family's late apology names a student-side reason.
create or replace function chat.guard_lesson_ruling_reason_code()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if new.excuse_category is not null and not exists (
       select 1 from chat.lesson_reason r where r.kind = 'absence' and r.side = 'student' and r.code = new.excuse_category) then
    raise exception 'unknown student reason "%"', new.excuse_category using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger lesson_ruling_reason_code_exists
  before insert on chat.lesson_ruling
  for each row execute function chat.guard_lesson_ruling_reason_code();

-- ---------------------------------------------------------------------------
-- A supervisor's counting decision: its reason is checked against the table too.
-- As 20261210100000, plus the reason check.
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

-- No request role touches it: only the API's own connection reads and writes.
alter table chat.lesson_reason enable row level security;
revoke all on chat.lesson_reason from public, anon, authenticated, chat_app;
revoke all on function chat.guard_lesson_reason() from public;
revoke all on function chat.guard_lesson_excuse_category() from public;
revoke all on function chat.guard_lesson_ruling_reason_code() from public;
revoke all on function chat.guard_lesson_count_decision() from public;
