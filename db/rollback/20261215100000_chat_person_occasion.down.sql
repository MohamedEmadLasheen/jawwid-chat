-- Rollback of 20261215100000_chat_person_occasion.sql.
-- Drops both tables: every birth date, join date and off switch entered since is lost. Run it ONLY after the API of this change
-- is rolled back too.
drop table if exists chat.family_occasion_setting;
drop table if exists chat.person_occasion;
