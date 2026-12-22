-- Rollback of 20261226140000_chat_cover_sees_everything: the previous bodies.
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
     and ((c.type in ('student_group', 'family_group') and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id)
          or (c.type = 'direct' and c.family_id is not null and exists (
                select 1 from chat.conversation_member cm
                 where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                   and cm.actor_kind = 'staff' and cm.left_at is null))
          or (c.type = 'direct' and c.family_id is null
              and exists (select 1 from chat.conversation_member cm
                           where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                             and cm.actor_kind = 'staff' and cm.left_at is null)
              and exists (select 1 from chat.conversation_member t
                           where t.conversation_id = c.id and t.actor_kind = 'teacher' and t.left_at is null)))
   order by h.created_at limit 1
$$;
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid
language sql
stable
as $$
  select chat.handover_primary(p_substitute, p_conversation, p_at)
   where exists (select 1 from chat.conversation c
                  where c.id = p_conversation and (c.type <> 'direct' or c.family_id is not null))
$$;
