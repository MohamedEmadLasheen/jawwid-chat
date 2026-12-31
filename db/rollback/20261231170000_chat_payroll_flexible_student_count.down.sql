-- Rolls back the PD-93 flexible student count: the per-subject function and the teachers' chosen subjects (their rows go).
-- The old chat.teacher_student_days and the tiers are untouched.
drop function if exists chat.teacher_student_subject_days(uuid[], date);
drop table if exists chat.payroll_teacher_course;
