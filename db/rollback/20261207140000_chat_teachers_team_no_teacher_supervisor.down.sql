-- Rollback of 20261207140000_chat_teachers_team_no_teacher_supervisor: run AFTER 20261207140100's rollback. Restore the previous bodies, signature and triggers.
-- The assignment table was never touched.

-- staff_teacher_scope
CREATE OR REPLACE FUNCTION chat.staff_teacher_scope(p_staff uuid, p_teacher uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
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

  -- The assigned supervisor must still be a primary supervisor of the Teachers
  -- department: an assignment left behind grants nothing.
  select chat.staff_acts_for(p_staff, a.supervisor_id, p_at) into v
    from chat.teacher_supervisor_assignment a
   where a.teacher_id = p_teacher
     and exists (select 1 from chat.department_member m
                   join chat.department d on d.id = m.department_id
                  where m.staff_id = a.supervisor_id and m.position = 'supervisor' and d.kind = 'teachers');
  return case when v in ('self', 'backup') then v end;
end;
$function$;

-- staff_supervised_teacher_ids
CREATE OR REPLACE FUNCTION chat.staff_supervised_teacher_ids(p_staff uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 STABLE
AS $function$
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
  return query
    select a.teacher_id from chat.teacher_supervisor_assignment a
     where a.organization_id = s.organization_id
       and exists (select 1 from chat.department_member m
                     join chat.department d on d.id = m.department_id
                    where m.staff_id = a.supervisor_id and m.position = 'supervisor' and d.kind = 'teachers')
       and a.supervisor_id in (
         select p from chat.staff_principals(p_staff, p_at) p
          where p = p_staff or chat.staff_acts_for(p_staff, p, p_at) = 'backup');
end;
$function$;

-- seat_eligible_supervision
CREATE OR REPLACE FUNCTION chat.seat_eligible_supervision(p_staff uuid, p_conversation uuid, p_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
  select exists (
    select 1 from chat.conversation c
     where c.id = p_conversation and c.archived_at is null
       and (
         (c.type = 'student_group' and exists (
            select 1 from chat.learner l
             where l.id = c.learner_id and l.teacher_id is not null
               and chat.staff_teacher_scope(p_staff, l.teacher_id, p_at) is not null))
         or (c.type = 'family_group' and exists (
            select 1 from chat.conversation_learner cl
              join chat.learner l on l.id = cl.learner_id
             where cl.conversation_id = c.id and l.teacher_id is not null
               and chat.staff_teacher_scope(p_staff, l.teacher_id, p_at) is not null))
         or (c.type = 'teacher_supervision'
             and chat.staff_teacher_scope(p_staff, c.supervised_teacher_id, p_at) is not null)
         or (c.type = 'trial_group'
             and chat.staff_teacher_scope(p_staff, c.trial_teacher_id, p_at) is not null)));
$function$;

-- may_read_learner_rewards
CREATE OR REPLACE FUNCTION chat.may_read_learner_rewards(p_learner uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'chat', 'pg_temp'
AS $function$
  select p_teacher in (select chat.current_actor_ids())
      or exists (
           select 1 from chat.learner l
             join chat.contact c on c.family_id = l.family_id and c.is_active
            where l.id = p_learner and c.id in (select chat.current_actor_ids()))
      or (chat.current_staff_id() is not null and exists (
           select 1 from chat.learner l
            where l.id = p_learner
              and l.teacher_id in (select chat.staff_supervised_teacher_ids(chat.current_staff_id()))))
$function$;

-- staff_conversation_standing
CREATE OR REPLACE FUNCTION chat.staff_conversation_standing(p_staff uuid, p_conversation uuid, p_at timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 STABLE
AS $function$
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
  -- side. Its manager is a party here, not a manager stepping in. PD-35: with
  -- the switch ON, only the staff whose scope covers this teacher.
  if c.type = 'teacher_supervision' then
    if chat.teachers_department_role(p_staff) is null then return null; end if;
    if chat.teacher_scope_strict()
       and chat.staff_teacher_scope(p_staff, c.supervised_teacher_id, p_at) is null then
      return null;
    end if;
    return 'member';
  end if;

  -- PD-11 T4: a teacher's trial group is Sales' and the Teachers department's
  -- staff side -- each a party here. Nobody else below the super admin. PD-35:
  -- the Teachers department's side follows the teacher's scope when ON.
  if c.type = 'trial_group' then
    if chat.trial_desk_role(p_staff) is not null then return 'member'; end if;
    if chat.teachers_department_role(p_staff) is null then return null; end if;
    if chat.teacher_scope_strict()
       and chat.staff_teacher_scope(p_staff, c.trial_teacher_id, p_at) is null then
      return null;
    end if;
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
$function$;

-- case_owner_fits
CREATE OR REPLACE FUNCTION chat.case_owner_fits(p_staff uuid, p_department uuid, p_teacher uuid, p_learner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$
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
                      when 'teachers' then
                        p_teacher is null or not chat.teacher_scope_strict()
                        or chat.staff_teacher_scope(p_staff, p_teacher) is not null
                      when 'operations' then
                        p_learner is null
                        or exists (select 1 from chat.learner_supervision ls
                                    where ls.learner_id = p_learner
                                      and ls.supervisor_id in (select chat.staff_principals(p_staff, now())))
                      else false
                    end))
  );
$function$;

-- work_task_standing
CREATE OR REPLACE FUNCTION chat.work_task_standing(p_viewer uuid, p_org uuid, p_staff uuid, p_teacher uuid, p_creator uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $function$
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
      end
  end
  from chat.staff v
  where v.id = p_viewer and v.organization_id = p_org and v.is_active and v.left_at is null;
$function$;

-- may_give_teacher_sign_in
CREATE OR REPLACE FUNCTION chat.may_give_teacher_sign_in(p_staff uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  select exists (
    select 1
      from chat.staff s
      join chat.teacher t on t.id = p_teacher and t.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null
       and chat.staff_has_permission(s.id, 'teachers.create')
       and (s.role = 'super_admin'
            or (s.role = 'manager' and chat.teachers_department_role(s.id) = 'manager')
            or (s.role in ('admin', 'coverage') and chat.teachers_department_role(s.id) = 'member'
                and chat.staff_teacher_scope(s.id, t.id) in ('self', 'backup')))
  );
$function$;

-- may_issue_teacher_first_login
CREATE OR REPLACE FUNCTION chat.may_issue_teacher_first_login(p_staff uuid, p_teacher uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  select exists (
    select 1
      from chat.staff s
      join chat.teacher t on t.id = p_teacher and t.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null
       and chat.staff_has_permission(s.id, 'teachers.create')
       and (s.role = 'super_admin'
            or (s.role = 'manager' and chat.teachers_department_role(s.id) = 'manager')
            or (s.role in ('admin', 'coverage') and chat.teachers_department_role(s.id) = 'member'
                and (chat.staff_teacher_scope(s.id, t.id) in ('self', 'backup')
                     or exists (select 1 from chat.audit_log l
                                 where l.entity_id = t.id and l.actor_id = s.id
                                   and l.action = 'teacher.created'
                                   and l.xmin = (txid_current() % 4294967296)::text::xid))))
  );
$function$;

-- work_task_teacher_owner
CREATE OR REPLACE FUNCTION chat.work_task_teacher_owner(p_teacher uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $function$
  select coalesce(
    (select a.supervisor_id
       from chat.teacher_supervisor_assignment a
       join chat.staff s on s.id = a.supervisor_id and s.is_active and s.left_at is null
      where a.teacher_id = p_teacher
        and exists (select 1 from chat.department_member m
                      join chat.department d on d.id = m.department_id
                     where m.staff_id = a.supervisor_id and m.position = 'supervisor' and d.kind = 'teachers')),
    (select d.manager_id
       from chat.teacher t
       join chat.department d on d.organization_id = t.organization_id and d.kind = 'teachers'
       join chat.staff s on s.id = d.manager_id and s.is_active and s.left_at is null
      where t.id = p_teacher
      order by d.id
      limit 1));
$function$;

-- work_task_teacher_supervisor
CREATE OR REPLACE FUNCTION chat.work_task_teacher_supervisor(p_teacher uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $function$
  select a.supervisor_id
    from chat.teacher_supervisor_assignment a
    join chat.staff s on s.id = a.supervisor_id and s.is_active and s.left_at is null
   where a.teacher_id = p_teacher
     and exists (select 1 from chat.department_member m
                   join chat.department d on d.id = m.department_id
                  where m.staff_id = a.supervisor_id and m.position = 'supervisor' and d.kind = 'teachers');
$function$;

-- work_task_unsupervised_since
CREATE OR REPLACE FUNCTION chat.work_task_unsupervised_since(p_teacher uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO 'chat', 'pg_temp'
AS $function$
  select case when chat.work_task_teacher_supervisor(t.id) is null
              then greatest(t.created_at,
                            coalesce(s.left_at, case when not s.is_active then s.updated_at end, a.assigned_at, t.created_at)) end
    from chat.teacher t
    left join chat.teacher_supervisor_assignment a on a.teacher_id = t.id
    left join chat.staff s on s.id = a.supervisor_id
   where t.id = p_teacher;
$function$;

-- teacher_setup_state
CREATE OR REPLACE FUNCTION chat.teacher_setup_state(p_teacher uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    'supervisor', exists (
      select 1 from chat.teacher_supervisor_assignment a
        join chat.staff s on s.id = a.supervisor_id and s.is_active and s.left_at is null
        join chat.department_member m on m.staff_id = s.id and m.position = 'supervisor'
        join chat.department d on d.id = m.department_id and d.kind = 'teachers'
       where a.teacher_id = t.id),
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
$function$;

-- offboard_teacher
CREATE OR REPLACE FUNCTION chat.offboard_teacher(p_teacher uuid, p_reason text, p_cancelled_lessons uuid[], p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_actor      chat.staff%rowtype;
  v_teacher    chat.teacher%rowtype;
  v_account    chat.account%rowtype;
  v_reason     text := btrim(coalesce(p_reason, ''));
  v_supervisor uuid;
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
  delete from chat.teacher_supervisor_assignment where teacher_id = v_teacher.id returning supervisor_id into v_supervisor;

  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'teacher.offboarded', 'teacher', v_teacher.id,
          jsonb_build_object('supervisorId', v_supervisor, 'accountStatus', v_account.status),
          jsonb_build_object('cancelledLessons', to_jsonb(coalesce(p_cancelled_lessons, '{}'::uuid[]))),
          v_reason);
  return jsonb_build_object('accountId', v_teacher.account_id, 'supervisorId', v_supervisor);
end;
$function$;

-- erase_staff_account
CREATE OR REPLACE FUNCTION chat.erase_staff_account(p_staff uuid, p_reason text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'chat', 'pg_temp'
AS $function$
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
$function$;

-- guard_teacher_supervisor_assignment
CREATE OR REPLACE FUNCTION chat.guard_teacher_supervisor_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_teacher_org uuid;
  v_staff       chat.staff%rowtype;
begin
  select organization_id into v_teacher_org from chat.teacher where id = new.teacher_id;
  select * into v_staff from chat.staff where id = new.supervisor_id;
  if v_teacher_org is null or v_staff.id is null then
    raise exception 'a teacher assignment references a row that does not exist' using errcode = 'foreign_key_violation';
  end if;
  if v_staff.organization_id is distinct from v_teacher_org then
    raise exception 'a teacher and their supervisor belong to one organization' using errcode = 'insufficient_privilege';
  end if;
  if not v_staff.is_active or v_staff.left_at is not null then
    raise exception 'an inactive staff member cannot supervise a teacher' using errcode = 'check_violation';
  end if;
  -- FOR SHARE: a concurrent removal or move of this row waits for us (and its
  -- own guard then sees the assignment), or we wait for it and find no row.
  perform 1
     from chat.department_member m
     join chat.department d on d.id = m.department_id
    where m.staff_id = new.supervisor_id and m.position = 'supervisor' and d.kind = 'teachers'
      for share of m;
  if not found then
    raise exception 'a teacher is supervised by a primary supervisor of the Teachers department'
      using errcode = 'check_violation';
  end if;
  new.organization_id := v_teacher_org;
  new.assigned_at := now();
  return new;
end;
$function$;

-- guard_teacher_supervisor_move
CREATE OR REPLACE FUNCTION chat.guard_teacher_supervisor_move()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if exists (select 1 from chat.teacher_supervisor_assignment a where a.supervisor_id = old.staff_id)
     and (tg_op = 'DELETE'
          or new.staff_id <> old.staff_id
          or new.department_id <> old.department_id
          or new.position <> old.position) then
    raise exception 'reassign this supervisor''s teachers before moving them' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$function$;

-- work_task_from_teacher_supervisor_assignment
CREATE OR REPLACE FUNCTION chat.work_task_from_teacher_supervisor_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'chat', 'pg_temp'
AS $function$
declare
  v_spell uuid;
begin
  begin
    if chat.work_task_teacher_supervisor(new.teacher_id) is not null then
      update chat.work_task_teacher_spell set closed_at = clock_timestamp()
       where teacher_id = new.teacher_id and closed_at is null
       returning id into v_spell;
      if v_spell is not null then
        perform chat.work_task_settle(new.organization_id, 'teacher_unsupervised:' || v_spell, new.assigned_by);
      end if;
    else
      perform chat.work_task_open_teacher_spell(new.teacher_id);
    end if;
  exception when others then
    perform chat.work_task_note_issue(new.organization_id, 'teacher_unsupervised:' || coalesce(v_spell::text, new.teacher_id::text), sqlerrm);
  end;
  return null;
end;
$function$;

-- work_task_from_teacher_supervisor_unassigned
CREATE OR REPLACE FUNCTION chat.work_task_from_teacher_supervisor_unassigned()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'chat', 'pg_temp'
AS $function$
begin
  begin
    perform chat.work_task_open_teacher_spell(old.teacher_id);
  exception when others then
    perform chat.work_task_note_issue(old.organization_id, 'teacher_unsupervised:' || old.teacher_id, sqlerrm);
  end;
  return null;
end;
$function$;

-- work_task_from_staff_leaving
CREATE OR REPLACE FUNCTION chat.work_task_from_staff_leaving()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'chat', 'pg_temp'
AS $function$
declare
  r record;
begin
  for r in select a.teacher_id from chat.teacher_supervisor_assignment a where a.supervisor_id = new.id
  loop
    begin
      perform chat.work_task_open_teacher_spell(r.teacher_id);
    exception when others then
      perform chat.work_task_note_issue(new.organization_id, 'teacher_unsupervised:' || r.teacher_id, sqlerrm);
    end;
  end loop;
  return null;
end;
$function$;


drop trigger if exists teacher_supervisor_assignment_is_coherent on chat.teacher_supervisor_assignment;
create trigger teacher_supervisor_assignment_is_coherent before insert or update on chat.teacher_supervisor_assignment
  for each row execute function chat.guard_teacher_supervisor_assignment();
drop trigger if exists department_member_keeps_teacher_assignments on chat.department_member;
create trigger department_member_keeps_teacher_assignments before update or delete on chat.department_member
  for each row execute function chat.guard_teacher_supervisor_move();
drop trigger if exists teacher_supervisor_assignment_settles_its_task on chat.teacher_supervisor_assignment;
create trigger teacher_supervisor_assignment_settles_its_task
  after insert or update of supervisor_id on chat.teacher_supervisor_assignment
  for each row execute function chat.work_task_from_teacher_supervisor_assignment();
drop trigger if exists teacher_supervisor_unassigned_opens_a_spell on chat.teacher_supervisor_assignment;
create trigger teacher_supervisor_unassigned_opens_a_spell after delete on chat.teacher_supervisor_assignment
  for each row execute function chat.work_task_from_teacher_supervisor_unassigned();
drop trigger if exists staff_leaving_opens_teacher_spells on chat.staff;
create trigger staff_leaving_opens_teacher_spells after update of is_active, left_at on chat.staff
  for each row
  when ((old.is_active and old.left_at is null) and not (new.is_active and new.left_at is null))
  execute function chat.work_task_from_staff_leaving();
-- Withdrawn tasks are not reopened: the sweep raises them again while a teacher has no supervisor.
