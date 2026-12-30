-- Removes only the per-subject form rows PD-98 added; the general teachers' form and every application are untouched.
delete from chat.teacher_application_question where audience in ('teacher_quran', 'teacher_arabic', 'teacher_math', 'teacher_english', 'teacher_science');
drop function if exists chat.seed_teacher_subject_forms(uuid);
alter table chat.teacher_application_question drop constraint if exists teacher_application_question_audience_check;
alter table chat.teacher_application_question add constraint teacher_application_question_audience_check
  check (audience in ('teacher', 'staff', 'marketing', 'manager'));
