-- =============================================================================
-- Operations and Sales: every teacher, a teacher's file (never its pay), adding a teacher,
-- and recording and excusing lateness and absences for any teacher.
-- Owner 2026-12-17. Rollback: db/rollback/20261217100000_chat_ops_sales_teacher_directory.down.sql.
--
--   1. chat.is_teacher_records_clerk(staff, org): an active manager (role manager) or member (admin /
--      coverage) of an Operations or a Sales department of the organization -- the role re-checked, as every
--      department rule here does, so a stale row grants nothing. The super admin is not one.
--   2. The key teacher_attendance.excuse, and the bundles: teacher_files.view, teachers.create and
--      teacher_attendance.excuse for Operations and Sales (managers and supervisors). The API holds the file's
--      reads to `recordsReader` (no pay, no evaluations, no edit) -- teacher_files.view alone never opens them.
--   3. The guards: chat.guard_teacher_violation (a clerk records an absence and a lateness for any teacher and
--      excuses -- only excuses -- an open lateness or absence), chat.create_teacher and
--      chat.may_issue_teacher_first_login (a clerk adds a teacher and issues its first sign-in code in the same
--      transaction, as a Teachers member does; they never see the code).
--
-- Nothing else widens: not the ladder (a deduction or a suspension), not a complaint's resolution, not the
-- file's edit or payroll, not the moderation queue.
-- =============================================================================

create function chat.is_teacher_records_clerk(p_staff uuid, p_org uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select p_staff is not null and exists (
    select 1
      from chat.staff s
     where s.id = p_staff and s.organization_id = p_org and s.is_active and s.left_at is null
       and ((s.role = 'manager'
             and exists (select 1 from chat.department d
                          where d.manager_id = s.id and d.organization_id = p_org and d.kind in ('operations', 'sales')))
         or (s.role in ('admin', 'coverage')
             and exists (select 1 from chat.department_member m
                           join chat.department d on d.id = m.department_id
                          where m.staff_id = s.id and d.organization_id = p_org and d.kind in ('operations', 'sales')))));
$$;

comment on function chat.is_teacher_records_clerk(uuid, uuid) is
  'Owner 2026-12-17: an active manager or member of an Operations or Sales department of the organization (role re-checked). They record lateness and absences for, excuse, and add teachers.';

revoke all on function chat.is_teacher_records_clerk(uuid, uuid) from public;

select set_config('chat.pd040_catalogue_change', 'on', true);
-- BEGIN GENERATED opssales catalogue rows -- by test/unit/authorization/pd040-catalogue-seed.spec.ts; do not edit
insert into chat.permission (key, page, action, label_en, label_ar, risk, delegable, introduced_by) values
  ('teacher_attendance.excuse', 'teacher_attendance', 'excuse', 'Excuse a teacher''s lateness or absence', 'قبول عذر تأخير المعلم أو غيابه', 'pii', false, 'PD-52');

insert into chat.legacy_permission_bundle (tier, department_kind, permission_key) values
  ('manager', 'operations', 'teacher_attendance.excuse'),
  ('manager', 'operations', 'teacher_files.view'),
  ('manager', 'operations', 'teachers.create'),
  ('manager', 'sales', 'teacher_attendance.excuse'),
  ('manager', 'sales', 'teacher_files.view'),
  ('manager', 'sales', 'teachers.create'),
  ('supervisor', 'operations', 'teacher_attendance.excuse'),
  ('supervisor', 'operations', 'teacher_files.view'),
  ('supervisor', 'operations', 'teachers.create'),
  ('supervisor', 'sales', 'teacher_attendance.excuse'),
  ('supervisor', 'sales', 'teacher_files.view'),
  ('supervisor', 'sales', 'teachers.create');
-- END GENERATED opssales catalogue rows
select set_config('chat.pd040_catalogue_change', 'off', true);

-- chat.may_issue_teacher_first_login: 20261028170000's body, with the clerk branch.
create or replace function chat.may_issue_teacher_first_login(p_staff uuid, p_teacher uuid)
returns boolean
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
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
            -- Owner 2026-12-17: Operations and Sales issue the first sign-in code of a teacher they add, in the same transaction.
            or (chat.is_teacher_records_clerk(s.id, s.organization_id)
                and exists (select 1 from chat.audit_log l
                             where l.entity_id = t.id and l.actor_id = s.id
                               and l.action = 'teacher.created'
                               and l.xmin = (txid_current() % 4294967296)::text::xid)))
  );
