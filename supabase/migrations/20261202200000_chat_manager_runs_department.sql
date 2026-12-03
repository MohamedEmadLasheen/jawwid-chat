-- A department manager runs the department with no super admin step (owner, 2026-12-02, the manager phase).
--
--   1. chat.create_staff_account also writes the reporting line, and a backfill gives every placed person who has none
--      a line to their department's live manager. The line is what lets a manager edit a team member's job title and
--      introduction (AuthorizationService.staffProfileAccess, relation 'team').
--   2. Tasks: a manager stands to the specialists of their department as well as its supervisors
--      (chat.work_task_standing, chat.work_task_unmanaged), so they can give them tasks and decide them.
--   3. A substitute may hold children. PD-8 let only a primary supervisor of Operations supervise a child; the owner's
--      handover rules (2026-12-02) hand a supervisor's book, whole or split, to a substitute for a while or for good,
--      so chat.guard_learner_supervision accepts both Operations positions. (A cover, PD-33, still lends a substitute
--      the whole book without moving it.)
--   4. Book handovers: a supervisor's whole book (children, with their groups, family chats, billing and tasks) handed
--      to one or two colleagues, for a while or for good, and taken back. The moves themselves are the existing PD-24
--      transfer (chat.learner_supervision); these two tables only remember WHAT was handed, to whom and until when.
-- Forward-only; the previous API keeps working (nothing it calls changes shape).

-- ---------------------------------------------------------------------------
-- 1. Reporting line at creation, and a backfill
-- ---------------------------------------------------------------------------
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

  -- A person placed in a department reports to its manager at once, so the manager may edit their job title and
  -- introduction and see them in their team (chat.staff_reporting_line; the trigger keeps the hierarchy).
  if p_department is not null and p_tier in ('specialist', 'admin', 'coverage') then
    insert into chat.staff_reporting_line (staff_id, organization_id, manager_id, assigned_by)
    select v_staff, v_actor.organization_id, d.manager_id, v_actor.id
      from chat.department d
      join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null
     where d.id = p_department
    on conflict (staff_id) do nothing;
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

insert into chat.staff_reporting_line (staff_id, organization_id, manager_id)
select s.id, s.organization_id, d.manager_id
  from chat.staff s
  join (
    select m.staff_id, m.department_id from chat.department_member m
    union
    select a.staff_id, a.department_id from chat.department_account a
  ) p on p.staff_id = s.id
  join chat.department d on d.id = p.department_id
  join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null and mg.role = 'manager'
 where s.role in ('specialist', 'admin', 'coverage') and s.is_active and s.left_at is null
   and s.id <> d.manager_id
on conflict (staff_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Tasks: a manager stands to their specialists too
-- ---------------------------------------------------------------------------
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
    or (p_staff is not null and exists (
      select 1 from chat.department_account da
        join chat.department d on d.id = da.department_id and d.organization_id = p_org and chat.is_core_department_kind(d.kind)
        join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null
       where da.staff_id = p_staff))
    or (p_teacher is not null and exists (
      select 1 from chat.department d
        join chat.staff mg on mg.id = d.manager_id and mg.is_active and mg.left_at is null
       where d.organization_id = p_org and d.kind = 'teachers'))
    or (p_creator is not null and exists (
      select 1 from chat.staff c
       where c.id = p_creator and c.organization_id = p_org and c.role = 'manager' and c.is_active and c.left_at is null))
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Book handovers
-- ---------------------------------------------------------------------------
create table chat.book_handover (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  from_staff_id   uuid not null references chat.staff (id),
  kind            text not null check (kind in ('temporary', 'permanent')),
  status          text not null default 'active' check (status in ('active', 'taken_back')),
  -- Who started it: the department's manager, the super admin, or the supervisor handing over their own work.
  started_by      uuid not null references chat.staff (id),
  started_at      timestamptz not null default now(),
  -- A temporary handover says when the book is due back; nothing moves by itself, the manager or the owner of
  -- the book takes it back.
  return_on       date,
  reason          text not null check (length(btrim(reason)) between 1 and 500),
  ended_by        uuid references chat.staff (id),
  ended_at        timestamptz,
  -- The manual tasks that went with the book, and to whom, so a take-back can return them.
  tasks_to_staff_id uuid references chat.staff (id),
  moved_task_ids  uuid[] not null default '{}',
  constraint book_handover_end_consistent check ((status = 'active') = (ended_at is null)),
  constraint book_handover_permanent_has_no_return check (kind = 'temporary' or (return_on is null and status = 'active'))
);
create index book_handover_from_idx on chat.book_handover (from_staff_id, status);
create index book_handover_org_idx on chat.book_handover (organization_id, status);

create table chat.book_handover_item (
  handover_id uuid not null references chat.book_handover (id) on delete cascade,
  learner_id  uuid not null references chat.learner (id) on delete cascade,
  to_staff_id uuid not null references chat.staff (id),
  primary key (handover_id, learner_id)
);
create index book_handover_item_to_idx on chat.book_handover_item (to_staff_id);

comment on table chat.book_handover is
  'A supervisor''s book handed to colleagues (children, their groups, chats, billing, tasks). The moves are PD-24 transfers; this row is the memory: what, to whom, until when, and the take-back. Every change is also in chat.audit_log.';

alter table chat.book_handover enable row level security;
alter table chat.book_handover_item enable row level security;
revoke all on chat.book_handover, chat.book_handover_item from public, anon, authenticated, chat_app;

-- ---------------------------------------------------------------------------
-- 4. A substitute may supervise children (both Operations positions)
-- ---------------------------------------------------------------------------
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
       and m.position in ('supervisor', 'backup_supervisor')
       and d.kind = 'operations'
  ) then
    raise exception 'a learner is supervised by a supervisor or substitute of the Operations department'
      using errcode = 'check_violation';
  end if;
  new.organization_id := v_learner_org;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. A supervisor's own book: hand it over, take it back
-- ---------------------------------------------------------------------------
-- A supervisor hands a child of their own book to a live supervisor or substitute of their own Operations department,
-- and takes it back from the colleague it was handed to (the handover is on record and still active). Nobody else's
-- book, never another department. The manager and the super admin keep their wider authority (is_operations_manager).
create function chat.may_hand_over_own_book(p_actor uuid, p_from uuid, p_to uuid, p_org uuid, p_learner uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select p_actor is not null and p_from is not null and p_to is not null and p_from <> p_to and (
    (p_actor = p_from and exists (
       select 1
         from chat.department_member a
         join chat.department d on d.id = a.department_id and d.kind = 'operations' and d.organization_id = p_org
         join chat.department_member b on b.department_id = d.id and b.staff_id = p_to
         join chat.staff t on t.id = p_to and t.is_active and t.left_at is null
        where a.staff_id = p_actor))
    or
    (p_actor = p_to and exists (
       select 1
         from chat.book_handover h
         join chat.book_handover_item i on i.handover_id = h.id
        where h.organization_id = p_org and h.status = 'active' and h.kind = 'temporary'
          and h.from_staff_id = p_actor and i.to_staff_id = p_from and i.learner_id = p_learner))
  );
$$;
revoke all on function chat.may_hand_over_own_book(uuid, uuid, uuid, uuid, uuid) from public;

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
