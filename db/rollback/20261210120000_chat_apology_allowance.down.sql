-- Rollback of 20261210120000_chat_apology_allowance.sql.
--
-- Puts the stage-1/2 rule back (the basis stops mattering: a student's apology never counts, a no-show always does), the
-- earlier make-up predicate and decision guard. The column and the config row are KEPT, unused: they hold what was recorded,
-- and a later apply picks the basis up again (it fills only rows that have none). Roll the API back first.
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261210120000_chat_apology_allowance.down.sql
drop trigger lesson_sets_absence_basis on chat.lesson;
drop function chat.lesson_sets_absence_basis();
alter table chat.lesson drop constraint lesson_absence_basis_matches_outcome;
drop function chat.apology_position(uuid);

-- As 20261210100000.
create or replace function chat.lesson_counts_default(p_kind text, p_outcome text)
returns boolean
language sql
immutable
set search_path = chat, pg_temp
as $$
  select coalesce(p_kind in ('regular', 'makeup') and p_outcome in ('held', 'student_no_show'), false);
$$;
revoke all on function chat.lesson_counts_default(text, text) from public;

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
drop function chat.lesson_counts_default(text, text, text);

-- As 20261102250000.
create or replace function chat.lesson_owes_makeup(p_lesson uuid, p_causes text[])
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select coalesce((
    select l.kind <> 'trial'
           and chat.lesson_is_makeup_cause(l.outcome, l.cancel_cause, p_causes)
           and not exists (
             select 1 from chat.lesson m
              where m.makeup_for = l.id and m.kind = 'makeup'
                and (m.outcome is null or m.outcome not in ('teacher_apology', 'teacher_no_show', 'admin_cancelled', 'rescheduled', 'voided')))
           and not exists (select 1 from chat.lesson_ruling r where r.lesson_id = l.id and r.kind = 'makeup_followup')
      from chat.lesson l
     where l.id = p_lesson), false);
$$;

-- As 20261210110000.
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
revoke all on function chat.guard_lesson_count_decision() from public;

-- Balances follow the old rule again.
select chat.refresh_learner_access(l.id) from chat.learner l;

delete from chat.schema_migrations where version = '20261210120000_chat_apology_allowance';
