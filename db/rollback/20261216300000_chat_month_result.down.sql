-- Rollback of 20261216300000_chat_month_result. Run it only after the API of this change is rolled back.
drop table if exists chat.month_salary cascade;
drop function if exists chat.month_salary_guard();
delete from chat.config where key = 'feature.month_result';
