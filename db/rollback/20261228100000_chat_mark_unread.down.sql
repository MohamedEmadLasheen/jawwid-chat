-- Rollback of 20261228100000_chat_mark_unread.sql. Chats marked unread simply read as read again.
alter table chat.conversation_participant_state drop column if exists marked_unread_at;
