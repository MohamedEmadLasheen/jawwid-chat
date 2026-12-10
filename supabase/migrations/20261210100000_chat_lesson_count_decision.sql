-- PD-63 stage 1: ONE definition of "this lesson counts".
--
-- Until now the rule lived in three places that agreed by habit: the package balance
-- (chat.learner_lessons_used), the teacher's pay (PAID_OUTCOMES in the API) and the statistics.
-- A supervisor could not say "this lesson does not count" without rewriting its outcome.
--
--   chat.lesson_count_decision   append-only: counted / not_counted, the reason (a fixed code plus free text), who, when.
--   chat.lesson_counts_default   the ONLY place the outcome list lives: held and student_no_show, regular or make-up.
--   chat.lesson_counts(lesson)   the latest decision made for the lesson's CURRENT outcome, else the default.
--   chat.learner_lessons_used    now reads chat.lesson_counts (balance follows by itself).
--   chat.teacher_lesson_stats    gains `counted`, read from chat.lesson_counts.
--
-- Nothing is deleted or rewritten: a decision is a new row, the lesson row is untouched, so the outcome (what
-- happened) and counting (what it costs / pays) stay separate. A decision applies only while the lesson still has the
-- outcome it was made for: correcting the outcome afterwards returns the lesson to the default for its new outcome.
--
-- Rollback: db/rollback/20261210100000_chat_lesson_count_decision.down.sql (keeps the rows it holds).

create table chat.lesson_count_decision (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  -- No cascade: a lesson is never deleted, and neither is what was decided about it.
  lesson_id       uuid not null references chat.lesson (id),
  decision        text not null check (decision in ('counted', 'not_counted')),
  reason_code     text not null check (length(btrim(reason_code)) between 1 and 60),
  reason_note     text check (reason_note is null or length(btrim(reason_note)) between 1 and 1000),
  -- The outcome the lesson had when this was decided (the trigger sets it from the lesson itself).
  lesson_outcome  text not null,
  decided_by      uuid not null references chat.staff (id),
  decided_at      timestamptz not null default now()
);

comment on table chat.lesson_count_decision is
  'PD-63: a supervisor''s decision that a lesson counts or does not count, with why. Append-only. chat.lesson_counts reads the latest one made for the lesson''s current outcome.';

create index lesson_count_decision_lesson_idx on chat.lesson_count_decision (lesson_id, decided_at desc, id desc);

-- ---------------------------------------------------------------------------
-- The rule, once.
-- ---------------------------------------------------------------------------
create or replace function chat.lesson_counts_default(p_kind text, p_outcome text)
returns boolean
language sql
immutable
set search_path = chat, pg_temp
as $$
  -- A lesson with no outcome has no report and so costs nothing; a trial is never a package lesson.
  select coalesce(p_kind in ('regular', 'makeup') and p_outcome in ('held', 'student_no_show'), false);
$$;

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
    chat.lesson_counts_default(p_lesson.kind, p_lesson.outcome));
$$;

comment on function chat.lesson_counts(chat.lesson) is
  'PD-63: whether a lesson is consumed from the package and paid to the teacher. The only definition; the balance, the pay and the statistics all read it.';

-- ---------------------------------------------------------------------------
-- The balance reads it.
-- ---------------------------------------------------------------------------
create or replace function chat.learner_lessons_used(p_learner uuid, p_from date)
returns integer
language sql
stable
set search_path = chat, pg_temp
as $$
  select count(*)::integer from chat.lesson l
   where l.learner_id = p_learner
     and chat.lesson_counts(l)
     and (l.starts_at at time zone chat.pd030_zone())::date >= p_from;
$$;

-- ---------------------------------------------------------------------------
-- The statistics read it: the same rows as before, split by `counted`.
-- ---------------------------------------------------------------------------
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
         count(*)::integer as lessons,
         sum(extract(epoch from (l.ends_at - l.starts_at)) / 60)::integer as minutes
    from chat.lesson l
   where l.organization_id = p_org
     and l.starts_at >= p_from and l.starts_at < p_to
     and l.outcome is distinct from 'voided'
   group by 1, 2, 3, 4, 5;
$$;

revoke all on function chat.teacher_lesson_stats(uuid, timestamptz, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- Who may decide, and when; the balance follows in the same transaction.
-- ---------------------------------------------------------------------------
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
    -- The report is the lesson: with no outcome there is nothing to count.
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

create trigger lesson_count_decision_is_coherent
  before insert or update or delete on chat.lesson_count_decision
  for each row execute function chat.guard_lesson_count_decision();

create or replace function chat.lesson_count_decision_refreshes_access()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
declare
  v_learner uuid;
begin
  select l.learner_id into v_learner from chat.lesson l where l.id = new.lesson_id;
  if v_learner is not null then
    perform chat.refresh_learner_access(v_learner);
  end if;
  return null;
end;
$$;

create trigger lesson_count_decision_refreshes_access
  after insert on chat.lesson_count_decision
  for each row execute function chat.lesson_count_decision_refreshes_access();

insert into chat.message_card_kind (kind) values ('lesson_count_changed') on conflict do nothing;

-- No request role touches it: only the API's own connection writes and reads.
alter table chat.lesson_count_decision enable row level security;
revoke all on chat.lesson_count_decision from public, anon, authenticated, chat_app;
revoke all on function chat.lesson_counts_default(text, text) from public;
revoke all on function chat.lesson_counts(chat.lesson) from public;
revoke all on function chat.guard_lesson_count_decision() from public;
revoke all on function chat.lesson_count_decision_refreshes_access() from public;
