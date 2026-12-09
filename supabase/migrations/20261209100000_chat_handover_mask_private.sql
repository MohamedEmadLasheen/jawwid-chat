-- Shift handover, second correction (owner, 2026-12-09): the PARENT sees the primary supervisor's name on every message the
-- substitute writes -- in groups AND in the primary's private chats with parents. Everyone inside (the primary, the
-- operations manager, the super admin, the teacher of the chat) is told who really sent it (MessageDto.sentBy).
-- chat.active_substitution is the mask stamped on send (message.display_author_id); it now covers exactly what the
-- substitute holds, i.e. chat.handover_primary. Forward-only. Rollback: db/rollback/20261209100000_chat_handover_mask_private.down.sql.
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select chat.handover_primary(p_substitute, p_conversation, p_at)
$$;
revoke all on function chat.active_substitution(uuid, uuid, timestamptz) from public;
