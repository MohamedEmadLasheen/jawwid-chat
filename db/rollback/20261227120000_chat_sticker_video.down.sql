-- Rollback of 20261227120000_chat_sticker_video.sql. Video stickers become plain still stickers (their poster stays); the clips' bytes must be removed from storage by hand.
alter table chat.message_attachment drop column if exists has_audio;
drop index if exists chat.sticker_video_object_key_idx;
alter table chat.sticker drop constraint if exists sticker_video_whole;
alter table chat.sticker drop column if exists video_has_audio;
alter table chat.sticker drop column if exists video_duration_ms;
alter table chat.sticker drop column if exists video_byte_size;
alter table chat.sticker drop column if exists video_mime_type;
alter table chat.sticker drop column if exists video_object_key;
