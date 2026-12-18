-- =============================================================================
-- PD-80 · contact shield phase 1
--   1. chat.org_setting       per-organization settings (contact_shield mode, allowlist, lesson_link).
--   2. chat.shield_hold       one row per held message: what kind of thing was found (kinds and offsets,
--                             NEVER the value), the earlier fragments hidden with it, the decision.
--   3. chat.shield_detection  one row per detection (monitor or enforce): kinds and an HMAC of each phone or
--                             e-mail, to see one number across accounts. No body, no value.
--   4. chat.message.shield_hold_id, chat.conversation.lesson_link_override.
--   5. chat.forbid_message_rewrite: a held message takes its seq when released; a rejected one is redacted.
--   6. The PD-47 task `contact_shield_hold` (raised and settled by the API through chat.work_task_raise / _settle).
-- Idempotent. Rollback: db/rollback/20261220200000_chat_contact_shield.down.sql.
-- =============================================================================

create table if not exists chat.org_setting (
  organization_id uuid not null references chat.organization (id),
  key             text not null,
  value           jsonb not null,
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  primary key (organization_id, key)
);
comment on table chat.org_setting is 'PD-80: per-organization settings. Read and written by the API only.';

create table if not exists chat.shield_hold (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references chat.organization (id),
  conversation_id      uuid not null references chat.conversation (id) on delete cascade,
  message_id           uuid not null unique references chat.message (id) on delete cascade,
  sender_id            uuid not null,
  sender_kind          text not null check (sender_kind in ('teacher', 'contact')),
  reason               text not null default 'detected' check (reason in ('detected', 'repeat_hold')),
  kinds                text[] not null default '{}',
  findings             jsonb not null default '[]'::jsonb,
  fragment_message_ids uuid[] not null default '{}',
  status               text not null default 'open' check (status in ('open', 'released', 'rejected', 'rejected_warned')),
  decided_by           uuid references chat.staff (id) on delete set null,
  decided_at           timestamptz,
  redacted_at          timestamptz,
  created_at           timestamptz not null default now(),
  constraint shield_hold_decision_shape check ((status = 'open') = (decided_at is null))
);
create index if not exists shield_hold_open_idx on chat.shield_hold (organization_id, created_at desc) where status = 'open';
create index if not exists shield_hold_conversation_idx on chat.shield_hold (conversation_id, created_at desc);
create index if not exists shield_hold_redact_idx on chat.shield_hold (decided_at) where status in ('rejected', 'rejected_warned') and redacted_at is null;

create table if not exists chat.shield_detection (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  conversation_id uuid references chat.conversation (id) on delete set null,
  message_id      uuid references chat.message (id) on delete set null,
  sender_id       uuid not null,
  sender_kind     text not null,
  mode            text not null check (mode in ('monitor', 'enforce')),
  verdict         text not null check (verdict in ('hold', 'log')),
  kinds           text[] not null default '{}',
  value_hmacs     text[] not null default '{}',
  hold_id         uuid references chat.shield_hold (id) on delete set null,
  surface         text not null default 'message' check (surface in ('message', 'edit', 'profile')),
  created_at      timestamptz not null default now()
);
create index if not exists shield_detection_sender_idx on chat.shield_detection (organization_id, sender_id, created_at desc);
create index if not exists shield_detection_hmac_idx on chat.shield_detection using gin (value_hmacs);

alter table chat.org_setting enable row level security;
alter table chat.shield_hold enable row level security;
alter table chat.shield_detection enable row level security;
revoke all on chat.org_setting, chat.shield_hold, chat.shield_detection from public, anon, authenticated, chat_app;

alter table chat.message add column if not exists shield_hold_id uuid references chat.shield_hold (id) on delete set null;
create index if not exists message_shield_hold_idx on chat.message (shield_hold_id) where shield_hold_id is not null;
comment on column chat.message.shield_hold_id is 'PD-80: the hold this message is part of (the held message itself, or an earlier fragment hidden with it).';
alter table chat.conversation add column if not exists lesson_link_override text;
comment on column chat.conversation.lesson_link_override is 'PD-80: staff override of the organization lesson link for this chat; null = the organization link.';

create or replace function chat.forbid_message_rewrite()
returns trigger
language plpgsql
as $$
begin
  if new.body is distinct from old.body
     and old.deleted_for_all = false and new.deleted_for_all = false then
    if not (
      -- PD-80: the shield redacts what a REJECTED held message detected, after 90 days; nothing else rewrites a body.
      (old.moderation = 'rejected' and new.moderation = 'rejected' and old.shield_hold_id is not null
       and new.shield_hold_id = old.shield_hold_id)
      or
      new.edited_at is not null
      and new.edited_at is distinct from old.edited_at
      and old.moderation = 'published'
      and new.moderation = 'published'
      and new.body is not null
      and (old.type = 'text'
           or (old.type = 'card' and exists (
                 select 1 from chat.message_card c
                  where c.message_id = old.id and c.kind = 'lesson_report'
                    and c.lesson_id is not null and chat.report_revised_now(c.lesson_id))))
      and exists (
        select 1 from chat.message_revision r
         where r.message_id = old.id
           and r.edited_at = new.edited_at
           and r.previous_body is not distinct from old.body
      )
    ) then
      raise exception 'chat.message.body is immutable once sent'
        using errcode = 'restrict_violation';
    end if;
  end if;
  if new.author_id is distinct from old.author_id
     or new.author_type is distinct from old.author_type
     or new.conversation_id is distinct from old.conversation_id
     or (new.seq is distinct from old.seq
         -- PD-80: a held message is given its place in the sequence when it is released, not before.
         and not (old.moderation = 'pending' and new.moderation = 'published' and old.shield_hold_id is not null))
     or new.display_author_id is distinct from old.display_author_id then
    raise exception 'chat.message identity columns are immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

