-- PD-72 Notifications center phase 4: scheduled announcements.
--   * schedule_mode  'now' (today's behaviour), 'at' (one moment for everyone) or 'local' (the chosen local date and time
--                    in each recipient's own zone; no known zone = Africa/Cairo).
--   * send_at        the instant the worker FIRES the campaign (mode 'at': the chosen moment; mode 'local': the earliest
--                    recipient moment). The audience is resolved at that moment, never before.
--   * local_date / local_time  the chosen local date ('YYYY-MM-DD') and time ('HH:mm') of mode 'local'.
--   * accept_quiet_shift  the sender accepted that recipients whose local time falls in 00:00-08:00 get 08:00 instead.
--   * status gains 'scheduled' (waiting for send_at), 'cancelled' (nothing sent) and 'skipped' (it fired but could send
--     nothing: the creator is inactive or lost the scope, the audience is empty, every family is rate limited).
-- Existing rows are untouched (mode 'now', status 'sending' / 'sent').
-- Row-level security is NOT changed: the organization isolation and the super-admin policies of 20261214120000 stay; the
-- application connects as the table owner, exactly as for the existing campaign writes.
-- Forward-only. Rollback: db/rollback/20261214140000_chat_announcement_schedule.down.sql.
do $pre$
begin
  if to_regclass('chat.announcement_campaign') is null then
    raise exception 'announcement schedule precondition failed: chat.announcement_campaign missing';
  end if;
end
$pre$;

alter table chat.announcement_campaign
  add column if not exists schedule_mode text not null default 'now',
  add column if not exists send_at timestamptz,
  add column if not exists local_date date,
  add column if not exists local_time text,
  add column if not exists accept_quiet_shift boolean not null default false,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists fired_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references chat.staff (id);

alter table chat.announcement_campaign drop constraint if exists announcement_campaign_status_check;
alter table chat.announcement_campaign
  add constraint announcement_campaign_status_check
  check (status in ('scheduled', 'sending', 'sent', 'cancelled', 'skipped'));

alter table chat.announcement_campaign drop constraint if exists announcement_campaign_schedule_check;
alter table chat.announcement_campaign
  add constraint announcement_campaign_schedule_check
  check (
    schedule_mode in ('now', 'at', 'local')
    and (schedule_mode = 'now' or send_at is not null)
    and (schedule_mode <> 'local' or (local_date is not null and local_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
    and (status <> 'scheduled' or send_at is not null)
    and (status <> 'cancelled' or cancelled_at is not null)
  );

-- The worker's due lookup: only campaigns still waiting.
create index if not exists announcement_campaign_due_idx
  on chat.announcement_campaign (send_at, id)
  where status = 'scheduled';

do $assert$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'chat' and table_name = 'announcement_campaign' and column_name = 'send_at') then
    raise exception 'chat.announcement_campaign.send_at was not created';
  end if;
  if to_regclass('chat.announcement_campaign_due_idx') is null then
    raise exception 'announcement_campaign_due_idx was not created';
  end if;
end
$assert$;
