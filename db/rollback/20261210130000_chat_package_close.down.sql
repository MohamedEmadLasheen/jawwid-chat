-- Rollback of 20261210130000_chat_package_close: the access refresh as it was (PD-30), then the new objects.
-- Message cards already posted under the three new kinds keep their kind rows (a message references them), so the kinds
-- stay; nothing about lessons, subscriptions or messages changes.
set local lock_timeout = '5s';

create or replace function chat.refresh_learner_access(p_learner uuid)
returns text
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_learner chat.learner%rowtype;
  cur       chat.learner_access%rowtype;
  c         record;
  v_changed boolean;
begin
  select * into v_learner from chat.learner where id = p_learner;
  if v_learner.id is null then
    return null;
  end if;
  insert into chat.learner_access (learner_id, organization_id, family_id)
  values (p_learner, v_learner.organization_id, v_learner.family_id)
  on conflict (learner_id) do nothing;
  select * into cur from chat.learner_access where learner_id = p_learner for update;
  select * into c from chat.compute_learner_access(p_learner);

  v_changed := cur.state is distinct from c.state
            or cur.reasons is distinct from c.reasons
            or (c.state = 'grace' and cur.grace_left is distinct from c.grace_left);

  -- Written only when something differs, so the minute's sweep over every
  -- child is reads, not a write per row.
  if v_changed
     or (cur.organization_id, cur.family_id, cur.excepted, cur.balance, cur.grace_left,
         cur.overdue_instalment_id, cur.overdue_due_on)
        is distinct from
        (v_learner.organization_id, v_learner.family_id, c.excepted, c.balance, c.grace_left,
         c.overdue_instalment_id, c.overdue_due_on) then
    update chat.learner_access
       set organization_id = v_learner.organization_id,
           family_id = v_learner.family_id,
           state = c.state,
           reasons = c.reasons,
           excepted = c.excepted,
           balance = c.balance,
           grace_left = c.grace_left,
           overdue_instalment_id = c.overdue_instalment_id,
           overdue_due_on = c.overdue_due_on,
           changed_at = case when v_changed then now() else cur.changed_at end,
           computed_at = now()
     where learner_id = p_learner;
  end if;

  if v_changed then
    insert into chat.learner_access_event
      (organization_id, learner_id, family_id, from_state, to_state, reasons, grace_left,
       overdue_instalment_id, overdue_due_on)
    values
      (v_learner.organization_id, p_learner, v_learner.family_id, cur.state, c.state, c.reasons,
       c.grace_left, c.overdue_instalment_id, c.overdue_due_on);
  end if;
  return c.state;
end;
$$;

drop function if exists chat.refresh_package_events(uuid);
drop function if exists chat.conversation_package_closed(uuid);
drop function if exists chat.learner_package_closed(uuid);
drop table if exists chat.package_event;
delete from chat.notification_template where key = 'package_last_lesson';
