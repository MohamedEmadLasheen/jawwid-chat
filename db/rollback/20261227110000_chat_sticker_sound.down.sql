-- Rollback of 20261227110000_chat_sticker_sound. Run it only after the API of this change is rolled back.
-- Stickers keep their pictures; the recordings are dropped (their stored objects are left for the sweep).
drop index if exists chat.sticker_sound_object_key_idx;
alter table chat.sticker drop constraint if exists sticker_sound_whole;
alter table chat.sticker drop column if exists sound_duration_ms;
alter table chat.sticker drop column if exists sound_byte_size;
alter table chat.sticker drop column if exists sound_mime_type;
alter table chat.sticker drop column if exists sound_object_key;
