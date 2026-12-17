-- Rollback of 20261217100000_chat_payroll_tabs. Run it only after the API of this change is rolled back.
drop table if exists chat.salary_entry cascade;
drop function if exists chat.salary_entry_guard();
delete from chat.config where key = 'feature.payroll_tabs';
-- The two expense lines stay if an expense already uses them (expenses are append-only); otherwise they go.
delete from chat.fin_account a where a.key in ('maintenance', 'entertainment')
  and not exists (select 1 from chat.expense e where e.account_id = a.id);
