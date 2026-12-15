-- Rollback of 20261214140000_chat_announcement_schedule.sql.
-- Run it ONLY after the API of this change is rolled back. Campaigns still waiting ('scheduled') or cancelled / skipped
-- are removed first (they have no equivalent in the earlier schema; nothing of them was ever delivered).
drop index if exists chat.announcement_campaign_due_idx;
delete from chat.announcement_campaign where status in ('scheduled', 'cancelled', 'skipped');
alter table chat.announcement_campaign drop constraint if exists announcement_campaign_schedule_check;
alter table chat.announcement_campaign drop constraint if exists announcement_campaign_status_check;
alter table chat.announcement_campaign
  add constraint announcement_campaign_status_check check (status in ('sending', 'sent'));
alter table chat.announcement_campaign
  drop column if exists cancelled_by,
  drop column if exists cancelled_at,
  drop column if exists fired_at,
  drop column if exists updated_at,
  drop column if exists accept_quiet_shift,
  drop column if exists local_time,
  drop column if exists local_date,
  drop column if exists send_at,
  drop column if exists schedule_mode;
