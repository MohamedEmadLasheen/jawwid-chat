-- PD-94 Group lessons, part: the group chat (conversation type 'class_group').
--
-- One chat per lesson group: its teacher, the parents of the families of its LIVE students, its ONE responsible supervisor
-- (chat.lesson_group.supervisor_id, as admin) and, as in every chat, management through chat.staff_conversation_standing.
-- 'class_group' was already allowed by conversation_type_check and BR-1 already covers it; nothing created it until now.
--
--   * chat.conversation.lesson_group_id: the group the chat belongs to (that type only, never changed). SQL shape CHECK and one
--     live chat per group.
--   * chat.guard_class_group_member: a contact must belong to a family with a live student in the group; the teacher is the
--     group's teacher; staff are active staff of the organization.
--   * chat.assert_conversation_family_scope: a class_group has NO family_id (it spans families). The function demanded one from
--     every conversation holding a contact; it now exempts this type (the foreign-contact rule already did).
--   * chat.conversation_responsible_supervisor, chat.handover_primary, chat.staff_conversation_standing and
--     chat.staff_visible_conversation_ids: one more branch each, through the STORED supervisor. chat.staff_conversation_access
--     composes standing + seats + handover, so it needs no change.
-- Rollback: db/rollback/20261228200002_chat_lesson_group_chat.down.sql.

-- ---------------------------------------------------------------------------
-- 1. The link, the shape, one chat per group
-- ---------------------------------------------------------------------------
alter table chat.conversation add column lesson_group_id uuid references chat.lesson_group (id);
comment on column chat.conversation.lesson_group_id is
  'PD-94: the lesson group a class_group chat belongs to. Set for that type only, never changed.';

-- A chat that belongs to a lesson group is a class_group with no family, learner, department or teacher of its own.
-- A class_group without a lesson group stays allowed (the type predates groups; nothing else changes for it).
alter table chat.conversation add constraint conversation_class_group_shape
  check (lesson_group_id is null
         or (type = 'class_group'
             and family_id is null and learner_id is null and direct_key is null and department_id is null
             and supervised_teacher_id is null and trial_teacher_id is null));

create unique index conversation_one_class_group_per_lesson_group
  on chat.conversation (lesson_group_id)
  where lesson_group_id is not null and archived_at is null;

create or replace function chat.guard_class_group_conversation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.lesson_group_id is distinct from old.lesson_group_id then
    raise exception 'a group chat belongs to one lesson group, for good' using errcode = 'check_violation';
  end if;
  if new.lesson_group_id is not null and not exists (
    select 1 from chat.lesson_group g where g.id = new.lesson_group_id and g.organization_id = new.organization_id
  ) then
    raise exception 'a group chat belongs to its lesson group''s organization' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger conversation_class_group_coherent
  before insert or update of lesson_group_id, organization_id on chat.conversation
  for each row execute function chat.guard_class_group_conversation();

-- ---------------------------------------------------------------------------
-- 2. Who may be a member, at the row
-- ---------------------------------------------------------------------------
create or replace function chat.guard_class_group_member()
returns trigger
language plpgsql
as $$
declare
  v_conv  record;
  v_group record;
begin
  if new.left_at is not null then
    return new;
  end if;
  select id, type, organization_id, lesson_group_id into v_conv from chat.conversation where id = new.conversation_id;
  -- Only a chat that belongs to a lesson group is guarded here; a class_group without one keeps its older rules (BR-1).
  if v_conv.type is distinct from 'class_group' or v_conv.lesson_group_id is null then
    return new;
  end if;
  select id, teacher_id into v_group from chat.lesson_group where id = v_conv.lesson_group_id;
  if new.actor_kind = 'contact' then
    if new.member_role <> 'parent' or not exists (
         select 1
           from chat.contact ct
           join chat.learner l on l.family_id = ct.family_id and l.purged_at is null
           join chat.lesson_group_member gm on gm.learner_id = l.id and gm.group_id = v_group.id and gm.left_on is null
          where ct.id = new.actor_id and ct.organization_id = v_conv.organization_id) then
      raise exception 'a group chat admits only a parent of a family with a live student in the group'
        using errcode = 'check_violation';
    end if;
  elsif new.actor_kind = 'teacher' then
    if new.member_role <> 'teacher' or new.actor_id <> v_group.teacher_id then
      raise exception 'a group chat admits only the group''s own teacher' using errcode = 'check_violation';
    end if;
  elsif new.actor_kind = 'staff' then
    if new.member_role not in ('admin', 'observer') or not exists (
         select 1 from chat.staff s
          where s.id = new.actor_id and s.organization_id = v_conv.organization_id and s.is_active and s.left_at is null) then
      raise exception 'a group chat admits only active staff of its organization' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger conversation_member_class_group_eligible
  before insert or update of actor_id, actor_kind, member_role, left_at on chat.conversation_member
  for each row execute function chat.guard_class_group_member();

