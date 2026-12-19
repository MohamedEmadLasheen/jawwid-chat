-- Rollback of 20261215180000_chat_accounts_foundation. Run it only after the API of this change is rolled back.
-- It DROPS the books: take a dump of chat.fin_* first if any real entry was posted.
drop table if exists chat.fin_view_log, chat.fin_entry_line, chat.fin_entry, chat.fin_period_lock, chat.fin_fx_rate,
  chat.fin_account, chat.fin_department, chat.fin_currency, chat.fin_setting cascade;
drop function if exists chat.fin_rate_on(uuid, text, date);
drop function if exists chat.fin_append_only();
drop function if exists chat.fin_guard_entry();
drop function if exists chat.fin_guard_line();
drop function if exists chat.fin_assert_balanced(uuid);
drop function if exists chat.fin_entry_check_balanced();
drop function if exists chat.fin_line_check_balanced();
drop function if exists chat.fin_guard_setting();
drop function if exists chat.fin_guard_account();
drop function if exists chat.fin_fixed_reference();
