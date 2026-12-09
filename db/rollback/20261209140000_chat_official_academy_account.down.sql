-- Rollback of 20261209140000_chat_official_academy_account.sql.
drop index if exists chat.staff_one_official_academy_per_org;
alter table chat.staff drop column if exists is_official_academy;
delete from chat.schema_migrations where version = '20261209140000_chat_official_academy_account';