-- ---------------------------------------------------------------------------
-- 3. A class_group spans families: no family_id is demanded of it (body of 20260905094000 plus the exemption)
-- ---------------------------------------------------------------------------
create or replace function chat.assert_conversation_family_scope(p_conversation_id uuid)
returns void
language plpgsql
as $$
declare
  v_type            text;
  v_lesson_group    uuid;
  v_family_id       uuid;
  v_contact_count   integer;
  v_foreign_contact integer;
begin
  select type, family_id, lesson_group_id into v_type, v_family_id, v_lesson_group
    from chat.conversation where id = p_conversation_id;
  if not found then
    return;
  end if;

  select count(*) into v_contact_count
    from chat.conversation_member m
   where m.conversation_id = p_conversation_id
     and m.actor_kind = 'contact'
     and m.left_at is null;

  if v_contact_count = 0 then
    return;   -- staff-only or teacher<->admin: no family scope required (C-2)
  end if;

  -- PD-94: a lesson group's chat spans the families of its students; it carries no family_id by design.
  if v_type = 'class_group' and v_lesson_group is not null then
    return;
  end if;

  if v_family_id is null then
    raise exception
      'conversation % has family contacts but no family_id; a customer-facing conversation must be family-scoped (PRD §6)',
      p_conversation_id
      using errcode = 'check_violation';
  end if;

  select count(*) into v_foreign_contact
    from chat.conversation_member m
    join chat.contact ct on ct.id = m.actor_id
   where m.conversation_id = p_conversation_id
     and m.actor_kind = 'contact'
     and m.left_at is null
     and ct.family_id is distinct from v_family_id;

  if v_foreign_contact > 0 and v_type <> 'class_group' then
    raise exception
      'conversation % contains a contact from another family; only class_group may span families (PRD §7.3)',
      p_conversation_id
      using errcode = 'check_violation';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3b. A parent's message in a lesson group's chat (body of 20260905094000, plus the class_group rule)
-- ---------------------------------------------------------------------------
-- A contact author belongs to the conversation's family; in a class_group, which has none, to a family the chat admits:
-- the author must be a live member of it.
create or replace function chat.assert_message_author_exists()
returns trigger
language plpgsql
as $$
begin
  if new.author_type = 'staff'
     and not exists (select 1 from chat.staff s where s.id = new.author_id) then
    raise exception 'message author % is not a staff member', new.author_id
      using errcode = 'foreign_key_violation';
  elsif new.author_type = 'contact'
     and not exists (
       select 1
         from chat.contact c
         join chat.conversation cv on cv.id = new.conversation_id
        where c.id = new.author_id
          and ((cv.family_id is not null and c.family_id = cv.family_id)
               or (cv.type = 'class_group'
                   and exists (select 1 from chat.conversation_member m
                                where m.conversation_id = cv.id and m.actor_id = c.id and m.actor_kind = 'contact')))) then
    raise exception
      'message author % is not a contact on this conversation''s family', new.author_id
      using errcode = 'foreign_key_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The responsible supervisor, and what a handover substitute holds
-- ---------------------------------------------------------------------------
-- Body of 20261015120000, plus the lesson group's STORED supervisor for a class_group.
create or replace function chat.conversation_responsible_supervisor(p_conversation uuid)
returns uuid
language sql
stable
as $$
  select coalesce(
    (select ls.supervisor_id
       from chat.conversation c
       join chat.learner_supervision ls
         on (c.type = 'student_group' and ls.learner_id = c.learner_id)
         or (c.type = 'family_group' and ls.learner_id in (
               select cl.learner_id from chat.conversation_learner cl where cl.conversation_id = c.id))
      where c.id = p_conversation
      limit 1),
    (select g.supervisor_id
       from chat.conversation c
       join chat.lesson_group g on g.id = c.lesson_group_id
      where c.id = p_conversation and c.type = 'class_group'))
$$;
revoke all on function chat.conversation_responsible_supervisor(uuid) from public;

