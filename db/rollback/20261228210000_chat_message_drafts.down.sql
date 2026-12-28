-- Rollback of 20261228210000_chat_message_drafts.sql. Unsent drafts are lost (they are never messages).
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
create or replace function chat._purge_polymorphic_ignored()
returns table (child text, col text)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select * from (values
    ('appreciation_certificate', 'request_key'), ('audit_log', 'actor_id'), ('audit_log', 'entity_id'),
    ('audit_log', 'impersonation_id'), ('call', 'initiator_id'), ('config', 'updated_by'),
    ('content_report', 'subject_id'), ('conversation_seat', 'source_id'), ('event_log', 'actor_id'),
    ('family_instalment', 'plan_id'),
    ('learner_access', 'overdue_instalment_id'), ('learner_access_event', 'overdue_instalment_id'),
    ('learner_reward_event', 'client_event_id'), ('learner_subscription', 'payment_id'),
    ('learner_subscription', 'plan_ref'), ('learner_subscription', 'request_id'),
    ('legal_document_version', 'created_by'), ('lesson', 'created_by'), ('lesson', 'outcome_by'),
    ('lesson_report', 'entered_by'), ('lesson_report_revision', 'by_id'), ('lesson_ruling', 'opened_by'),
    ('material_open', 'opened_by'), ('memorization_mark', 'by_id'), ('message', 'deleted_by'),
    ('message_approval', 'requested_by'), ('message_mention', 'mentioned_by'),
    ('message_mention', 'resolved_by'), ('message_pin', 'pinned_by'), ('message_revision', 'edited_by'),
    ('notification_item', 'owner_id'), ('package_event', 'subscription_id'),
    ('principal_revocation', 'account_id'), ('principal_revocation', 'principal_id'),
    ('principal_revocation', 'requested_by'), ('push_attempt', 'call_id'), ('quick_reply', 'created_by'),
    ('quick_reply', 'updated_by'), ('report_correction_request', 'resolved_by'),
    ('schedule_change_request', 'requested_by'), ('scheduled_call', 'cancelled_by'),
    ('scheduled_call', 'created_by'), ('story_audience', 'ref_id'), ('supervision_case', 'subject_id'),
    ('supervisor_cover_line', 'message_id'), ('teacher_leave_request', 'ended_by'),
    ('apology_request', 'requested_by'), ('whiteboard_access_log', 'viewer_id'),
    ('whiteboard_asset', 'claim_token'), ('work_task', 'closed_by'), ('work_task', 'source_id'),
    ('work_task_event', 'actor_id'), ('work_task_event', 'from_assignee'), ('work_task_event', 'to_assignee'),
    ('work_task_package_episode', 'subscription_id'),
    ('money_in_posting', 'ref_id'),
    -- PD-92: a teacher application is a hiring record. Who acted on it, who wrote a saved text and the planned teacher id
    -- are history of the application, not personal data of an account: a purge of that account never follows them.
    ('teacher_application', 'planned_teacher_id'), ('teacher_application_event', 'actor_id'),
    ('teacher_application_message', 'created_by'), ('teacher_application_text', 'updated_by'),
    -- PD-79: a batch groups the rows of one length change; it names no account or person.
    -- PD-94: who recorded or noted an attendance line, and which payment request paid a group credit, are history of that
    -- group lesson, not personal data of an account: a purge never follows them.
    ('lesson_attendance', 'recorded_by'), ('lesson_attendance', 'noted_by'), ('lesson_group_credit', 'request_id'),
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;
