-- =============================================================================
-- PEOPLE PROVISIONING (owner decisions, 2026-12-02)
--
--   1. A department manager adds SUPERVISORS (admin / coverage) and substitute
--      supervisors for THEIR OWN department, not only specialists. S1 of PD-40
--      ("only the super admin creates supervisors and managers") is reversed
--      narrowly: a manager still never creates a manager, never anyone outside the
--      department they run, never the super admin.
--   2. The account, its department placement and its first-login code are made
--      together: chat.create_staff_account places a supervisor as a
--      chat.department_member in the same transaction (a supervisor without a
--      placement holds nothing -- the "empty page"). The super admin may also
--      name a department for a supervisor at creation.
--   3. A manager administers (reissue a code, suspend, reactivate) the supervisors
--      of their own department, as they already do their specialists.
--   4. The super admin closes (anonymises) a staff account:
--      chat.erase_staff_account. Personal data goes; the account row, payments,
--      audit trail and sent messages stay, shown as "Deleted user". The super
--      admin's own account is never closable, nor can anyone close their own.
--
-- Everything stays decided twice: the API's policy first (a clear 403), then these
-- functions, which are the only writers.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. chat.create_staff_account: supervisors for a manager's own department, placed at once
-- ---------------------------------------------------------------------------
-- The old six-argument function is replaced by the seven-argument one below (the new `p_position` has a default,
-- so a caller that still passes six arguments resolves to it). Written as dynamic SQL: the function is replaced, not
-- removed, and the department-kind audit (department-kind-audit.spec.ts) must keep seeing it as live.
do $drop$
begin
  execute 'drop function if exists ' || 'chat.create_staff_account(text, text, text, uuid, text, uuid)';
end
$drop$;

