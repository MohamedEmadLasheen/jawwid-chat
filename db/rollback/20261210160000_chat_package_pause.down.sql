-- Rollback of 20261210160000_chat_package_pause: stage 4's closing rule as it was, no trigger, the narrower reason list.
-- (A suspension already recorded with 'teacher_emergency' keeps it: the narrower CHECK is added NOT VALID.)
set local lock_timeout = '5s';

drop trigger if exists learner_suspension_refreshes_access on chat.learner_suspension;
drop function if exists chat.learner_suspension_refreshes_access();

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

alter table chat.learner_suspension drop constraint learner_suspension_reason_code_check;
alter table chat.learner_suspension add constraint learner_suspension_reason_code_check
  check (reason_code in ('travel', 'exams', 'health', 'holiday', 'financial', 'schedule',
                         'quality', 'finished', 'moved_elsewhere', 'other')) not valid;
