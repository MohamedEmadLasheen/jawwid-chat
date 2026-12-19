-- Rollback of 20261212120000_chat_group_photo.sql.
-- Drops the group photo column; stored group photos are lost (the uploaded objects stay in storage, unreferenced).
-- Run it ONLY after the API of this change is rolled back too.
alter table chat.conversation drop constraint if exists conversation_avatar_key_format;
alter table chat.conversation drop column if exists avatar_object_key;
