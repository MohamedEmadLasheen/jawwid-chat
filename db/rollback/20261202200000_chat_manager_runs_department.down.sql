-- Rollback of 20261202200000_chat_manager_runs_department.
-- Restores the functions as the migrations before it left them and drops the handover tables. The reporting lines the
-- migration wrote stay (they are harmless history: a manager's team view). Run only after redeploying the previous image.
-- Handovers in force must be taken back first: this drops their record, not the moves.

create or replace function chat.create_staff_account(
  p_name       text,
  p_email      text,
  p_tier       text,
  p_department uuid,
  p_reason     text,
  p_actor_id   uuid default null,
  p_position   text default 'supervisor'
) returns uuid
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_actor    chat.staff := chat.require_live_staff(chat.trusted_staff_actor(p_actor_id));
  v_reason   text := chat.require_reason(p_reason);
  v_name     text := btrim(coalesce(p_name, ''));
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_position text := coalesce(p_position, 'supervisor');
  v_account  uuid;
  v_staff    uuid;
begin
  if p_tier is null or p_tier not in ('specialist', 'admin', 'coverage', 'manager') then
    raise exception 'a staff account is a specialist, a supervisor or a manager; the super admin is never created here'
      using errcode = 'check_violation';
  end if;
  if v_position not in ('supervisor', 'backup_supervisor') then
    raise exception 'position: supervisor or backup_supervisor' using errcode = 'check_violation';
  end if;
  if v_actor.role = 'super_admin' then
    -- A manager's department is the one they run, set in the organization structure.
    if p_tier = 'manager' and p_department is not null then
      raise exception 'a manager''s department is set by naming them its manager, in the organization structure'
        using errcode = 'check_violation';
    end if;
  else
    if v_actor.role <> 'manager' or not chat.staff_has_permission(v_actor.id, 'staff_accounts.create') then
      raise exception 'only the super admin and department managers create staff accounts' using errcode = 'insufficient_privilege';
    end if;
    -- PD-40 S1, narrowed (owner 2026-12-02): a manager adds specialists and supervisors, never managers.
    if p_tier not in ('specialist', 'admin', 'coverage') then
      raise exception 'only the super admin creates managers (PD-40 S1)' using errcode = 'insufficient_privilege';
    end if;
    if p_department is null or not exists (
         select 1 from chat.department d
          where d.id = p_department and d.manager_id = v_actor.id and d.organization_id = v_actor.organization_id) then
      raise exception 'a manager creates accounts in the department they run only (PD-40 S1)' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if p_department is not null and not exists (
       select 1 from chat.department d where d.id = p_department and d.organization_id = v_actor.organization_id) then
    raise exception 'no such department in this organization' using errcode = 'check_violation';
  end if;

  if length(v_name) not between 1 and 120 then
    raise exception 'a staff account has a name (1 to 120 characters)' using errcode = 'check_violation';
  end if;
  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'the sign-in e-mail is an e-mail address' using errcode = 'check_violation';
  end if;

  -- Two creators at once: the second waits, then is refused.
  perform pg_advisory_xact_lock(hashtext('pd043:sign-in:' || v_email));
  if exists (select 1 from chat.account a where lower(a.subject) = v_email) then
    raise exception 'this e-mail already signs in to Chat' using errcode = 'check_violation';
  end if;

  insert into chat.account (organization_id, subject, kind, status, is_active)
  values (v_actor.organization_id, v_email, 'staff', 'provisioned', false)
  returning id into v_account;
  insert into chat.staff (organization_id, account_id, name, role, is_active)
  values (v_actor.organization_id, v_account, v_name, p_tier, true)
  returning id into v_staff;

  if p_department is not null then
    if p_tier = 'specialist' then
      perform set_config('chat.pd040_access_change', 'on', true);
      insert into chat.department_account (staff_id, organization_id, department_id, assigned_by)
      values (v_staff, v_actor.organization_id, p_department, v_actor.id);
      perform set_config('chat.pd040_access_change', 'off', true);
    else
      -- A supervisor holds their department's working powers only through this row.
      insert into chat.department_member (staff_id, organization_id, department_id, position, assigned_by)
      values (v_staff, v_actor.organization_id, p_department, v_position, v_actor.id);
    end if;
  end if;

  -- The audit trail is read more widely than the account: no e-mail.
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'staff.account_created', 'staff', v_staff, null,
          jsonb_build_object('accountId', v_account, 'tier', p_tier, 'departmentId', p_department)
            || case when p_tier in ('admin', 'coverage') and p_department is not null
                    then jsonb_build_object('position', v_position) else '{}'::jsonb end,
          v_reason);
  return v_staff;
