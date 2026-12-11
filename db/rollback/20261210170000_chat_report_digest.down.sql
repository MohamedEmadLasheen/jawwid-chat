-- Rollback of 20261210170000_chat_report_digest: the function, the table and the templates go; the config row stays (harmless,
-- manager-edited). Notifications already sent keep their rows.
set local lock_timeout = '5s';
drop function if exists chat.report_digest_due(timestamptz);
drop table if exists chat.report_digest;
delete from chat.notification_template where key in ('report_digest', 'report_digest_named');
