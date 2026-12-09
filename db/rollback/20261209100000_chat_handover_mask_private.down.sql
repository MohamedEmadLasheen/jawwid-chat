-- Rollback of 20261209100000_chat_handover_mask_private.sql: the mask is groups only again (20261208150000 body).
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select h.primary_staff_id
    from chat.shift_handover h
    join chat.staff s on s.id = h.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
    join chat.staff p on p.id = h.primary_staff_id and p.is_active and p.left_at is null
    join chat.conversation c on c.id = p_conversation and c.type in ('student_group', 'family_group')
   where h.substitute_staff_id = p_substitute and h.ended_at is null and h.created_at <= p_at
     and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id
   order by h.created_at limit 1
$$;