-- Body of 20261226140000, plus class_group in the group types.
create or replace function chat.handover_primary(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid
language sql
stable
as $$
  select h.primary_staff_id
    from chat.shift_handover h
    join chat.staff s on s.id = h.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
    join chat.staff p on p.id = h.primary_staff_id and p.is_active and p.left_at is null
    join chat.conversation c on c.id = p_conversation
   where h.substitute_staff_id = p_substitute and h.ended_at is null and h.created_at <= p_at
     and ((c.type in ('student_group', 'family_group', 'class_group') and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id)
          or (c.type = 'direct' and exists (
                select 1 from chat.conversation_member cm
                 where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                   and cm.actor_kind = 'staff' and cm.left_at is null)))
   order by h.created_at limit 1
$$;
revoke all on function chat.handover_primary(uuid, uuid, timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 5. The PD-8 decision and the chat list: one more branch each (bodies of 20261027100000 and 20261210140000)
-- ---------------------------------------------------------------------------
create or replace function chat.staff_conversation_standing(
  p_staff        uuid,
  p_conversation uuid,
  p_at           timestamptz default now()
) returns text
language plpgsql
stable
as $$
declare
  s      record;
  c      record;
  v      text;
  m      record;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return null; end if;

  select id, type, family_id, learner_id, organization_id, supervised_teacher_id, trial_teacher_id, department_id, lesson_group_id into c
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

  -- PD-94: a lesson group's chat is run by the group's ONE responsible supervisor (chat.lesson_group.supervisor_id), whoever
  -- supervises the individual students. Standing follows the STORED supervisor, never a member row.
  if c.type = 'class_group' and c.lesson_group_id is not null then
    select x.basis into v from (
      select chat.staff_acts_for(p_staff, g.supervisor_id, p_at) as basis
        from chat.lesson_group g
       where g.id = c.lesson_group_id
    ) x
    where x.basis is not null
    limit 1;
    return case v when 'self' then 'responsible' else v end;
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

create or replace function chat.staff_visible_conversation_ids(p_staff uuid, p_at timestamptz default now())
returns setof uuid
language plpgsql
stable
as $$
declare
  s record;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return; end if;
  if s.role = 'super_admin' then
    return query select c.id from chat.conversation c where c.organization_id = s.organization_id;
    return;
  end if;
  return query
    with principals as (select chat.staff_principals(p_staff, p_at) as id),
         learners as (
           select ls.learner_id from chat.learner_supervision ls
            where ls.supervisor_id in (select id from principals)),
         candidates as (
           select c.id from chat.conversation c
            where c.type = 'student_group' and c.learner_id in (select learner_id from learners)
           union
           select cl.conversation_id from chat.conversation_learner cl
            where cl.learner_id in (select learner_id from learners)
           union
           select cm.conversation_id from chat.conversation_member cm
            where cm.left_at is null and cm.actor_kind = 'staff'
              and cm.actor_id in (select id from principals)
              and not exists (select 1 from chat.conversation_seat st
                               where st.member_id = cm.id and st.left_at is null)
           union
           select c.id from chat.conversation c
            where c.type = 'teacher_supervision' and c.organization_id = s.organization_id
              and chat.teachers_department_role(p_staff) is not null
           union
           select c.id from chat.conversation c
            where c.type = 'trial_group' and c.organization_id = s.organization_id
              and (chat.trial_desk_role(p_staff) is not null
                   or chat.teachers_department_role(p_staff) is not null)
           union
           select c.id from chat.conversation c
            where c.type = 'department_room' and c.organization_id = s.organization_id
              and chat.department_room_party(p_staff, c.department_id)
           union
           select st.conversation_id from chat.conversation_seat st
            where st.staff_id = p_staff and st.left_at is null
           union
           -- PD-94: the lesson groups whose responsible supervisor she is (or stands in for).
           select c.id from chat.conversation c
             join chat.lesson_group g on g.id = c.lesson_group_id
            where c.type = 'class_group' and g.supervisor_id in (select id from principals)
           union
           -- ... and a shift handover's lesson groups.
           select c.id from chat.conversation c
             join chat.lesson_group g on g.id = c.lesson_group_id
             join chat.shift_handover h on h.primary_staff_id = g.supervisor_id
            where c.type = 'class_group' and h.substitute_staff_id = p_staff and h.ended_at is null
           union
           -- Shift handover: every group the primary runs ...
           select c.id from chat.conversation c
            where c.type = 'student_group' and c.learner_id in (
              select ls.learner_id from chat.learner_supervision ls
                join chat.shift_handover h on h.primary_staff_id = ls.supervisor_id
               where h.substitute_staff_id = p_staff and h.ended_at is null)
           union
           select cl.conversation_id from chat.conversation_learner cl
            where cl.learner_id in (
              select ls.learner_id from chat.learner_supervision ls
                join chat.shift_handover h on h.primary_staff_id = ls.supervisor_id
               where h.substitute_staff_id = p_staff and h.ended_at is null)
           union
           -- ... and the primary's own private conversations with parents.
           select cm.conversation_id from chat.shift_handover h
             join chat.conversation_member cm on cm.actor_id = h.primary_staff_id and cm.actor_kind = 'staff' and cm.left_at is null
             join chat.conversation c on c.id = cm.conversation_id and c.type = 'direct' and c.family_id is not null
            where h.substitute_staff_id = p_staff and h.ended_at is null
           union
           -- ... and her private chats with teachers (owner, 2026-12-10).
           select cm.conversation_id from chat.shift_handover h
             join chat.conversation_member cm on cm.actor_id = h.primary_staff_id and cm.actor_kind = 'staff' and cm.left_at is null
             join chat.conversation c on c.id = cm.conversation_id and c.type = 'direct' and c.family_id is null
            where h.substitute_staff_id = p_staff and h.ended_at is null
              and exists (select 1 from chat.conversation_member t
                           where t.conversation_id = c.id and t.actor_kind = 'teacher' and t.left_at is null))
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;

revoke all on function chat.staff_conversation_standing(uuid, uuid, timestamptz) from public;
revoke all on function chat.staff_visible_conversation_ids(uuid, timestamptz) from public;
