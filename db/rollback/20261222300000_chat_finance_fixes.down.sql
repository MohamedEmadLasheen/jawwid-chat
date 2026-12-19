-- Rollback of 20261222300000_chat_finance_fixes (PD-85). Run it only after the API of this change is rolled back.
-- It deletes the record of which payslips were sent and the teachers' subject: export them first if they matter.
drop table if exists chat.payroll_slip_send cascade;
alter table chat.teacher_file drop column if exists subject;
