-- Rollback of 20261228130000_chat_message_drafts.sql. Unsent drafts are lost (they are never messages).
-- Drafts' unsent media stays in storage until swept by hand; restore the purge list without message_draft.
drop table if exists chat.message_draft;
drop function if exists chat.guard_message_draft();
drop function if exists chat.queue_message_draft_media();
drop table if exists chat.draft_media_cleanup;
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
    ('shield_hold', 'sender_id'), ('shield_detection', 'sender_id'),
    ('sticker', 'owner_id'), ('sticker_favourite', 'actor_id'), ('sticker_usage', 'actor_id')
  ) v (t, c)
$$;
