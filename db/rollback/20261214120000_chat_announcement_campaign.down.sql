-- Rollback of 20261214120000_chat_announcement_campaign.sql.
-- Drops the campaign table (the history of sent announcements is lost; the notification items they created stay) and
-- removes the two announcement templates. Run it ONLY after the API of this change is rolled back too.
drop index if exists chat.notification_item_campaign_idx;
drop table if exists chat.announcement_campaign;
delete from chat.notification_template where key in ('inbox.announcement_custom', 'announcement_custom');
