-- PD-83 (owner 2026-12-19): a backup (substitute) supervisor has exactly the rights of the main supervisor she
-- stands in for, everywhere, with no exceptions. She does the same job on the night shift.
--
-- ONE SHARED RULE. chat.backup_is_active(primary, backup, at) is the single question every access function asks
-- ("is this backup standing in for that supervisor?": staff_acts_for -> staff_principals / staff_reaches_family /
-- staff_conversation_access, the group, lesson, certificate and task rules, the Parents and Instalments scopes).
-- It used to answer yes only inside an activation window (a cover or a handover), so outside it the backup saw
-- none of the main supervisor's families and was refused the main supervisor's pages' data. It now answers yes
-- whenever the link is STANDING: not retired, both people still in the same department, the backup an active
-- staff member -- the two re-checks it always made. Nothing a new feature asks has to be taught about backups.
--
-- What stays as it was: the cover (chat.supervisor_cover) and the handover are still the EVENT -- the lines posted
-- in the chats, the audit, and the alert routing (chat.cover_of / live_covers: whose phone rings while the main
-- supervisor is away). Alerts are routed, not permitted: the backup may OPEN everything the main supervisor can,
-- the push goes to her during a live cover or handover. activated_at / active_until / deactivated_at are kept
-- (history, the cover window) and no longer gate access.
create or replace function chat.backup_is_active(p_primary uuid, p_backup uuid, p_at timestamptz)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from chat.supervisor_backup b
      join chat.department_member pm on pm.staff_id = b.primary_id and pm.position = 'supervisor'
      join chat.department_member bm on bm.staff_id = b.backup_id and bm.department_id = pm.department_id
      join chat.staff bs on bs.id = b.backup_id and bs.is_active and bs.left_at is null
     where b.primary_id = p_primary and b.backup_id = p_backup
       and b.ended_at is null
       and b.created_at <= p_at);
$$;

-- The family a supervisor "owns" for the purposes of adding children and renewals (PD-42): the acts-for basis
-- 'backup' was missing, so a backup supervisor was refused "add a child", "renew" and every other family write
-- that asks chat.staff_owns_family / staff_may_handle_family, while the main supervisor passed.
create or replace function chat.staff_owns_family(p_staff uuid, p_family uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select exists (
    select 1
      from chat.staff s
      join chat.family f on f.id = p_family and f.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null
       and (s.role = 'super_admin'
            or chat.is_operations_manager(s.id, f.organization_id)
            or chat.sales_department_role(s.id) = 'manager'
            or exists (select 1
                         from chat.learner_supervision ls
                         join chat.learner l on l.id = ls.learner_id
                        where l.family_id = f.id
                          and chat.staff_acts_for(s.id, ls.supervisor_id, now()) in ('self', 'backup', 'manager'))
            or exists (select 1 from chat.family_sales_owner o where o.family_id = f.id and o.staff_id = s.id)));
$$;

-- A backup supervisor places a child she is entering on the main supervisor she stands in for (PD-83 note in the function).
-- Based on the definition of 20261202200000_chat_manager_runs_department.sql.
create or replace function chat.guard_learner_supervision_assigner()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and new.supervisor_id is not distinct from old.supervisor_id
     and new.assigned_by is not distinct from old.assigned_by then
    return new;
  end if;
  if coalesce(current_setting('chat.syncing_supervision', true), '') = 'on' then
    if length(btrim(coalesce(current_setting('chat.syncing_supervision_source', true), ''))) = 0 then
      raise exception 'an import of supervision names its source (chat.syncing_supervision_source)'
        using errcode = 'check_violation';
    end if;
    insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
    values (new.assigned_by, 'learner.supervision_imported', 'learner', new.learner_id,
            case when tg_op = 'UPDATE' then jsonb_build_object('supervisorId', old.supervisor_id) end,
            jsonb_build_object('supervisorId', new.supervisor_id,
                               'source', btrim(current_setting('chat.syncing_supervision_source', true))),
            'academy import: ' || btrim(current_setting('chat.syncing_supervision_source', true)));
    return new;
  end if;
  if new.assigned_by is null then
    raise exception 'a supervision names who assigned it' using errcode = 'check_violation';
  end if;
  perform chat.trusted_staff_actor(new.assigned_by);
  if chat.is_operations_manager(new.assigned_by, new.organization_id) then
    return new;
  end if;
  if tg_op = 'INSERT'
     and new.assigned_by = new.supervisor_id
     and chat.pd042_created_in_this_transaction('chat.pd042_entered_learners', new.learner_id) then
    return new;
  end if;
  -- PD-83: a backup supervisor enters a child FOR the main supervisor she stands in for, exactly as that supervisor
  -- would enter her own: the child is created in this transaction and is placed on the supervisor the backup acts for.
  if tg_op = 'INSERT'
     and chat.staff_acts_for(new.assigned_by, new.supervisor_id, now()) = 'backup'
     and chat.pd042_created_in_this_transaction('chat.pd042_entered_learners', new.learner_id) then
    return new;
  end if;
  -- Manager phase (owner 2026-12-02): a supervisor hands their OWN children to a colleague of their department
  -- (night shift, leave) and takes them back from the colleague they handed them to.
  -- An upsert reaches this trigger as an INSERT first, so the current supervisor is read from the table, not from OLD.
  if chat.may_hand_over_own_book(
       new.assigned_by,
       (select ls.supervisor_id from chat.learner_supervision ls where ls.learner_id = new.learner_id),
       new.supervisor_id, new.organization_id, new.learner_id) then
    return new;
  end if;
  raise exception 'an Operations supervisor places on themself, or a backup on the supervisor she stands in for, only a child they are entering; anyone else is placed by the Operations manager'
    using errcode = 'insufficient_privilege';
end;
$$;

-- PD-83: the family a backup supervisor enters for the main supervisor she stands in for belongs to that supervisor
-- (family.owner_id is the current supervisor assignment). Callable only for a family entered in THIS transaction
-- (chat.pd042_entered_families), by a backup who acts for the new owner -- the same switch chat.transfer_ownership
-- uses, without needing a manager, as when a main supervisor enters her own family.
create or replace function chat.set_intake_family_owner(p_family uuid, p_to uuid, p_actor uuid)
returns void
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_actor uuid := chat.trusted_staff_actor(p_actor);
begin
  if not chat.pd042_created_in_this_transaction('chat.pd042_entered_families', p_family)
     or chat.staff_acts_for(v_actor, p_to, now()) is distinct from 'backup' then
    raise exception 'a backup supervisor moves only a family she is entering to the supervisor she stands in for'
      using errcode = 'insufficient_privilege';
  end if;
  perform set_config('chat.transferring_ownership', 'on', true);
  update chat.family set owner_id = p_to where id = p_family;
  perform set_config('chat.transferring_ownership', 'off', true);
  perform chat.write_audit(v_actor, 'ownership_transferred', 'family', p_family,
                           'entered by a backup supervisor for the supervisor she stands in for (PD-83)',
                           jsonb_build_object('owner_id', v_actor), jsonb_build_object('owner_id', p_to));
end;
$$;
revoke all on function chat.set_intake_family_owner(uuid, uuid, uuid) from public;
