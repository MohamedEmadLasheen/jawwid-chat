-- Rollback of 20261218300000_chat_makeup_trial_may_overlap. Run it only after the API of this change is rolled back.
-- It fails (23P01) while any make-up or trial overlaps another live lesson of the same teacher: move or cancel those first.
alter table chat.lesson drop constraint lesson_teacher_is_never_double_booked;
alter table chat.lesson add constraint lesson_teacher_is_never_double_booked
  exclude using gist (teacher_id with =, tstzrange(starts_at, ends_at) with &&)
  where (outcome is null or outcome in ('held', 'student_no_show', 'teacher_no_show'));
