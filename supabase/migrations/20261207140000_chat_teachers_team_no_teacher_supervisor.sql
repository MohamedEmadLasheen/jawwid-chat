-- A teacher has no single supervisor (owner, 2026-12-07).
--
-- The whole Teachers department (its manager and every member, whatever the
-- position) reaches every teacher of the organization. Only a learner or a
-- family has a supervisor. This replaces PD-35's per-teacher assignment and
-- its strict-scope switch.
--
--   * chat.staff_teacher_scope: 'team' for every live Teachers-department member
--     (no assignment read); 'manager' / 'super_admin' unchanged.
--   * chat.staff_supervised_teacher_ids: every teacher for a team member.
--   * chat.teacher_setup_state: no 'supervisor' item.
--   * the switch chat.teacher_scope_strict() is no longer read by any function
--     here (the function and its config row stay for the rollback).
--   * children stay narrow: the 'supervision' seat on a child's group and a
--     child's rewards stay with the Teachers manager and the super admin.
--   * a teacher's decisions go to the Teachers manager (work_task_teacher_owner).
--   * nobody is "unsupervised": open teacher_unsupervised tasks are withdrawn and
--     their spells closed; no new one is raised.
--   * chat.create_teacher loses p_supervisor_id (the old signature is dropped here, the new
--     one is created by 20261207140100_chat_create_teacher_no_supervisor); offboarding no longer deletes
--     an assignment; erasing a staff account is no longer blocked by one.
--   * the assignment guard triggers go, so a supervisor can be moved or removed.
--   * chat.teacher_supervisor_assignment is KEPT, read by nothing: existing rows
--     are an archive. Nothing is dropped, no data is deleted.
--
-- Rollback: db/rollback/20261207140000_chat_teachers_team_no_teacher_supervisor.down.sql. Idempotent.

