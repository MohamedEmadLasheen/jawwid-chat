-- Rollback of 20261223120000_chat_payroll_submission (PD-86). Run it only after the API of this change is rolled back.
-- It deletes the record of which departments were submitted and approved; the payslips themselves are not touched.
drop table if exists chat.payroll_submission cascade;
