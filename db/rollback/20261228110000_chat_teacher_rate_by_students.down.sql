-- Rollback of 20261228110000_chat_teacher_rate_by_students.sql. Run it only after the API of this change is rolled back.
-- Payslips already approved keep their stored lines; a draft goes back to the teacher's own rate.
drop function if exists chat.teacher_student_days(uuid[], date);
drop table if exists chat.payroll_student_adjust;
drop table if exists chat.learner_arab_mark;
delete from chat.config where key = 'payroll.student_tiers';
alter table chat.teacher_file drop column if exists student_scope;
alter table chat.course drop column if exists category;