end;
$$;

revoke all on function chat.create_staff_account(text, text, text, uuid, text, uuid, text) from public;

create or replace function chat.work_task_standing(p_viewer uuid, p_org uuid, p_staff uuid, p_teacher uuid, p_creator uuid)
returns text
language sql
stable
set search_path = chat, pg_temp
as $$
  select case
    when v.role = 'super_admin' then 'super_admin'
    when p_staff is not null and exists (
      select 1 from chat.department_member m
        join chat.department d on d.id = m.department_id
       where m.staff_id = p_staff and d.manager_id = p_viewer and d.organization_id = p_org
         and chat.is_core_department_kind(d.kind)) then 'manager'
    when p_creator = p_viewer and v.role = 'manager' then 'manager'
    when p_teacher is not null then
      case chat.staff_teacher_scope(p_viewer, p_teacher)
        when 'manager' then 'manager'
        when 'self' then 'supervisor'
        when 'backup' then 'supervisor'
      end
  end
  from chat.staff v
  where v.id = p_viewer and v.organization_id = p_org and v.is_active and v.left_at is null;
$$;

create or replace function chat.work_task_unmanaged(p_org uuid, p_staff uuid, p_teacher uuid, p_creator uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select not (
    (p_staff is not null and exists (
      select 1 from chat.department_member m
        join chat.department d on d.id = m.department_id and d.organization_id = p_org and chat.is_core_department_kind(d.kind)
        join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null
       where m.staff_id = p_staff))
    or (p_teacher is not null and exists (
      select 1 from chat.department d
        join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null
       where d.organization_id = p_org and d.kind = 'teachers'))
    or (p_creator is not null and exists (
      select 1 from chat.staff c
       where c.id = p_creator and c.organization_id = p_org and c.role = 'manager' and c.is_active and c.left_at is null))
  );
$$;

create or replace function chat.guard_learner_supervision()
returns trigger
language plpgsql
as $$
declare
  v_learner_org uuid;
  v_staff       chat.staff%rowtype;
begin
  select organization_id into v_learner_org from chat.learner where id = new.learner_id;
  select * into v_staff from chat.staff where id = new.supervisor_id;
  if v_learner_org is null or v_staff.id is null then
    raise exception 'learner supervision references a row that does not exist'
      using errcode = 'foreign_key_violation';
  end if;
  if v_staff.organization_id is distinct from v_learner_org then
    raise exception 'a supervisor and the learner belong to one organization'
      using errcode = 'insufficient_privilege';
  end if;
  if not v_staff.is_active or v_staff.left_at is not null then
    raise exception 'an inactive staff member cannot supervise a learner'
      using errcode = 'check_violation';
  end if;
  if not exists (
    select 1
      from chat.department_member m
      join chat.department d on d.id = m.department_id
     where m.staff_id = new.supervisor_id
       and m.position = 'supervisor'
       and d.kind = 'operations'
  ) then
    raise exception 'a learner is supervised by a primary supervisor of the Operations department'
      using errcode = 'check_violation';
  end if;
  new.organization_id := v_learner_org;
  return new;
end;
$$;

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
  raise exception 'an Operations supervisor places on themself only a child they are entering; anyone else is placed by the Operations manager'
    using errcode = 'insufficient_privilege';
end;
$$;

drop function if exists chat.may_hand_over_own_book(uuid, uuid, uuid, uuid, uuid);
drop table if exists chat.book_handover_item;
drop table if exists chat.book_handover;
