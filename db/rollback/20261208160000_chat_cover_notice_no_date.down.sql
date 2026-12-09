-- Rollback of 20261208160000_chat_cover_notice_no_date.sql: version 1 (with the date) is the highest again.
delete from chat.notification_template where key = 'cover_started' and version = 2;