-- PD-73: this is the full list (it must include PD-81's scheduled_message, whose migration sorts just before this one): an erased account takes its holds and detections with it; org_setting.updated_by is a name on a setting, never followed.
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
    -- PD-79: a batch groups the rows of one length change; it names no account or person.
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;

-- Defaults: the shield is off until the owner turns it on; the organization's seeded allowlist.
insert into chat.org_setting (organization_id, key, value)
select o.id, v.key, v.value
  from chat.organization o
 cross join (values
   ('contact_shield', '"off"'::jsonb),
   ('contact_shield_allowlist', '{"emails":["jawwidacademy@gmail.com","info@jawwid.com"],"phones":["+971563036730"]}'::jsonb)
 ) as v(key, value)
on conflict (organization_id, key) do nothing;

-- Notifications: fixed texts that never say what was detected. DRAFT copy for the owner's review. Arabic first.
insert into chat.notification_rule
  (key, event_type, offset_seconds, template_key, recipient_role, channel, priority, respect_quiet_hours) values
  ('shield_hold_staff',      'shield_hold_staff',      0, 'shield_hold_staff',      'staff',  'push', 'normal', true),
  ('shield_repeat_staff',    'shield_repeat_staff',    0, 'shield_repeat_staff',    'staff',  'push', 'normal', true),
  ('shield_warning',         'shield_warning',         0, 'shield_warning',         'sender', 'push', 'normal', false),
  ('shield_rejected',        'shield_rejected',        0, 'shield_rejected',        'sender', 'push', 'normal', false),
  ('shield_rejected_warned', 'shield_rejected_warned', 0, 'shield_rejected_warned', 'sender', 'push', 'normal', false)
on conflict (key) do nothing;

insert into chat.notification_template (key, locale, title, body)
select v.key, v.locale, v.title, v.body
  from (values
    ('shield_hold_staff', 'ar', 'جَوِّد', 'رسالة مستنية قرار الإدارة.'),
    ('shield_hold_staff', 'en', 'Jawwid', 'A message is waiting for a management decision.'),
    ('inbox.shield_hold_staff', 'ar', 'رسالة مستنية قرارك', 'فيه رسالة محجوزة محتاجة قرار. افتح المحادثة وقرّر: إرسال أو رفض.'),
    ('inbox.shield_hold_staff', 'en', 'A message needs your decision', 'A held message needs a decision. Open the conversation and send or reject it.'),
    ('shield_repeat_staff', 'ar', 'جَوِّد', 'تكرار رسائل محجوزة من نفس الحساب.'),
    ('shield_repeat_staff', 'en', 'Jawwid', 'Repeated held messages from the same account.'),
    ('inbox.shield_repeat_staff', 'ar', 'تكرار رسائل محجوزة', 'نفس الحساب تكررت له رسائل محجوزة. راجع المحادثة.'),
    ('inbox.shield_repeat_staff', 'en', 'Repeated held messages', 'The same account has had held messages repeatedly. Review the conversation.'),
    ('shield_warning', 'ar', 'جَوِّد', 'تنبيه من إدارة جَوِّد.'),
    ('shield_warning', 'en', 'Jawwid', 'A notice from Jawwid management.'),
    ('inbox.shield_warning', 'ar', 'تنبيه من إدارة جَوِّد', 'التواصل خارج جَوِّد (أرقام، إيميلات، روابط أو حسابات تواصل) غير مسموح. التكرار يؤدي إلى مراجعة الحساب.'),
    ('inbox.shield_warning', 'en', 'A notice from Jawwid management', 'Contact outside Jawwid (numbers, e-mails, links or accounts) is not allowed. Repeating it leads to a review of the account.'),
    ('shield_rejected', 'ar', 'جَوِّد', 'الرسالة ما اتبعتتش.'),
    ('shield_rejected', 'en', 'Jawwid', 'The message was not sent.'),
    ('inbox.shield_rejected', 'ar', 'الرسالة ما اتبعتتش', 'إدارة جَوِّد ما وافقتش على إرسال الرسالة.'),
    ('inbox.shield_rejected', 'en', 'The message was not sent', 'Jawwid management did not approve sending the message.'),
    ('shield_rejected_warned', 'ar', 'جَوِّد', 'الرسالة ما اتبعتتش، وفيه تنبيه من الإدارة.'),
    ('shield_rejected_warned', 'en', 'Jawwid', 'The message was not sent, with a notice from management.'),
    ('inbox.shield_rejected_warned', 'ar', 'الرسالة ما اتبعتتش', 'التواصل خارج جَوِّد (أرقام، إيميلات، روابط أو حسابات تواصل) غير مسموح، والتكرار يعرّض الحساب للمراجعة.'),
    ('inbox.shield_rejected_warned', 'en', 'The message was not sent', 'Contact outside Jawwid (numbers, e-mails, links or accounts) is not allowed; repeating it puts the account under review.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);
