-- =============================================================================
-- Video stickers (PD-90, PR 5). Additive. A video sticker is a made sticker (create-your-own) that ALSO carries one short
-- silent-by-default clip (H.264 + AAC in MP4, at most 6 seconds, square, converted and stripped of every tag by the API).
-- The still picture stays the sticker's `object_key` (the poster, a WebP like every sticker), so every list, every older app and
-- every place that only knows pictures keeps working: an older app simply shows the still sticker.
--   chat.sticker.video_*            the clip, stored beside the picture (copied with it when sent or saved, removed with it)
--   chat.message_attachment.has_audio  whether a sent clip has a sound track (the app shows the sound mark only then); null elsewhere
-- Rollback: db/rollback/20261227120000_chat_sticker_video.down.sql.
-- =============================================================================
alter table chat.sticker add column if not exists video_object_key text;
alter table chat.sticker add column if not exists video_mime_type text;
alter table chat.sticker add column if not exists video_byte_size integer check (video_byte_size is null or video_byte_size > 0);
alter table chat.sticker add column if not exists video_duration_ms integer check (video_duration_ms is null or (video_duration_ms > 0 and video_duration_ms <= 6500));
alter table chat.sticker add column if not exists video_has_audio boolean;
alter table chat.sticker drop constraint if exists sticker_video_whole;
alter table chat.sticker add constraint sticker_video_whole check (
  (video_object_key is null and video_mime_type is null and video_byte_size is null and video_duration_ms is null and video_has_audio is null)
  or (video_object_key is not null and video_mime_type is not null and video_byte_size is not null and video_duration_ms is not null
      and video_has_audio is not null and kind = 'user' and sound_object_key is null)
);
create unique index if not exists sticker_video_object_key_idx on chat.sticker (video_object_key) where video_object_key is not null;

alter table chat.message_attachment add column if not exists has_audio boolean;
