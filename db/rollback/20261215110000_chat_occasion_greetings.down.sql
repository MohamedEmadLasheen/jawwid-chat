-- Rollback of 20261215110000_chat_occasion_greetings.sql.
-- Removes the greeting templates (every edited version too) and the switch. Run it ONLY after the API of this change is rolled
-- back. Greetings already delivered stay in people's Notification Center.
delete from chat.notification_template where key in ('occasion_birthday', 'occasion_anniversary', 'inbox.occasion_birthday', 'inbox.occasion_anniversary');
delete from chat.config where key in ('occasions.greetings_enabled', 'occasions.greeting_hour');
