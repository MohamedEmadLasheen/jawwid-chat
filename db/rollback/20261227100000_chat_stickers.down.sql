-- Rollback of 20261227100000_chat_stickers. Run it only after the API of this change is rolled back.
-- Stickers already sent stay as ordinary picture messages (the sticker marker is dropped; their picture attachment is untouched).
alter table chat.message drop column if exists sticker_id;
drop table if exists chat.sticker_usage;
drop table if exists chat.sticker_favourite;
drop table if exists chat.sticker;
drop table if exists chat.sticker_section;
drop table if exists chat.sticker_shape;
delete from chat.config where key = 'feature.stickers';
-- The purge list as 20261220200000_chat_contact_shield.sql left it.
create or replace function chat._purge_polymorphic_personal()
returns table (child regclass, col name)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select ('chat.' || t)::regclass, c::name from (values
    ('actor_time_zone', 'actor_id'), ('call_participant', 'actor_id'), ('call_ring_report', 'actor_id'),
    ('conversation_member', 'actor_id'), ('conversation_participant_state', 'actor_id'),
    ('device_token', 'actor_id'), ('message_hidden_for', 'actor_id'), ('message_reaction', 'actor_id'),
    ('message_receipt', 'actor_id'), ('message_star', 'actor_id'), ('notification', 'recipient_id'),
    ('notification_item', 'recipient_id'), ('notification_preference', 'actor_id'),
    ('notification_settings', 'actor_id'), ('quiet_hours', 'actor_id'), ('story_cta_click', 'actor_id'),
    ('story_recipient', 'actor_id'), ('story_view', 'actor_id'), ('actor_block', 'blocked_id'),
    ('actor_block', 'blocker_id'), ('content_report', 'reporter_id'), ('message', 'author_id'),
    ('message_mention', 'target_actor_id'),
    ('scheduled_message', 'author_id'),
    ('shield_hold', 'sender_id'), ('shield_detection', 'sender_id')
  ) v (t, c)
$$;
