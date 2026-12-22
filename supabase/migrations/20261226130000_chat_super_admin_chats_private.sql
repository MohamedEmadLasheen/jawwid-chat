-- PD-89: a chat the super admin is a member of is the super admin's alone (owner, 2026-12-22).
-- (A PRIVATE chat: a direct. A group the super admin visits stays as it was.)
-- Nobody sees the super admin's private chats with staff but the super admin and the people IN the chat: not the other
-- person's department manager (who oversees his people), not a standing backup, not a shift-handover substitute, not a seat.
-- The super admin still sees everything. One wrapper in front of the existing access function, so every list, every open and
-- every write that asks "what access does this staff member have here?" gets the same answer.
alter function chat.staff_conversation_access(uuid, uuid, timestamptz) rename to staff_conversation_access_base;

create or replace function chat.staff_conversation_access(p_staff uuid, p_conversation uuid, p_at timestamptz default now())
returns text
language sql
stable
as $$
  select case
    when exists (select 1 from chat.staff v where v.id = p_staff and v.role = 'super_admin') then
      chat.staff_conversation_access_base(p_staff, p_conversation, p_at)
    when exists (
           select 1
             from chat.conversation_member sm
             join chat.staff sa on sa.id = sm.actor_id and sm.actor_kind = 'staff' and sa.role = 'super_admin'
             join chat.conversation cv on cv.id = sm.conversation_id and cv.type = 'direct'
            where sm.conversation_id = p_conversation and sm.left_at is null)
         and not exists (
           select 1 from chat.conversation_member me
            where me.conversation_id = p_conversation and me.actor_id = p_staff and me.actor_kind = 'staff' and me.left_at is null)
      then null
    else chat.staff_conversation_access_base(p_staff, p_conversation, p_at)
  end
$$;

revoke all on function chat.staff_conversation_access(uuid, uuid, timestamptz) from public;
revoke all on function chat.staff_conversation_access_base(uuid, uuid, timestamptz) from public;