-- staff_teacher_scope
CREATE OR REPLACE FUNCTION chat.staff_teacher_scope(p_staff uuid, p_teacher uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $$
declare
  s record;
  v_teacher_org uuid;
  v text;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return null; end if;
  select organization_id into v_teacher_org from chat.teacher where id = p_teacher;
  if v_teacher_org is null or v_teacher_org <> s.organization_id then return null; end if;

  if s.role = 'super_admin' then return 'super_admin'; end if;
  if s.role = 'manager' and exists (
    select 1 from chat.department d
     where d.kind = 'teachers' and d.manager_id = p_staff and d.organization_id = s.organization_id
  ) then
    return 'manager';
  end if;
  if s.role not in ('admin', 'coverage') then return null; end if;

  -- A teacher has no single supervisor: every live member of the Teachers
  -- department, whatever the position, reaches every teacher of the organization.
  if exists (select 1 from chat.department_member m
               join chat.department dd on dd.id = m.department_id
              where m.staff_id = p_staff and dd.kind = 'teachers'
                and dd.organization_id = s.organization_id) then
    return 'team';
  end if;
  return null;
end;
$$;

-- staff_supervised_teacher_ids
CREATE OR REPLACE FUNCTION chat.staff_supervised_teacher_ids(p_staff uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE
AS $$
declare
  s record;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return; end if;
  if s.role = 'super_admin' or (s.role = 'manager' and exists (
       select 1 from chat.department d
        where d.kind = 'teachers' and d.manager_id = p_staff and d.organization_id = s.organization_id)) then
    return query select t.id from chat.teacher t where t.organization_id = s.organization_id;
    return;
  end if;
  if s.role not in ('admin', 'coverage') then return; end if;
  if exists (select 1 from chat.department_member m
               join chat.department dd on dd.id = m.department_id
              where m.staff_id = p_staff and dd.kind = 'teachers' and dd.organization_id = s.organization_id) then
    return query select t.id from chat.teacher t where t.organization_id = s.organization_id;
  end if;
end;
$$;

-- seat_eligible_supervision
CREATE OR REPLACE FUNCTION chat.seat_eligible_supervision(p_staff uuid, p_conversation uuid, p_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $$
  select exists (
    select 1 from chat.conversation c
     where c.id = p_conversation and c.archived_at is null
       and (
         (c.type = 'student_group' and exists (
            select 1 from chat.learner l
             where l.id = c.learner_id and l.teacher_id is not null
               and chat.staff_teacher_scope(p_staff, l.teacher_id, p_at) in ('super_admin', 'manager')))
         or (c.type = 'family_group' and exists (
            select 1 from chat.conversation_learner cl
              join chat.learner l on l.id = cl.learner_id
             where cl.conversation_id = c.id and l.teacher_id is not null
               and chat.staff_teacher_scope(p_staff, l.teacher_id, p_at) in ('super_admin', 'manager')))
         or (c.type = 'teacher_supervision'
             and chat.staff_teacher_scope(p_staff, c.supervised_teacher_id, p_at) is not null)
         or (c.type = 'trial_group'
             and chat.staff_teacher_scope(p_staff, c.trial_teacher_id, p_at) is not null)));
$$;

-- may_read_learner_rewards
CREATE OR REPLACE FUNCTION chat.may_read_learner_rewards(p_learner uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'chat', 'pg_temp'
AS $$
  select p_teacher in (select chat.current_actor_ids())
      or exists (
           select 1 from chat.learner l
             join chat.contact c on c.family_id = l.family_id and c.is_active
            where l.id = p_learner and c.id in (select chat.current_actor_ids()))
      or (chat.current_staff_id() is not null and exists (
           select 1 from chat.learner l
            where l.id = p_learner
              and chat.staff_teacher_scope(chat.current_staff_id(), l.teacher_id) in ('super_admin', 'manager')))
$$;

-- staff_conversation_standing
CREATE OR REPLACE FUNCTION chat.staff_conversation_standing(p_staff uuid, p_conversation uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $$
declare
  s      record;
  c      record;
  v      text;
  m      record;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return null; end if;

  select id, type, family_id, learner_id, organization_id, supervised_teacher_id, trial_teacher_id, department_id into c
    from chat.conversation where id = p_conversation;
  if c.id is null or c.organization_id <> s.organization_id then return null; end if;

  if s.role = 'super_admin' then return 'super_admin'; end if;
  if s.role not in ('admin', 'coverage', 'manager') then return null; end if;

  -- PD-35 B6: a department room is its department's: the manager and the
  -- members are parties, live -- leaving the department ends access at once.
  -- Nobody else below the super admin, and never through a member row.
  if c.type = 'department_room' then
    return case when chat.department_room_party(p_staff, c.department_id) then 'member' end;
  end if;

  -- PD-12: the Teachers department is the supervision conversation's staff
  -- side. Its manager is a party here, not a manager stepping in. A teacher has no
  -- single supervisor: the whole department.
  if c.type = 'teacher_supervision' then
    if chat.teachers_department_role(p_staff) is null then return null; end if;
    return 'member';
  end if;

  -- PD-11 T4: a teacher's trial group is Sales' and the Teachers department's
  -- staff side -- each a party here. Nobody else below the super admin. The whole
  -- Teachers department, never one supervisor's teachers.
  if c.type = 'trial_group' then
    if chat.trial_desk_role(p_staff) is not null then return 'member'; end if;
    if chat.teachers_department_role(p_staff) is null then return null; end if;
    return 'member';
  end if;

  -- Groups: the supervisor of the learners the group is about.
  if c.type in ('student_group', 'family_group') then
    select x.basis into v from (
      select chat.staff_acts_for(p_staff, ls.supervisor_id, p_at) as basis
        from chat.learner_supervision ls
       where (c.type = 'student_group' and ls.learner_id = c.learner_id)
          or (c.type = 'family_group' and ls.learner_id in (
                select cl.learner_id from chat.conversation_learner cl where cl.conversation_id = c.id))
    ) x
    where x.basis is not null
    order by case x.basis when 'self' then 1 when 'backup' then 2 else 3 end
    limit 1;
    return case v when 'self' then 'responsible' else v end;
  end if;

  -- Everything else: through a live staff member of the conversation. For a
  -- family conversation that member must still reach the family, so a
  -- supervisor whose children were all reassigned away loses the parent's 1:1.
  -- PD-35 (part 1): never through a member row a seat opened.
  for m in
    select cm.actor_id from chat.conversation_member cm
     where cm.conversation_id = c.id and cm.left_at is null and cm.actor_kind = 'staff'
       and not exists (select 1 from chat.conversation_seat st where st.member_id = cm.id and st.left_at is null)
  loop
    v := chat.staff_acts_for(p_staff, m.actor_id, p_at);
    continue when v is null;
    if c.family_id is not null and chat.staff_reaches_family(m.actor_id, c.family_id, p_at) is null then
      continue;
    end if;
    return case v when 'self' then 'member' else v end;
  end loop;
  return null;
end;
$$;

-- case_owner_fits
CREATE OR REPLACE FUNCTION chat.case_owner_fits(p_staff uuid, p_department uuid, p_teacher uuid, p_learner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $$
  select exists (
    select 1
      from chat.department d
      join chat.staff s on s.id = p_staff and s.organization_id = d.organization_id
                       and s.is_active and s.left_at is null
     where d.id = p_department
       and (d.manager_id = p_staff and chat.is_core_department_kind(d.kind)
            or (exists (select 1 from chat.department_member m
                         where m.department_id = d.id and m.staff_id = p_staff)
                and case d.kind
                      when 'teachers' then true
                      when 'operations' then
                        p_learner is null
                        or exists (select 1 from chat.learner_supervision ls
                                    where ls.learner_id = p_learner
                                      and ls.supervisor_id in (select chat.staff_principals(p_staff, now())))
                      else false
                    end))
  );
$$;

-- work_task_standing
CREATE OR REPLACE FUNCTION chat.work_task_standing(p_viewer uuid, p_org uuid, p_staff uuid, p_teacher uuid, p_creator uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $$
  select case
    when v.role = 'super_admin' then 'super_admin'
    when p_staff is not null and exists (
      select 1 from chat.department_member m
        join chat.department d on d.id = m.department_id
       where m.staff_id = p_staff and d.manager_id = p_viewer and d.organization_id = p_org
         and chat.is_core_department_kind(d.kind)) then 'manager'
    when p_staff is not null and exists (
      select 1 from chat.department_account da
        join chat.department d on d.id = da.department_id
       where da.staff_id = p_staff and d.manager_id = p_viewer and d.organization_id = p_org
         and chat.is_core_department_kind(d.kind)) then 'manager'
    when p_creator = p_viewer and v.role = 'manager' then 'manager'
    when p_teacher is not null then
      case chat.staff_teacher_scope(p_viewer, p_teacher)
        when 'manager' then 'manager'
        when 'self' then 'supervisor'
        when 'backup' then 'supervisor'
        when 'team' then 'supervisor'
      end
  end
  from chat.staff v
  where v.id = p_viewer and v.organization_id = p_org and v.is_active and v.left_at is null;
$$;

-- may_give_teacher_sign_in
CREATE OR REPLACE FUNCTION chat.may_give_teacher_sign_in(p_staff uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  select exists (
    select 1
      from chat.staff s
      join chat.teacher t on t.id = p_teacher and t.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null
       and chat.staff_has_permission(s.id, 'teachers.create')
       and (s.role = 'super_admin'
            or (s.role = 'manager' and chat.teachers_department_role(s.id) = 'manager')
            or (s.role in ('admin', 'coverage') and chat.teachers_department_role(s.id) = 'member'
                and chat.staff_teacher_scope(s.id, t.id) = 'team'))
  );
$$;

-- may_issue_teacher_first_login
CREATE OR REPLACE FUNCTION chat.may_issue_teacher_first_login(p_staff uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  select exists (
    select 1
      from chat.staff s
      join chat.teacher t on t.id = p_teacher and t.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null
       and chat.staff_has_permission(s.id, 'teachers.create')
       and (s.role = 'super_admin'
            or (s.role = 'manager' and chat.teachers_department_role(s.id) = 'manager')
            or (s.role in ('admin', 'coverage') and chat.teachers_department_role(s.id) = 'member'
                and (chat.staff_teacher_scope(s.id, t.id) = 'team'
                     or exists (select 1 from chat.audit_log l
                                 where l.entity_id = t.id and l.actor_id = s.id
                                   and l.action = 'teacher.created'
                                   and l.xmin = (txid_current() % 4294967296)::text::xid))))
  );
$$;

-- work_task_teacher_owner
CREATE OR REPLACE FUNCTION chat.work_task_teacher_owner(p_teacher uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $$
  -- A teacher has no single supervisor: her decisions go to the Teachers manager.
  select d.manager_id
    from chat.teacher t
    join chat.department d on d.organization_id = t.organization_id and d.kind = 'teachers'
    join chat.staff s on s.id = d.manager_id and s.is_active and s.left_at is null
   where t.id = p_teacher
   order by d.id
   limit 1;
$$;

-- work_task_teacher_supervisor
CREATE OR REPLACE FUNCTION chat.work_task_teacher_supervisor(p_teacher uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $$
  select null::uuid;  -- a teacher has no single supervisor
$$;

-- work_task_unsupervised_since
CREATE OR REPLACE FUNCTION chat.work_task_unsupervised_since(p_teacher uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $$
  select null::timestamptz;  -- no teacher is "unsupervised": the team has them all
$$;

-- teacher_setup_state
CREATE OR REPLACE FUNCTION chat.teacher_setup_state(p_teacher uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  with t as (select * from chat.teacher where id = p_teacher),
       pattern as (
         select w.category from chat.teacher_work_pattern w, t
          where w.teacher_id = t.id and w.valid_from <= chat.academy_today()
            and (w.valid_to is null or w.valid_to > chat.academy_today())
       ),
       terms as (
         select p.salary_type from chat.teacher_pay_terms p, t
          where p.teacher_id = t.id and p.effective_month <= chat.academy_month(now())
          order by p.effective_month desc, p.created_at desc
          limit 1
       )
  select jsonb_build_object(
    'signedIn', coalesce((select a.status = 'active' from chat.account a where a.id = t.account_id), false),
    'contact', exists (select 1 from chat.teacher_file f where f.teacher_id = t.id and num_nonnulls(f.phone, f.email) > 0),
    'payTerms', exists (select 1 from terms),
    'payoutAccount', exists (select 1 from chat.teacher_payout_account o where o.teacher_id = t.id),
    'leaveAllowance', exists (
      select 1 from chat.teacher_leave_allowance l
       where l.teacher_id = t.id and l.leave_year = extract(year from chat.academy_today())::int),
    'shift', exists (select 1 from pattern),
    -- True exactly when a weekly time can be set: the SAME rule the scheduling functions read.
    'availability', exists (select 1 from chat.teacher_bookable_windows(t.id)),
    'profile', exists (select 1 from chat.teacher_professional_profile pp where pp.teacher_id = t.id),
    -- PD-38's category and PD-18's salary type say the same thing: hourly is hourly.
    'payMatchesShift', not exists (
      select 1 from pattern, terms where (pattern.category = 'hourly') <> (terms.salary_type = 'hourly'))
  )
  from t;
$$;

-- offboard_teacher
CREATE OR REPLACE FUNCTION chat.offboard_teacher(p_teacher uuid, p_reason text, p_cancelled_lessons uuid[], p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
declare
  v_actor      chat.staff%rowtype;
  v_teacher    chat.teacher%rowtype;
  v_account    chat.account%rowtype;
  v_reason     text := btrim(coalesce(p_reason, ''));
begin
  select * into v_actor from chat.staff where id = chat.trusted_staff_actor(p_actor_id);
  if v_actor.id is null or not v_actor.is_active or v_actor.left_at is not null
     or not chat.staff_has_permission(v_actor.id, 'teachers.offboard')
     or not (v_actor.role = 'super_admin'
             or (v_actor.role = 'manager' and chat.teachers_department_role(v_actor.id) = 'manager')) then
    raise exception 'only the Teachers manager or the super admin offboards a teacher' using errcode = 'insufficient_privilege';
  end if;
  if length(v_reason) not between 1 and 500 then
    raise exception 'offboarding requires a reason' using errcode = 'check_violation';
  end if;

  select * into v_teacher from chat.teacher where id = p_teacher for update;
  if v_teacher.id is null or v_teacher.organization_id is distinct from v_actor.organization_id then
    raise exception 'no such teacher to offboard' using errcode = 'check_violation';
  end if;
  if not v_teacher.is_active then
    raise exception 'this teacher has already left' using errcode = 'check_violation';
  end if;
  if exists (select 1 from chat.learner l where l.teacher_id = v_teacher.id) then
    raise exception 'move this teacher''s students to other teachers first' using errcode = 'check_violation';
  end if;
  if exists (select 1 from chat.lesson l where l.teacher_id = v_teacher.id and l.outcome is null and l.starts_at >= now()) then
    raise exception 'this teacher has open lessons; cancel them first' using errcode = 'check_violation';
  end if;
  -- What the API says it cancelled for this offboarding: this teacher's, and closed.
  if exists (select 1 from unnest(coalesce(p_cancelled_lessons, '{}'::uuid[])) c(id)
              where not exists (select 1 from chat.lesson l
                                 where l.id = c.id and l.teacher_id = v_teacher.id and l.outcome is not null)) then
    raise exception 'a cancelled lesson named for this offboarding is not this teacher''s, or is still open' using errcode = 'check_violation';
  end if;

  -- The login: closed, whatever state it was in; a waiting code dies with it.
  if v_teacher.account_id is not null then
    select * into v_account from chat.account where id = v_teacher.account_id for update;
    if v_account.status = 'active' then
      perform chat.deactivate_principal('account', v_account.id, 'offboarded: ' || v_reason, v_actor.id, 'deactivated');
    elsif v_account.status in ('provisioned', 'suspended') then
      update chat.account set status = 'deactivated', is_active = false, deactivated_at = coalesce(deactivated_at, now())
       where id = v_account.id;
    end if;
    update chat.password_reset_code set superseded_at = now()
     where account_id = v_account.id and used_at is null and superseded_at is null;
  end if;

  perform chat.deactivate_principal('teacher', v_teacher.id, 'offboarded: ' || v_reason, v_actor.id, 'deactivated');

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'teacher.offboarded', 'teacher', v_teacher.id,
          jsonb_build_object('accountStatus', v_account.status),
          jsonb_build_object('cancelledLessons', to_jsonb(coalesce(p_cancelled_lessons, '{}'::uuid[]))),
          v_reason);
  return jsonb_build_object('accountId', v_teacher.account_id);
end;
$$;

-- erase_staff_account
CREATE OR REPLACE FUNCTION chat.erase_staff_account(p_staff uuid, p_reason text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'chat', 'pg_temp'
AS $$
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

drop function if exists chat.create_teacher(uuid, text, text, text, date, text, uuid, text, uuid);

-- No assignment is enforced any more.
drop trigger if exists teacher_supervisor_assignment_is_coherent on chat.teacher_supervisor_assignment;
drop trigger if exists department_member_keeps_teacher_assignments on chat.department_member;
drop trigger if exists teacher_supervisor_assignment_settles_its_task on chat.teacher_supervisor_assignment;
drop trigger if exists teacher_supervisor_unassigned_opens_a_spell on chat.teacher_supervisor_assignment;
drop trigger if exists staff_leaving_opens_teacher_spells on chat.staff;
drop function if exists chat.guard_teacher_supervisor_assignment();
drop function if exists chat.guard_teacher_supervisor_move();
drop function if exists chat.work_task_from_teacher_supervisor_assignment();
drop function if exists chat.work_task_from_teacher_supervisor_unassigned();
drop function if exists chat.work_task_from_staff_leaving();

-- Open "teacher without a supervisor" tasks are withdrawn; their spells closed.
do $$
declare r record;
begin
  for r in select t.organization_id as org, t.source_key as key from chat.work_task t
            where t.source_type = 'teacher_unsupervised' and t.state in ('open', 'awaiting_decision')
  loop
    perform chat.work_task_withdraw(r.org, r.key);
  end loop;
  update chat.work_task_teacher_spell set closed_at = clock_timestamp() where closed_at is null;
end $$;
