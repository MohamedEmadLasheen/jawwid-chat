-- Call push observability (owner, 2026-12-10). A call that does not ring must be explainable from our own records:
--   * chat.push_attempt     one row per call push PER DEVICE TOKEN (not per notification): platform, app version, outcome,
--                           provider error code, when it was sent. Written by NotificationService.deliver.
--   * chat.call_ring_report what the PHONE says: it posted the ring, or it could not and why (notifications off, channel
--                           muted, Do Not Disturb, no ringtone, app in front ...). One row per call per device.
--   * chat.device_token     the device state the phone last reported (app version, notification permission, call channel,
--                           ringer, Do Not Disturb), refreshed at registration and every app start.
-- No raw token and no person's name is stored: rows point at chat.device_token, and go with it (account erasure deletes the
-- token, the cascade deletes these). Retention follows the notification delivery rows (notification.delivery_retention_days).
-- Forward-only. Rollback: db/rollback/20261210100000_chat_call_push_observability.down.sql.
do $pre$
begin
  if to_regclass('chat.device_token') is null or to_regclass('chat.notification') is null or to_regclass('chat.call') is null then
    raise exception 'call push observability precondition failed: device_token, notification or call missing';
  end if;
end
$pre$;

alter table chat.device_token
  add column if not exists app_version text,
  add column if not exists build_sha text,
  add column if not exists notifications_enabled boolean,
  add column if not exists call_channel_importance text
    check (call_channel_importance is null or call_channel_importance in ('none', 'min', 'low', 'default', 'high', 'unknown')),
  add column if not exists call_channel_sound boolean,
  add column if not exists ringer_mode text
    check (ringer_mode is null or ringer_mode in ('normal', 'vibrate', 'silent', 'unknown')),
  add column if not exists dnd_filter text
    check (dnd_filter is null or dnd_filter in ('all', 'priority', 'alarms', 'none', 'unknown')),
  add column if not exists full_screen_ok boolean,
  add column if not exists state_reported_at timestamptz;

create table if not exists chat.push_attempt (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null default chat.default_organization_id() references chat.organization (id),
  notification_id    uuid not null references chat.notification (id) on delete cascade,
  device_token_id    uuid not null references chat.device_token (id) on delete cascade,
  event_type         text not null,
  call_id            uuid,
  platform           text not null,
  is_voip            boolean not null default false,
  app_version        text,
  outcome            text not null check (outcome in ('accepted', 'rejected', 'error')),
  failure_code       text,
  token_invalidated  boolean not null default false,
  attempted_at       timestamptz not null default now()
);
comment on table chat.push_attempt is
  'One row per call push per device token: what the provider answered. accepted = handed to APNs/FCM, which is not the same as shown on the phone (see chat.call_ring_report).';
create index if not exists push_attempt_by_notification on chat.push_attempt (notification_id);
create index if not exists push_attempt_by_call on chat.push_attempt (call_id) where call_id is not null;
create index if not exists push_attempt_by_time on chat.push_attempt (attempted_at);

create table if not exists chat.call_ring_report (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  call_id          uuid not null references chat.call (id) on delete cascade,
  actor_id         uuid not null,
  device_token_id  uuid not null references chat.device_token (id) on delete cascade,
  platform         text not null,
  app_version      text,
  build_sha        text,
  outcome          text not null check (outcome in ('posted', 'not_posted')),
  reason           text check (reason is null or reason in (
                     'notifications_denied', 'channel_muted', 'channel_importance_low', 'do_not_disturb',
                     'no_ringtone', 'app_in_foreground', 'notify_failed', 'dropped_by_system')),
  device_at        timestamptz,
  reported_at      timestamptz not null default now(),
  constraint call_ring_report_one_per_device unique (call_id, device_token_id)
);
comment on table chat.call_ring_report is
  'What the phone says about one call''s ring: posted, or not posted and why. A posted ring with a reason (do_not_disturb, channel_muted ...) is shown but silent.';
create index if not exists call_ring_report_by_time on chat.call_ring_report (reported_at);

alter table chat.push_attempt enable row level security;
alter table chat.call_ring_report enable row level security;
revoke all on chat.push_attempt from public, anon, authenticated, chat_app;
revoke all on chat.call_ring_report from public, anon, authenticated, chat_app;
