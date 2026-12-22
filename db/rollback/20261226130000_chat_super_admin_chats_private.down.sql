-- Rollback of 20261226130000_chat_super_admin_chats_private: managers, backups and substitutes see those chats again.
drop function if exists chat.staff_conversation_access(uuid, uuid, timestamptz);
alter function chat.staff_conversation_access_base(uuid, uuid, timestamptz) rename to staff_conversation_access;
