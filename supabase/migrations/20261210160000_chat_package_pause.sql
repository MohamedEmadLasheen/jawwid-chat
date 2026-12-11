-- PD-63 stage 5: pausing a child's package for a date range (a student's exams, a teacher's emergency).
--
-- Most of the machinery already exists (PD-11 T3, chat.learner_suspension): lessons inside the range become 'suspended' (absence basis
-- 'paused': not counted, no make-up, no report due), the materializer skips the dates, the family's group gets a card, Core is told
-- (learner.enrollment_changed), and a return notice and the resume run by themselves. This stage adds what was missing around it:
--
--   1. chat.learner_package_closed: a child with an active temporary pause is NOT closed (stage 4's closing waits for the pause to
--      end). Nothing else about that function changes.
--   2. a trigger on chat.learner_suspension that refreshes the child's access when a pause starts, is extended or ends, so the group
--      opens / closes in the same transaction as the pause, and the stage-4 events (reopened / closed) are recorded then.
--   3. the reason 'teacher_emergency' is allowed on a suspension (the CHECK is widened; existing rows are untouched).
--
-- WHAT THIS DOES NOT TOUCH: lessons, messages, subscriptions, the ledger, the counting rule (chat.lesson_counts), the PD-30 lock,
-- stage 4's tables and the other functions. Rollback: db/rollback/20261210160000_chat_package_pause.down.sql.

set local lock_timeout = '5s';

alter table chat.learner_suspension drop constraint learner_suspension_reason_code_check;
alter table chat.learner_suspension add constraint learner_suspension_reason_code_check
  check (reason_code in ('travel', 'exams', 'health', 'holiday', 'financial', 'schedule',
                         'quality', 'finished', 'moved_elsewhere', 'teacher_emergency', 'other'));

create or replace function chat.learner_package_closed(p_learner uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = chat, pg_temp
as $$
declare
  v_balance integer;
  v_exc     boolean;
begin
  -- As chat.learner_lesson_lock: a request role learns only about a child it may see (its own family's, or -- staff --
  -- its organization's); the server-side path asks about any child.
  if not exists (
    select 1 from chat.learner l
     where l.id = p_learner
       and (chat.caller_is_server_side()
            or l.family_id in (select chat.current_contact_family_ids())
            or (chat.current_staff_id() is not null and l.organization_id = chat.current_organization_id()))) then
    return false;
  end if;
  if not exists (select 1 from chat.learner_subscription s where s.learner_id = p_learner and s.voided_at is null) then
    return false;
  end if;
  -- PD-63 stage 5: while the child's study is paused for a date range the group does not close, whatever the balance. The
  -- pause ending (or being ended) refreshes the child's access, so the closing, if it still holds, is recorded the same moment.
  if exists (
    select 1 from chat.learner_suspension z
     where z.learner_id = p_learner and z.status = 'active' and z.kind = 'temporary'
       and chat.pd030_today() >= z.starts_on and chat.pd030_today() < z.return_on) then
    return false;
  end if;
  select a.balance into v_balance from chat.compute_learner_access(p_learner) a;
  if v_balance is null or v_balance > 0 then
    return false;
  end if;
  select coalesce(bool_or(e.kind in ('balance', 'both')), false) into v_exc
    from chat.subscription_exception e
   where e.learner_id = p_learner and e.revoked_at is null and e.valid_until >= chat.pd030_today();
  return not v_exc;
end;
$$;

create or replace function chat.learner_suspension_refreshes_access()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  perform chat.refresh_learner_access(new.learner_id);
  return null;
end;
$$;
revoke all on function chat.learner_suspension_refreshes_access() from public;

create trigger learner_suspension_refreshes_access
  after insert or update of status, return_on on chat.learner_suspension
  for each row execute function chat.learner_suspension_refreshes_access();
