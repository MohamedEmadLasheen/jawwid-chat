-- PD-61 (C): while a substitution is live, the substitute may read and answer the covered supervisor's EXISTING private
-- conversations with parents (family directs), under the supervisor's name -- never as a new conversation with the
-- parent. Replaces chat.active_substitution (access, the mask stamp and typing all read it) and
-- chat.staff_visible_conversation_ids (her chat list). Forward-only and idempotent.
-- Rollback: db/rollback/20261208100000_chat_substitute_covers_private_chats.down.sql.

create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  -- Only a supervisor-side substitute is ever masked: management speaks as itself.
  select x.main_staff_id from (
    -- 1. the group she covers
    select gs.main_staff_id, gs.starts_at
      from chat.group_substitution gs
      join chat.staff s on s.id = gs.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
     where gs.substitute_staff_id = p_substitute and gs.conversation_id = p_conversation
       and gs.ended_at is null and gs.starts_at <= p_at and p_at < gs.ends_at
    union all
    -- 2. the covered supervisor's own private conversation with a parent (the existing conversation, not a new one),
    --    for as long as ANY substitution of hers is live
    select gs.main_staff_id, gs.starts_at
      from chat.group_substitution gs
      join chat.staff s on s.id = gs.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
      join chat.conversation c on c.id = p_conversation and c.type = 'direct' and c.family_id is not null
      join chat.conversation_member cm on cm.conversation_id = c.id and cm.actor_id = gs.main_staff_id
                                      and cm.actor_kind = 'staff' and cm.left_at is null
     where gs.substitute_staff_id = p_substitute
       and gs.ended_at is null and gs.starts_at <= p_at and p_at < gs.ends_at
  ) x
  order by x.starts_at desc limit 1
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
           -- PD-61: a group this person is substituting in, while the window runs.
           select gs.conversation_id from chat.group_substitution gs
            where gs.substitute_staff_id = p_staff and gs.ended_at is null
              and gs.starts_at <= p_at and p_at < gs.ends_at
           union
           -- PD-61: the covered supervisor's own private conversations with parents, while the substitution is live.
           select cm.conversation_id from chat.group_substitution gs
             join chat.conversation_member cm on cm.actor_id = gs.main_staff_id and cm.actor_kind = 'staff' and cm.left_at is null
             join chat.conversation c on c.id = cm.conversation_id and c.type = 'direct' and c.family_id is not null
            where gs.substitute_staff_id = p_staff and gs.ended_at is null
              and gs.starts_at <= p_at and p_at < gs.ends_at)
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;
revoke all on function chat.staff_visible_conversation_ids(uuid, timestamptz) from public;
