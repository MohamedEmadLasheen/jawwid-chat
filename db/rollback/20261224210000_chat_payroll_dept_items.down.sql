-- Rollback of 20261224210000_chat_payroll_dept_items (PD-87). Run it only after the API of this change is rolled back.
-- It deletes the departments' items and counts, the returns and notes, the base-change history and the payslip events, and the ad-hoc
-- lines that carry a name, a currency or the KPI type (their amounts are in their own currency, which the old shape cannot read).
-- Approved and paid payslips are frozen snapshots and are not touched.
alter table chat.payroll_line disable trigger payroll_line_guard;
delete from chat.payroll_line where kind = 'kpi' or currency is not null;
alter table chat.payroll_line enable trigger payroll_line_guard;
alter table chat.payroll_line drop constraint if exists payroll_line_kind_check;
alter table chat.payroll_line add constraint payroll_line_kind_check check (kind in ('bonus', 'deduction'));
alter table chat.payroll_line drop column if exists name;
alter table chat.payroll_line drop column if exists currency;
alter table chat.payroll_submission drop column if exists rate_egp_per_usd;
alter table chat.payroll_submission drop column if exists rate_date;
alter table chat.payroll_submission drop column if exists rate_source;
drop table if exists chat.payroll_event cascade;
drop table if exists chat.payroll_base_change cascade;
drop table if exists chat.payroll_return cascade;
drop table if exists chat.payroll_item_count cascade;
drop table if exists chat.payroll_item cascade;
drop function if exists chat.payroll_item_seed_operations();
drop function if exists chat.payroll_event_guard();
drop function if exists chat.payroll_item_count_guard();