$$;

revoke all on function chat.may_issue_teacher_first_login(uuid, uuid) from public;

-- chat.create_teacher: 20261207140100's body, with the clerk branch.
CREATE OR REPLACE FUNCTION chat.create_teacher(p_id uuid, p_name text, p_email text, p_phone text, p_joined_on date, p_teaching_market text, p_reason text, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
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
             or (v_actor.role in ('admin', 'coverage') and v_dept_role = 'member')
             -- Owner 2026-12-17: Operations and Sales add a teacher too (chat.is_teacher_records_clerk re-checks the role).
             or chat.is_teacher_records_clerk(v_actor.id, v_actor.organization_id)) then
    raise exception 'only the Teachers department or the super admin adds a teacher' using errcode = 'insufficient_privilege';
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
         and (p_joined_on is null or f.joined_on = p_joined_on)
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

  -- The audit trail is read more widely than the Teacher File: no e-mail, no phone.
  insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason)
  values (v_actor.id, 'teacher.created', 'teacher', p_id, null,
          jsonb_build_object('accountId', v_account, 'hasPhone', v_phone is not null,
                             'joinedOn', coalesce(p_joined_on, current_date), 'teachingMarket', v_market),
          v_reason);
  return p_id;
end;
$$;

revoke all on function chat.create_teacher(uuid, text, text, text, date, text, text, uuid) from public;

-- 20261031190000's violation guard, with the clerks' branches (owner 2026-12-17).
create or replace function chat.guard_teacher_violation()
returns trigger
language plpgsql
as $$
declare
  v_lesson    chat.lesson%rowtype;
  v_complaint chat.teacher_supervision_entry%rowtype;
