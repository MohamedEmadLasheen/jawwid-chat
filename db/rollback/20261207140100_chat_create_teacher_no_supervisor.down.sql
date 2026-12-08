-- Rollback of 20261207140100_chat_create_teacher_no_supervisor: the nine-argument signature returns.
-- Run BEFORE the rollback of 20261207140000.

drop function if exists chat.create_teacher(uuid, text, text, text, date, text, text, uuid);
-- create_teacher
CREATE OR REPLACE FUNCTION chat.create_teacher(p_id uuid, p_name text, p_email text, p_phone text, p_joined_on date, p_teaching_market text, p_supervisor_id uuid, p_reason text, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_actor     chat.staff%rowtype;
  v_dept_role text;
  v_name      text := btrim(coalesce(p_name, ''));
  v_email     text := lower(btrim(coalesce(p_email, '')));
  v_phone     text := nullif(btrim(coalesce(p_phone, '')), '');
  v_digits    text;
  v_market    text := nullif(btrim(coalesce(p_teaching_market, '')), '');
  v_reason    text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'teacher added');
  v_account   uuid;
begin
  select * into v_actor from chat.staff where id = chat.trusted_staff_actor(p_actor_id);
  if v_actor.id is null or not v_actor.is_active or v_actor.left_at is not null then
    raise exception 'only an active staff member adds a teacher' using errcode = 'insufficient_privilege';
  end if;

  -- PD-40's key, then the same rule as decideTeacherOnboarding
  -- (apps/api/src/platform/teacher-onboarding-policy.ts), the role re-checked.
  v_dept_role := chat.teachers_department_role(v_actor.id);
  if p_id is null
     or not chat.staff_has_permission(v_actor.id, 'teachers.create')
     or not (v_actor.role = 'super_admin'
             or (v_actor.role = 'manager' and v_dept_role = 'manager')
             or (v_actor.role in ('admin', 'coverage') and v_dept_role = 'member')) then
    raise exception 'only the Teachers department or the super admin adds a teacher' using errcode = 'insufficient_privilege';
  end if;
  if v_actor.role in ('admin', 'coverage') then
    if not exists (select 1 from chat.department_member dm join chat.department d on d.id = dm.department_id
                    where dm.staff_id = v_actor.id and dm.position = 'supervisor' and d.kind = 'teachers') then
      raise exception 'only a primary teacher supervisor adds a teacher' using errcode = 'insufficient_privilege';
    end if;
    if p_supervisor_id is not null and p_supervisor_id <> v_actor.id then
      raise exception 'a teacher supervisor adds a teacher for themselves or with no supervisor (PD-43 N1)'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'the sign-in e-mail is an e-mail address' using errcode = 'check_violation';
  end if;
  if v_phone is not null then
    v_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  end if;

  -- Two staff adding the same person at once: the second waits, then is refused.
  perform pg_advisory_xact_lock(hashtext('pd043:sign-in:' || v_email));
  if v_digits is not null then
    perform pg_advisory_xact_lock(hashtext('pd043:phone:' || v_digits));
  end if;

  -- The same request again (a double submit) is the teacher it already made --
  -- but only for the SAME adder, with the SAME arguments, while the login still
  -- waits for its first sign-in. Anything else is refused, so nobody can claim
  -- someone else's new teacher (and, in PR-2, its first sign-in code) by id.
  if exists (select 1 from chat.teacher t where t.id = p_id) then
    if exists (
      select 1
        from chat.teacher t
        join chat.account a on a.id = t.account_id
        join chat.teacher_file f on f.teacher_id = t.id
        join chat.audit_log l on l.entity_id = t.id and l.action = 'teacher.created'
       where t.id = p_id
         and t.organization_id = v_actor.organization_id
         and l.actor_id = v_actor.id
         and a.status = 'provisioned'
         and a.subject = v_email
         and t.name = v_name
         and f.phone is not distinct from v_phone
         and f.teaching_market is not distinct from v_market
         and (l.after ->> 'supervisorId') is not distinct from p_supervisor_id::text
         and (p_joined_on is null or f.joined_on = p_joined_on)
         and not exists (select 1 from chat.teacher_supervisor_assignment s
                          where s.teacher_id = t.id and s.supervisor_id is distinct from p_supervisor_id)
         and (p_supervisor_id is null
              or exists (select 1 from chat.teacher_supervisor_assignment s
                          where s.teacher_id = t.id and s.supervisor_id = p_supervisor_id))
    ) then
      return p_id;
    end if;
    raise exception 'this teacher id is already used' using errcode = 'check_violation';
  end if;

  if length(v_name) not between 1 and 120 then
    raise exception 'a teacher has a name (1 to 120 characters)' using errcode = 'check_violation';
  end if;

  -- Never a name, a kind or a family: the API decides what the caller may be told.
  -- check_violation, not unique_violation: Prisma turns 23505 into a bare
  -- "Unique constraint failed" and drops the message the API needs.
  if exists (select 1 from chat.account a where lower(a.subject) = v_email) then
    raise exception 'this e-mail already signs in to Chat' using errcode = 'check_violation';
  end if;
  if exists (select 1 from chat.teacher_file f
              where f.organization_id = v_actor.organization_id
                and (lower(f.email) = v_email
                     or (v_digits is not null and regexp_replace(coalesce(f.phone, ''), '[^0-9]', '', 'g') = v_digits))) then
    raise exception 'this contact is already on a teacher''s file' using errcode = 'check_violation';
  end if;

  insert into chat.account (organization_id, subject, kind, status, is_active)
  values (v_actor.organization_id, v_email, 'teacher', 'provisioned', false)
  returning id into v_account;
  insert into chat.teacher (id, organization_id, account_id, name, is_active)
  values (p_id, v_actor.organization_id, v_account, v_name, true);
  insert into chat.teacher_file (teacher_id, organization_id, phone, email, joined_on, teaching_market, updated_by)
  values (p_id, v_actor.organization_id, v_phone, v_email, coalesce(p_joined_on, current_date), v_market, v_actor.id);
  if p_supervisor_id is not null then
    -- chat.guard_teacher_supervisor_assignment: a live primary supervisor of the Teachers department.
    insert into chat.teacher_supervisor_assignment (teacher_id, organization_id, supervisor_id, assigned_by, reason)
    values (p_id, v_actor.organization_id, p_supervisor_id, v_actor.id, v_reason);
  end if;

  -- The audit trail is read more widely than the Teacher File: no e-mail, no phone.
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'teacher.created', 'teacher', p_id, null,
          jsonb_build_object('accountId', v_account, 'supervisorId', p_supervisor_id, 'hasPhone', v_phone is not null,
                             'joinedOn', coalesce(p_joined_on, current_date), 'teachingMarket', v_market),
          v_reason);
  return p_id;
end;
$function$;

revoke all on function chat.create_teacher(uuid, text, text, text, date, text, uuid, text, uuid) from public;
