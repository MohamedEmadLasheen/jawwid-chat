-- Rollback of 20261215150000_chat_package_two_left.sql. Run ONLY after the API of this change is rolled back.
-- Notices already delivered stay in people's Notification Center. Restores refresh_package_events without the two_left branch.
delete from chat.package_event where kind = 'two_left';
drop index if exists chat.package_event_two_left_once;
alter table chat.package_event drop constraint if exists package_event_kind_check;
alter table chat.package_event add constraint package_event_kind_check check (kind in ('closed', 'reopened', 'last_lesson'));
alter table chat.package_event drop column if exists lessons_left;
update chat.notification_rule set enabled = true, updated_at = now() where key in ('renewal_d14', 'renewal_d7', 'renewal_d1', 'renewal_d0');
delete from chat.notification_template where key in ('inbox.renewal_two_left','renewal_two_left_named','renewal_two_left','inbox.renewal_low','renewal_low_named','renewal_low');
-- The function: re-run the create-or-replace of chat.refresh_package_events from 20261210150000_chat_package_close.sql.
