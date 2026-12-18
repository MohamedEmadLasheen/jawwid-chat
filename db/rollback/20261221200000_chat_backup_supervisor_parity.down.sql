-- Rollback of 20261221200000_chat_backup_supervisor_parity. Run it only after the API of this change is rolled back.
-- chat.backup_is_active(): restore the definition of 20261015120000_chat_pd008_org_structure.sql (activation window gates access).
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
       and b.activated_at is not null and b.activated_at <= p_at
       and b.deactivated_at is null
       and (b.active_until is null or b.active_until > p_at));
$$;

-- chat.staff_owns_family(): restore the definition of 20261028110000_chat_pd042_direct_enrolment.sql.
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
                          and chat.staff_acts_for(s.id, ls.supervisor_id, now()) in ('self', 'manager'))
            or exists (select 1 from chat.family_sales_owner o where o.family_id = f.id and o.staff_id = s.id)));
$$;

-- chat.guard_learner_supervision_assigner(): restore the definition of 20261202200000_chat_manager_runs_department.sql.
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
  -- Manager phase (owner 2026-12-02): a supervisor hands their OWN children to a colleague of their department
  -- (night shift, leave) and takes them back from the colleague they handed them to.
  -- An upsert reaches this trigger as an INSERT first, so the current supervisor is read from the table, not from OLD.
  if chat.may_hand_over_own_book(
       new.assigned_by,
       (select ls.supervisor_id from chat.learner_supervision ls where ls.learner_id = new.learner_id),
       new.supervisor_id, new.organization_id, new.learner_id) then
    return new;
  end if;
  raise exception 'an Operations supervisor places on themself only a child they are entering; anyone else is placed by the Operations manager'
    using errcode = 'insufficient_privilege';
end;
$$;

drop function if exists chat.set_intake_family_owner(uuid, uuid, uuid);
