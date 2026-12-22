-- PD-89 (owner, 2026-12-22): a person covering a primary supervisor (a shift handover or a standing backup link) sees EVERYTHING
-- the primary sees and answers as the primary: her chats with teachers, with parents AND with other staff. Before this a
-- handover substitute reached only the primary's parent chats and teacher chats, never a staff-to-staff chat.

-- 1. A handover substitute reaches every private chat the primary is a live member of (the super admin's chats stay private:
--    chat.staff_conversation_access refuses them before this is asked).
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
          or (c.type = 'direct' and exists (
                select 1 from chat.conversation_member cm
                 where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                   and cm.actor_kind = 'staff' and cm.left_at is null)))
   order by h.created_at limit 1
$$;

-- 2. The name a handover substitute is shown under is the primary's in every chat she holds (a private chat too).
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid
language sql
stable
as $$
  select chat.handover_primary(p_substitute, p_conversation, p_at)
$$;
