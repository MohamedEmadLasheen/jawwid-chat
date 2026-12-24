-- =============================================================================
-- Stickers, optional sound (PD-90, PR 4). Additive. The library stays silent; only a sticker made in create-your-own may carry one
-- short recording, stored beside its picture and copied with it (sent, saved), and removed with it (a moderated delete).
-- Rollback: db/rollback/20261227110000_chat_sticker_sound.down.sql.
-- =============================================================================
alter table chat.sticker add column if not exists sound_object_key text;
alter table chat.sticker add column if not exists sound_mime_type text;
alter table chat.sticker add column if not exists sound_byte_size integer check (sound_byte_size is null or sound_byte_size > 0);
alter table chat.sticker add column if not exists sound_duration_ms integer check (sound_duration_ms is null or sound_duration_ms >= 0);
alter table chat.sticker drop constraint if exists sticker_sound_whole;
alter table chat.sticker add constraint sticker_sound_whole check (
  (sound_object_key is null and sound_mime_type is null and sound_byte_size is null)
  or (sound_object_key is not null and sound_mime_type is not null and sound_byte_size is not null and kind = 'user')
);
create unique index if not exists sticker_sound_object_key_idx on chat.sticker (sound_object_key) where sound_object_key is not null;