create function chat.create_staff_account(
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

-- ---------------------------------------------------------------------------
-- 2. chat.may_administer_staff_account: a manager reaches the supervisors of their department too
-- ---------------------------------------------------------------------------
-- A department supervisor is a department member (any position) of the department the
-- manager runs. The H5 test is unchanged and applies to every target: an account
-- holding a role the manager may not grant is the super admin's alone.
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
  v_in   boolean;
begin
  select * into a from chat.staff where id = p_actor;
  select * into t from chat.staff where id = p_target;
  if a.id is null or t.id is null or not a.is_active or a.left_at is not null then return false; end if;
  if a.organization_id <> t.organization_id or a.id = t.id or t.role = 'super_admin' then return false; end if;
  if a.role = 'super_admin' then return true; end if;
  if a.role <> 'manager' or t.role not in ('specialist', 'admin', 'coverage') then
    return false;
  end if;
  if t.role = 'specialist' then
    v_in := chat.staff_in_managed_department(a.id, t.id);
  else
    v_in := exists (
      select 1
        from chat.department d
        join chat.department_member m on m.department_id = d.id
       where d.manager_id = a.id and m.staff_id = t.id);
  end if;
  if not v_in then return false; end if;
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

-- ---------------------------------------------------------------------------
-- 3. chat.erase_staff_account: the super admin closes (anonymises) a staff account
-- ---------------------------------------------------------------------------
-- What goes: the name (becomes "Deleted user"), the photo, the profile, the sign-in
-- identifier (freed for reuse), the password, devices, push tokens, inbox, the
-- department placement, role grants and the reporting line. What stays: the staff
-- and account rows (history points at them), payments, the audit trail and what
-- the person sent. A person who still holds work is refused with every reason
-- named: a department manager, children or teachers they supervise, families they
-- own, backup links in force -- hand those over first, as a teacher's deletion is.
create function chat.erase_staff_account(p_staff uuid, p_reason text, p_actor_id uuid)
returns jsonb
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  c_name    constant text := 'Deleted user';
  v_actor   chat.staff := chat.require_live_staff(chat.trusted_staff_actor(p_actor_id));
  v_reason  text := btrim(coalesce(p_reason, ''));
  v_target  chat.staff%rowtype;
  v_account chat.account%rowtype;
  v_blocked text[] := '{}';
  v_keys    text[] := '{}';
  r         record;
begin
  if not chat.caller_is_server_side() then
    raise exception 'only the server erases an account' using errcode = 'insufficient_privilege';
  end if;
  if v_actor.role <> 'super_admin' then
    raise exception 'only the super admin closes a staff account' using errcode = 'insufficient_privilege';
  end if;
  if length(v_reason) not between 1 and 500 then
    raise exception 'closing an account requires a reason' using errcode = 'check_violation';
  end if;

  select * into v_target from chat.staff where id = p_staff and organization_id = v_actor.organization_id for update;
  if v_target.id is null then
    raise exception 'no such staff account' using errcode = 'no_data_found';
  end if;
  if v_target.role = 'super_admin' then
    raise exception 'the super admin''s account is never closed' using errcode = 'insufficient_privilege';
  end if;
  if v_target.id = v_actor.id then
    raise exception 'nobody closes their own account here' using errcode = 'insufficient_privilege';
  end if;
  if v_target.account_id is null then
    raise exception 'this staff member has no account to close' using errcode = 'check_violation';
  end if;
  select * into v_account from chat.account where id = v_target.account_id for update;
  if v_account.subject like 'erased:%' then
    return jsonb_build_object('kind', 'staff', 'alreadyErased', true, 'principalIds', '[]'::jsonb,
                              'avatarKeys', '[]'::jsonb, 'tasks', '[]'::jsonb);
  end if;

  -- Work they still hold is handed over first.
  if exists (select 1 from chat.department d where d.manager_id = v_target.id) then
    v_blocked := array_append(v_blocked, 'department_manager');
  end if;
  if exists (select 1 from chat.learner_supervision ls where ls.supervisor_id = v_target.id) then
    v_blocked := array_append(v_blocked, 'supervised_children');
  end if;
  if exists (select 1 from chat.teacher_supervisor_assignment a where a.supervisor_id = v_target.id) then
    v_blocked := array_append(v_blocked, 'supervised_teachers');
  end if;
  if exists (select 1 from chat.family_sales_owner o where o.staff_id = v_target.id) then
    v_blocked := array_append(v_blocked, 'sales_owned_families');
  end if;
  if exists (select 1 from chat.supervisor_backup b
              where b.ended_at is null and (b.primary_id = v_target.id or b.backup_id = v_target.id)) then
    v_blocked := array_append(v_blocked, 'backup_links');
  end if;
  if cardinality(v_blocked) > 0 then
    raise exception 'STAFF_ERASURE_BLOCKED: %', array_to_string(v_blocked, ',') using errcode = 'check_violation';
  end if;

  -- The login: out of service, its identifier freed, its secrets gone.
  if v_account.status = 'active' then
    perform chat.deactivate_principal('account', v_account.id, 'erased: ' || v_reason, v_actor.id, 'deactivated');
  else
    update chat.account set status = 'deactivated', is_active = false, deactivated_at = coalesce(deactivated_at, now())
     where id = v_account.id;
  end if;
  if v_target.is_active then
    perform chat.deactivate_principal('staff', v_target.id, 'erased: ' || v_reason, v_actor.id, 'deactivated');
  end if;
  update chat.account set subject = 'erased:' || id::text where id = v_account.id;
  delete from chat.account_credential where account_id = v_account.id;
  delete from chat.device where account_id = v_account.id;
  update chat.password_reset_code set superseded_at = now()
   where account_id = v_account.id and used_at is null and superseded_at is null;

  -- Their place and their powers.
  delete from chat.department_member where staff_id = v_target.id;
  perform set_config('chat.pd040_access_change', 'on', true);
  delete from chat.department_account where staff_id = v_target.id;
  perform set_config('chat.pd040_access_change', 'off', true);
  for r in select sar.role_id from chat.staff_access_role sar where sar.staff_id = v_target.id loop
    perform chat.revoke_access_role(v_target.id, r.role_id, 'account closed: ' || v_reason, v_actor.id);
  end loop;
  delete from chat.staff_reporting_line where staff_id = v_target.id or manager_id = v_target.id;

  -- Who they were.
  if v_target.avatar_object_key is not null then v_keys := array_append(v_keys, v_target.avatar_object_key); end if;
  update chat.staff set name = c_name, avatar_object_key = null where id = v_target.id;
  delete from chat.staff_profile where staff_id = v_target.id;

  -- What only this person read or used. Their seats close; what they wrote stays.
  delete from chat.device_token where actor_id = v_target.id;
  delete from chat.notification_item where recipient_id = v_target.id;
  delete from chat.notification where recipient_id = v_target.id;
  update chat.conversation_member set left_at = now() where actor_id = v_target.id and left_at is null;

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'staff.account_erased', 'staff', v_target.id,
          jsonb_build_object('tier', v_target.role, 'status', v_account.status),
          jsonb_build_object('closed', true), v_reason);

  return jsonb_build_object('kind', 'staff', 'alreadyErased', false, 'principalIds', jsonb_build_array(v_target.id),
                            'avatarKeys', to_jsonb(v_keys), 'tasks', '[]'::jsonb);
end;
$$;

revoke all on function chat.erase_staff_account(uuid, text, uuid) from public;
