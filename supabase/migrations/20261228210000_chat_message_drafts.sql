-- PD-95 (2026-12-28) -- Message drafts (المسودة): what a person wrote in a chat and has not sent, kept on the SERVER so
-- it follows the account to every device, with no time limit, until it is sent or deleted.
--
-- A draft is never a message and never a grant. It is sent only when a person presses send (through the ordinary
-- MessageService.send, so every send rule applies at that moment). Who may SEE a draft is decided by the API on every read
-- and every realtime poke (see message-draft.service.ts); this table only holds the rows.
--
--   * One draft per person per chat (unique owner + conversation). A colleague editing a shared staff draft edits that row.
--   * rev counts saves: a save that was made from an older rev never overwrites newer text (the API merges, it never drops).
--   * attachments keeps the object keys (never sent to a client); a draft's unsent media is removed through
--     chat.draft_media_cleanup, which a trigger fills when a draft row goes away for any reason (deleted, chat removed,
--     account erased) unless it was sent.
--   * RLS on, no grant to any request role (as chat.scheduled_message).

create table chat.message_draft (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references chat.organization (id),
  conversation_id     uuid not null references chat.conversation (id) on delete cascade,
  owner_id            uuid not null,
  owner_kind          text not null check (owner_kind in ('staff', 'teacher', 'contact')),
  body                text check (body is null or length(body) <= 20000),
  visibility          text not null default 'customer' check (visibility in ('customer', 'internal')),
  reply_to_message_id uuid references chat.message (id) on delete set null,
  attachments         jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 10),
  mentions            jsonb check (mentions is null or jsonb_typeof(mentions) = 'array'),
  rev                 integer not null default 1 check (rev >= 1),
  status              text not null default 'idle' check (status in ('idle', 'sending', 'sent')),
  claimed_at          timestamptz,
  updated_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint message_draft_has_content
    check ((body is not null and length(btrim(body)) > 0) or jsonb_array_length(attachments) > 0),
  constraint message_draft_one_per_person unique (conversation_id, owner_id)
);

comment on table chat.message_draft is
  'PD-95: an unsent message, kept on the server for its writer (and, for staff, for colleagues who may open the chat). Never a message, never a grant.';

create index message_draft_owner_idx on chat.message_draft (owner_id, updated_at desc);

create or replace function chat.guard_message_draft()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from chat.conversation c
       where c.id = new.conversation_id and c.organization_id = new.organization_id
    ) then
      raise exception 'a draft is filed under its conversation''s organization' using errcode = 'insufficient_privilege';
    end if;
    new.rev := 1;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;
  -- UPDATE: who wrote it, and where, never move.
  if (new.id, new.organization_id, new.conversation_id, new.owner_id, new.owner_kind, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.conversation_id, old.owner_id, old.owner_kind, old.created_at) then
    raise exception 'a draft''s writer and chat never change' using errcode = 'check_violation';
  end if;
  if (new.body, new.attachments, new.reply_to_message_id, new.visibility, new.mentions)
     is distinct from (old.body, old.attachments, old.reply_to_message_id, old.visibility, old.mentions) then
    new.rev := old.rev + 1;
  else
    new.rev := old.rev;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger message_draft_is_coherent
  before insert or update on chat.message_draft
  for each row execute function chat.guard_message_draft();

-- ---------------------------------------------------------------------------
-- Unsent media. Every object key of a draft that goes away without being sent is queued here; the worker deletes the
-- object, then the row. A sent draft is marked 'sent' just before it is removed (its objects now belong to the message).
-- ---------------------------------------------------------------------------
create table chat.draft_media_cleanup (
  object_key text primary key,
  queued_at  timestamptz not null default now()
);
alter table chat.draft_media_cleanup enable row level security;
revoke all on chat.draft_media_cleanup from public, anon, authenticated, chat_app;

create or replace function chat.queue_message_draft_media()
returns trigger
language plpgsql
as $$
declare
  a jsonb;
begin
  if tg_op = 'DELETE' then
    -- A sent draft's media now belongs to the message.
    if old.status = 'sent' then
      return old;
    end if;
    for a in select * from jsonb_array_elements(old.attachments) loop
      if a ->> 'objectKey' is not null then
        insert into chat.draft_media_cleanup (object_key) values (a ->> 'objectKey') on conflict do nothing;
      end if;
      if a ->> 'thumbnailObjectKey' is not null then
        insert into chat.draft_media_cleanup (object_key) values (a ->> 'thumbnailObjectKey') on conflict do nothing;
      end if;
    end loop;
    return old;
  end if;
  -- UPDATE: an attachment that is no longer in the draft.
  for a in select * from jsonb_array_elements(old.attachments) loop
    if not (new.attachments @> jsonb_build_array(jsonb_build_object('objectKey', a ->> 'objectKey')))
       and a ->> 'objectKey' is not null then
      insert into chat.draft_media_cleanup (object_key) values (a ->> 'objectKey') on conflict do nothing;
      if a ->> 'thumbnailObjectKey' is not null then
        insert into chat.draft_media_cleanup (object_key) values (a ->> 'thumbnailObjectKey') on conflict do nothing;
      end if;
    end if;
  end loop;
  return new;
end;
$$;

create trigger message_draft_media_queue
  after update of attachments or delete on chat.message_draft
  for each row execute function chat.queue_message_draft_media();

-- ---------------------------------------------------------------------------
-- PD-73: "Delete account completely". A draft belongs to its writer and goes with them (its media is queued by the trigger).
-- The full list, as the sticker migration left it.
-- ---------------------------------------------------------------------------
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
    ('sticker', 'owner_id'), ('sticker_favourite', 'actor_id'), ('sticker_usage', 'actor_id'),
    ('message_draft', 'owner_id')
  ) v (t, c)
$$;

-- Classified here, after every migration that redefines the list (the group-lesson one is the latest): a later full
-- redefinition would otherwise drop this entry and the purge guard would fail.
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
    -- PD-95: who last edited a draft (a colleague may) is history of the draft, not personal data of an account.
    ('message_draft', 'updated_by'),
    ('lesson_attendance', 'recorded_by'), ('lesson_attendance', 'noted_by'), ('lesson_group_credit', 'request_id'),
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;

alter table chat.message_draft enable row level security;
revoke all on chat.message_draft from public, anon, authenticated, chat_app;
revoke all on function chat.guard_message_draft() from public;
revoke all on function chat.queue_message_draft_media() from public;