begin
  if tg_op = 'DELETE' then
    raise exception 'a violation is never deleted; excuse it' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    if new.kind in ('absence', 'complaint') then
      if not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id) then
        raise exception 'a violation is its teacher''s, in their organization' using errcode = 'insufficient_privilege';
      end if;
      -- Owner 2026-12-17: an absence (never an upheld complaint) is also recorded by Operations and Sales, for any teacher.
      if not (chat.may_supervise_teacher(new.recorded_by, new.teacher_id, new.organization_id)
              or (new.kind = 'absence' and chat.is_teacher_records_clerk(new.recorded_by, new.organization_id))) then
        raise exception 'an absence or an upheld complaint is recorded by the Teachers department or the teacher''s Operations supervisor'
          using errcode = 'insufficient_privilege';
      end if;
      if new.kind = 'complaint' then
        -- Locked, as a void or a resolution of it locks it (PD-52, review of #374).
        select * into v_complaint from chat.teacher_supervision_entry where id = new.complaint_entry_id for update;
        if v_complaint.id is null or v_complaint.kind <> 'complaint' or v_complaint.teacher_id <> new.teacher_id then
          raise exception 'an upheld complaint is a complaint about the same teacher' using errcode = 'foreign_key_violation';
        end if;
        -- PD-52: a complaint entered by mistake is never upheld, nor counted on the ladder.
        if exists (select 1 from chat.teacher_supervision_entry x where x.refers_to = v_complaint.id and x.kind = 'entry_void') then
          raise exception 'a voided complaint is not upheld' using errcode = 'check_violation';
        end if;
        -- It counts in the month the complaint was made.
        new.occurred_at := v_complaint.created_at;
      elsif new.occurred_at > now() then
        raise exception 'an absence is recorded once it has happened' using errcode = 'check_violation';
      end if;
      if new.decision is not null then
        raise exception 'a violation is recorded undecided' using errcode = 'check_violation';
      end if;
      new.month := chat.academy_month(new.occurred_at);
      new.recorded_at := now();
      return new;
    end if;

    select * into v_lesson from chat.lesson where id = new.lesson_id;
    if v_lesson.organization_id is distinct from new.organization_id or v_lesson.teacher_id is distinct from new.teacher_id then
      raise exception 'a violation is the lesson''s own teacher''s, in its organization'
        using errcode = 'insufficient_privilege';
    end if;
    if new.kind = 'late' then
      if v_lesson.outcome is distinct from 'held' then
        raise exception 'lateness is recorded on a lesson that was held' using errcode = 'check_violation';
      end if;
      -- PD-52: Sales records lateness on a trial it reads (chat.may_record_teacher_row).
      -- Owner 2026-12-17: Operations and Sales record lateness on any teacher's held lesson (chat.is_teacher_records_clerk).
      if not (chat.may_supervise_learner_row(new.recorded_by, new.teacher_id, v_lesson.learner_id, new.organization_id)
              or chat.is_teacher_records_clerk(new.recorded_by, new.organization_id)
              or (v_lesson.learner_id is null and v_lesson.prospect_id is not null
                  and chat.may_record_teacher_row(new.recorded_by, new.teacher_id, null, v_lesson.prospect_id, new.organization_id))) then
        raise exception 'lateness is recorded by the Teachers department or the Operations supervisor of the lesson''s child' using errcode = 'insufficient_privilege';
      end if;
    elsif v_lesson.outcome is distinct from new.kind then
      raise exception 'a % violation needs a lesson closed as %', new.kind, new.kind using errcode = 'check_violation';
    end if;
    if new.decision is not null then
      raise exception 'a violation is recorded undecided' using errcode = 'check_violation';
    end if;
    new.occurred_at := v_lesson.starts_at;
    new.month := chat.academy_month(v_lesson.starts_at);
    new.recorded_at := now();
    return new;
  end if;

  -- UPDATE: the decision is written once, and nothing else moves.
  if old.decision is not null then
    raise exception 'a violation is decided once' using errcode = 'check_violation';
  end if;
  if (new.id, new.organization_id, new.teacher_id, new.lesson_id, new.kind, new.occurred_at, new.month,
      new.late_minutes, new.recorded_by, new.recorded_at, new.note, new.complaint_entry_id)
     is distinct from
     (old.id, old.organization_id, old.teacher_id, old.lesson_id, old.kind, old.occurred_at, old.month,
      old.late_minutes, old.recorded_by, old.recorded_at, old.note, old.complaint_entry_id) then
    raise exception 'only the decision on a violation may be written' using errcode = 'check_violation';
  end if;
  if new.decision is not null then
    -- Owner 2026-12-17: Operations and Sales excuse a lateness or an absence of any teacher -- that decision only.
    if not (chat.may_supervise_teacher(new.decided_by, new.teacher_id, new.organization_id)
            or (new.decision = 'excused' and new.kind <> 'complaint'
                and chat.is_teacher_records_clerk(new.decided_by, new.organization_id))) then
      raise exception 'a violation is decided by the teacher''s own Teachers department or Operations supervisor'
        using errcode = 'insufficient_privilege';
    end if;
    if new.suspension_id is not null and not exists (
      select 1 from chat.teacher_suspension s
       where s.id = new.suspension_id and s.teacher_id = new.teacher_id
         and s.kind = case new.decision when 'temporary_suspension' then 'temporary' else 'permanent' end
    ) then
      raise exception 'a suspension decision names that teacher''s suspension of the same kind'
        using errcode = 'check_violation';
    end if;
    new.decided_at := now();
  end if;
  return new;
end;
$$;

