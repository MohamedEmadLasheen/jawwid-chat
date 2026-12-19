-- A group's own photo (owner, 2026-12-12).
--   * chat.conversation.avatar_object_key -- nullable. NULL means the group has no photo of its own, and shows the photo of
--     the one child it is about (derived at read time, as before). No backfill: every group that exists now, and every group
--     created later, starts NULL and works.
-- THE FORMAT, as for every other avatar column (20261014130000): avatars/conversation/<id of this row>/<uuid>, enforced by a CHECK
-- so a key lifted from one group cannot be pointed at another. Written only by the API (AvatarService), which decides who may.
-- Forward-only. Rollback: db/rollback/20261212120000_chat_group_photo.down.sql (run it only after the API of this change is rolled back).
do $pre$
begin
  if to_regclass('chat.conversation') is null then
    raise exception 'group photo precondition failed: chat.conversation missing';
  end if;
end
$pre$;

alter table chat.conversation add column if not exists avatar_object_key text;

comment on column chat.conversation.avatar_object_key is
  'A group''s own photo: avatars/conversation/<this id>/<uuid>. NULL: the group shows its one child''s photo, if any. Set by supervision or a teacher through the API only.';

alter table chat.conversation drop constraint if exists conversation_avatar_key_format;
alter table chat.conversation add constraint conversation_avatar_key_format
  check (avatar_object_key is null
         or avatar_object_key ~ ('^avatars/conversation/' || id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));

do $assert$
begin
  if not exists (select 1 from pg_attribute where attrelid = 'chat.conversation'::regclass and attname = 'avatar_object_key' and not attisdropped) then
    raise exception 'chat.conversation.avatar_object_key was not created';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'chat.conversation'::regclass and conname = 'conversation_avatar_key_format' and convalidated) then
    raise exception 'chat.conversation lacks a validated avatar key format constraint';
  end if;
end
$assert$;
