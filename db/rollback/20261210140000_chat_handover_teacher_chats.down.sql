-- Rollback of 20261210140000_chat_handover_teacher_chats: a handover goes back to covering groups and parent chats only.
create or replace function chat.handover_primary(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select h.primary_staff_id
    from chat.shift_handover h
    join chat.staff s on s.id = h.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
    join chat.staff p on p.id = h.primary_staff_id and p.is_active and p.left_at is null
    join chat.conversation c on c.id = p_conversation
   where h.substitute_staff_id = p_substitute and h.ended_at is null and h.created_at <= p_at
     and ((c.type in ('student_group', 'family_group') and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id)
          or (c.type = 'direct' and c.family_id is not null and exists (
                select 1 from chat.conversation_member cm
                 where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                   and cm.actor_kind = 'staff' and cm.left_at is null)))
   order by h.created_at limit 1
$$;
revoke all on function chat.handover_primary(uuid, uuid, timestamptz) from public;

create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select chat.handover_primary(p_substitute, p_conversation, p_at)
$$;
revoke all on function chat.active_substitution(uuid, uuid, timestamptz) from public;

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
            where h.substitute_staff_id = p_staff and h.ended_at is null)
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;
