-- Staff groups (owner, 2026-12-17): WhatsApp-style staff-only group chats. Any conversation staff member can open one, name it and
-- add active staff and teachers; teachers and parents never create one, and a parent is never a member.
--
--   * conversation type 'staff_group' (no family, learner, department, teacher anchor or direct key).
--   * chat.conversation_member.is_group_admin: who may rename the group and add or remove members (the creator, and whoever the
--     group admin makes one later). Everyone who is a member may post. The super admin may manage any group.
--   * the member guard: a staff group admits only active staff and teachers of its own organization. Never a family contact.
--   * chat.staff_conversation_access: a staff group is open to its own live members and to the super admin, NOTHING else.
--     The ordinary rules would also open it to a member's backup, manager or handover substitute; a private group is not theirs.
--   * the feature is off by default: chat.config 'feature.staff_groups' = {"staff": [...]}, seeded with the super admin account
--     named 'Jawwid Management' (empty when there is none). Everyone else sees nothing of the feature.
-- Rollback: db/rollback/20261218100000_chat_staff_groups.down.sql.

alter table chat.conversation drop constraint conversation_type_check;
alter table chat.conversation add constraint conversation_type_check
  check (type in ('direct', 'student_group', 'class_group', 'official', 'family_group',
                  'teacher_supervision', 'trial_group', 'department_room', 'staff_group'));

alter table chat.conversation add constraint conversation_staff_group_shape
  check (type <> 'staff_group'
         or (family_id is null and learner_id is null and direct_key is null and department_id is null
             and supervised_teacher_id is null and trial_teacher_id is null));

alter table chat.conversation_member add column is_group_admin boolean not null default false;
comment on column chat.conversation_member.is_group_admin is
  'Staff groups: this member may rename the group and add or remove members. False everywhere else.';

create or replace function chat.guard_staff_group_member()
returns trigger
language plpgsql
as $$
declare
  v_conv record;
begin
  select id, type, organization_id into v_conv from chat.conversation where id = new.conversation_id;
  if v_conv.type is distinct from 'staff_group' then
    if new.is_group_admin then
      raise exception 'only a staff group has group admins' using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.left_at is not null then
    return new;
  end if;
  if new.actor_kind = 'staff' then
    if new.member_role <> 'admin' or not exists (
         select 1 from chat.staff s
          where s.id = new.actor_id and s.organization_id = v_conv.organization_id and s.is_active and s.left_at is null) then
      raise exception 'a staff group admits only active staff of its organization' using errcode = 'check_violation';
    end if;
  elsif new.actor_kind = 'teacher' then
    if new.member_role <> 'teacher' or new.is_group_admin or not exists (
         select 1 from chat.teacher t
          where t.id = new.actor_id and t.organization_id = v_conv.organization_id and t.is_active and t.left_at is null) then
      raise exception 'a staff group admits only active teachers of its organization, never as its admin' using errcode = 'check_violation';
    end if;
  else
    raise exception 'a staff group admits only staff and teachers, never a family contact' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger conversation_member_staff_group_eligible
  before insert or update of actor_id, actor_kind, member_role, left_at, is_group_admin on chat.conversation_member
  for each row execute function chat.guard_staff_group_member();

-- The access the whole staff scope funnels through (chat list, read, send, realtime). Verbatim from 20261208150000 except
-- the staff group branch at the top.
create or replace function chat.staff_conversation_access(
  p_staff        uuid,
  p_conversation uuid,
  p_at           timestamptz default now()
) returns text
language plpgsql
stable
as $$
declare
  v text;
  v_conv record;
  v_staff record;
begin
  select id, type, organization_id into v_conv from chat.conversation where id = p_conversation;
  if v_conv.type = 'staff_group' then
    select id, role, organization_id, (is_active and left_at is null) as live into v_staff from chat.staff where id = p_staff;
    if v_staff.id is null or not v_staff.live or v_staff.organization_id <> v_conv.organization_id then return null; end if;
    if v_staff.role = 'super_admin' then return 'super_admin'; end if;
    if exists (select 1 from chat.conversation_member m
                where m.conversation_id = v_conv.id and m.actor_id = p_staff and m.actor_kind = 'staff' and m.left_at is null) then
      return 'member';
    end if;
    return null;
  end if;

  v := chat.staff_conversation_standing(p_staff, p_conversation, p_at);
  if v is not null then return v; end if;

  if exists (
    select 1
      from chat.conversation_seat st
      join chat.seat_reason sr on sr.reason = st.reason and sr.grants_access
      join chat.staff s on s.id = st.staff_id
      join chat.conversation c on c.id = st.conversation_id
     where st.staff_id = p_staff and st.conversation_id = p_conversation and st.left_at is null
       and s.is_active and s.left_at is null and s.role in ('admin', 'coverage', 'manager')
       and c.organization_id = s.organization_id
       and chat.seat_eligible(st.id, p_at)
  ) then
    return 'seated';
  end if;

  if chat.handover_primary(p_staff, p_conversation, p_at) is not null then
    return 'handover';
  end if;
  return null;
end;
$$;

revoke all on function chat.guard_staff_group_member() from public;
revoke all on function chat.staff_conversation_access(uuid, uuid, timestamptz) from public;

insert into chat.config (key, value, scope, description)
select 'feature.staff_groups',
       jsonb_build_object('staff', coalesce(
         (select jsonb_agg(s.id) from chat.staff s where s.role = 'super_admin' and s.name = 'Jawwid Management' and s.is_active), '[]'::jsonb)),
       'global',
       'Staff groups. staff: the staff ids for whom the feature is on (create, list, read, post). Everyone else sees nothing of it.'
on conflict (key) do nothing;
