-- PD-91: "Mark as unread" (WhatsApp). One nullable timestamp on the viewer's own per-chat row: when this person marked the chat
-- unread. Personal by construction (the row is theirs), and cleared by their own next read or reply. Adds nothing else: no
-- receipts are touched (the sender's ticks never change), and no existing column or count changes meaning.
alter table chat.conversation_participant_state
  add column if not exists marked_unread_at timestamptz;
