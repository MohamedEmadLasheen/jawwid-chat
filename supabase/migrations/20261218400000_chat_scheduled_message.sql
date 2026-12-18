-- PD-79 (2026-12-18) -- "Send later": a staff member or teacher schedules a message in a chat.
--
-- A row is a DRAFT held for later, never a message. At its time the worker sends it through the ordinary
-- MessageService.send, exactly as if the author had pressed Send at that moment, so every send rule
-- (membership, the contact-sharing filter, notifications, ticks) applies at send time and any rule added later applies too.
--
--   * Only staff and teachers (author_kind). Parents and students are refused by the API; the check here is the second wall.
--   * The row grants nothing and is not a capability. RLS on, no grant to any request role (as chat.scheduled_call).
--   * send_at is what the author chose; due_at is when the worker sends it (later than send_at only when the
--     author asked to respect quiet hours and send_at falls inside them).
--   * client_message_id makes the send idempotent: a worker that dies between sending and recording sends nothing twice.

create table chat.scheduled_message (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references chat.organization (id),
  conversation_id    uuid not null references chat.conversation (id),
  author_id          uuid not null,
  author_kind        text not null check (author_kind in ('staff', 'teacher')),
  type               text not null default 'text' check (type in ('text', 'image', 'video', 'voice', 'file')),
  body               text check (body is null or length(body) <= 20000),
  visibility         text not null default 'customer' check (visibility in ('customer', 'internal')),
  speak_as           text check (speak_as is null or speak_as = 'supervisor'),
  reply_to_message_id uuid references chat.message (id),
  attachments        jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  mentions           jsonb check (mentions is null or jsonb_typeof(mentions) = 'array'),
  send_at            timestamptz not null,
  respect_quiet_hours boolean not null default false,
  due_at             timestamptz not null,
  status             text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'cancelled', 'failed')),
  attempts           integer not null default 0,
  claimed_at         timestamptz,
  failure_code       text,
  sent_message_id    uuid unique references chat.message (id),
  sent_at            timestamptz,
  cancelled_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint scheduled_message_has_content
    check ((body is not null and length(btrim(body)) > 0) or jsonb_array_length(attachments) > 0),
  constraint scheduled_message_sent_is_whole check ((status = 'sent') = (sent_message_id is not null)),
  constraint scheduled_message_failed_has_reason check (status <> 'failed' or failure_code is not null)
);

comment on table chat.scheduled_message is
  'PD-79: a message held to be sent later by its author (staff or teacher). Sent by the worker through MessageService.send at due_at; grants nothing.';

create index scheduled_message_due_idx on chat.scheduled_message (due_at) where status in ('pending', 'sending');
create index scheduled_message_author_idx on chat.scheduled_message (conversation_id, author_id, due_at);

create or replace function chat.guard_scheduled_message()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a scheduled message is never deleted; cancel it' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    if not exists (
      select 1 from chat.conversation c
       where c.id = new.conversation_id and c.organization_id = new.organization_id
    ) then
      raise exception 'a scheduled message is filed under its conversation''s organization'
        using errcode = 'insufficient_privilege';
    end if;
    if new.status <> 'pending' or new.sent_message_id is not null then
      raise exception 'a scheduled message is created pending' using errcode = 'check_violation';
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: who wrote it, and where, never move.
  if (new.id, new.organization_id, new.conversation_id, new.author_id, new.author_kind, new.created_at)
     is distinct from
     (old.id, old.organization_id, old.conversation_id, old.author_id, old.author_kind, old.created_at) then
    raise exception 'a scheduled message''s author and chat never change' using errcode = 'check_violation';
  end if;
  -- Sent and cancelled are final. A failed one may only be dismissed (cancelled), never sent or retried.
  if old.status in ('sent', 'cancelled') and new.status is distinct from old.status then
    raise exception 'a % scheduled message is final', old.status using errcode = 'check_violation';
  end if;
  if old.status = 'failed' and new.status is distinct from old.status and new.status <> 'cancelled' then
    raise exception 'a failed scheduled message can only be dismissed' using errcode = 'check_violation';
  end if;
  if old.status in ('sent', 'cancelled', 'failed')
     and (new.body, new.send_at, new.due_at, new.attachments) is distinct from (old.body, old.send_at, old.due_at, old.attachments) then
    raise exception 'a % scheduled message is not edited', old.status using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger scheduled_message_is_coherent
  before insert or update or delete on chat.scheduled_message
  for each row execute function chat.guard_scheduled_message();

-- ---------------------------------------------------------------------------
-- The notice to the author when a message could not be sent (the chat or their seat no longer allows it).
-- Fixed text: it names no one and carries no message text. Opens the chat.
-- ---------------------------------------------------------------------------
insert into chat.notification_rule
  (key, event_type, offset_seconds, template_key, recipient_role, channel, priority, respect_quiet_hours) values
  ('scheduled_message_failed', 'scheduled_message_failed', 0, 'scheduled_message_failed', 'staff', 'push', 'high', false)
on conflict (key) do nothing;

insert into chat.notification_template (key, locale, title, body)
select v.key, v.locale, v.title, v.body
  from (values
    ('scheduled_message_failed', 'ar', 'جَوِّد', 'تعذّر إرسال رسالة مجدولة. افتح المحادثة لمراجعتها.'),
    ('scheduled_message_failed', 'en', 'Jawwid', 'A scheduled message could not be sent. Open the chat to review it.'),
    ('inbox.scheduled_message_failed', 'ar', 'تعذّر إرسال رسالة مجدولة', 'لم تُرسَل رسالتك المجدولة لأن المحادثة أو صلاحيتك فيها لم تعد تسمح بالإرسال. لم يرها أحد. افتح المحادثة.'),
    ('inbox.scheduled_message_failed', 'en', 'A scheduled message was not sent', 'Your scheduled message was not sent because the chat, or your access to it, no longer allows sending. Nobody saw it. Open the chat.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

-- ---------------------------------------------------------------------------
-- PD-73: "Delete account completely". A scheduled message belongs to its author: it goes with them (a draft of
-- an erased account must never be sent). author_id has no foreign key, so it is named here.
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
    ('scheduled_message', 'author_id')
  ) v (t, c)
$$;

alter table chat.scheduled_message enable row level security;
revoke all on chat.scheduled_message from public, anon, authenticated, chat_app;
revoke all on function chat.guard_scheduled_message() from public;
