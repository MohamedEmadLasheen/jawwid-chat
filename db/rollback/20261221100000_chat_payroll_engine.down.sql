-- Rollback of 20261221100000_chat_payroll_engine (PD-82). Run it only after the API of this change is rolled back.
-- It deletes approved payslips, advances and every payroll input: export them first if they hold real numbers.
drop table if exists chat.payroll_advance_deduction cascade;
drop table if exists chat.payroll_slip_history cascade;
drop table if exists chat.payroll_slip cascade;
drop table if exists chat.payroll_advance cascade;
drop table if exists chat.payroll_name_request cascade;
drop table if exists chat.payroll_line cascade;
drop table if exists chat.payroll_month_input cascade;
drop table if exists chat.payroll_payee cascade;
drop function if exists chat.payroll_slip_guard();
drop function if exists chat.payroll_slip_history_guard();
drop function if exists chat.payroll_month_input_guard();
drop function if exists chat.payroll_line_guard();
drop function if exists chat.payroll_advance_guard();
delete from chat.config where key = 'payroll.rates';
