-- Roll back 20261202100000_chat_people_provisioning (people provisioning, owner 2026-12-02).
--
-- Restores the PD-40 S1 rules: chat.create_staff_account takes six arguments and creates a supervisor for the super admin only
-- (a manager creates specialists), chat.may_administer_staff_account reaches specialists only, and chat.erase_staff_account is removed.
-- Staff accounts already closed (anonymised) STAY closed, and supervisors already placed by a manager STAY placed.
-- Roll the API back with it (the previous image calls the six-argument function, which this recreates).
--
--   psql -v ON_ERROR_STOP=1 -1 "$DATABASE_URL" -f db/rollback/20261202100000_chat_people_provisioning.down.sql
-- Then: delete from chat.schema_migrations where version = '20261202100000_chat_people_provisioning';

drop function chat.erase_staff_account(uuid, text, uuid);
drop function chat.create_staff_account(text, text, text, uuid, text, uuid, text);

create function chat.create_staff_account(
  p_name       text,
  p_email      text,
  p_tier       text,
  p_department uuid,
  p_reason     text,
  p_actor_id   uuid default null
) returns uuid
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_actor   chat.staff := chat.require_live_staff(chat.trusted_staff_actor(p_actor_id));
  v_reason  text := chat.require_reason(p_reason);
  v_name    text := btrim(coalesce(p_name, ''));
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_account uuid;
  v_staff   uuid;
begin
  if p_tier is null or p_tier not in ('specialist', 'admin', 'coverage', 'manager') then
    raise exception 'a staff account is a specialist, a supervisor or a manager; the super admin is never created here'
      using errcode = 'check_violation';
  end if;
  if v_actor.role = 'super_admin' then
    if p_tier <> 'specialist' and p_department is not null then
      raise exception 'a supervisor''s or manager''s department is set in the organization structure' using errcode = 'check_violation';
    end if;
  else
    if v_actor.role <> 'manager' or not chat.staff_has_permission(v_actor.id, 'staff_accounts.create') then
      raise exception 'only the super admin and department managers create staff accounts' using errcode = 'insufficient_privilege';
    end if;
    if p_tier <> 'specialist' then
      raise exception 'only the super admin creates supervisors and managers (PD-40 S1)' using errcode = 'insufficient_privilege';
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
    perform set_config('chat.pd040_access_change', 'on', true);
    insert into chat.department_account (staff_id, organization_id, department_id, assigned_by)
    values (v_staff, v_actor.organization_id, p_department, v_actor.id);
    perform set_config('chat.pd040_access_change', 'off', true);
  end if;

  -- The audit trail is read more widely than the account: no e-mail.
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'staff.account_created', 'staff', v_staff, null,
          jsonb_build_object('accountId', v_account, 'tier', p_tier, 'departmentId', p_department), v_reason);
  return v_staff;
end;
$$;

revoke all on function chat.create_staff_account(text, text, text, uuid, text, uuid) from public;

create or replace function chat.may_administer_staff_account(p_actor uuid, p_target uuid)
returns boolean
language plpgsql
stable
set search_path = chat, pg_temp
as $$
declare
  a      chat.staff%rowtype;
  t      chat.staff%rowtype;
  v_held text[];
begin
  select * into a from chat.staff where id = p_actor;
  select * into t from chat.staff where id = p_target;
  if a.id is null or t.id is null or not a.is_active or a.left_at is not null then return false; end if;
  if a.organization_id <> t.organization_id or a.id = t.id or t.role = 'super_admin' then return false; end if;
  if a.role = 'super_admin' then return true; end if;
  if a.role <> 'manager' or t.role <> 'specialist' or not chat.staff_in_managed_department(a.id, t.id) then
    return false;
  end if;
  select p.permissions into v_held from chat.staff_access_profile(a.id) p;
  if not ('staff_accounts.manage' = any (coalesce(v_held, array[]::text[]))) then return false; end if;
  return not exists (
    select 1
      from chat.staff_access_role sar
      join chat.access_role_permission arp on arp.role_id = sar.role_id
      join chat.permission p on p.key = arp.permission_key
     where sar.staff_id = t.id
       and (not p.delegable or not p.in_roles or not (p.key = any (v_held)))
  );
end;
$$;
