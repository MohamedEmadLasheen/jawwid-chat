-- Owner, 2026-12-17: a teacher's existing lesson never blocks a make-up lesson or a trial lesson at the same time (the
-- regular student is often on leave). Two regular lessons of one teacher still never overlap.
--
-- The exclusion constraint kept every open, held or missed lesson of any kind in one index. It now holds the REGULAR ones
-- only, so a make-up or a trial is outside it: it conflicts with nothing, and nothing conflicts with it. The API says in
-- words (a non-blocking note) when the teacher has a lesson at the chosen time.
--
-- chat.teacher_free_slots (the picker's free times) is not changed: it still lists the times with no lesson; a person may
-- choose any other time and save.
alter table chat.lesson drop constraint lesson_teacher_is_never_double_booked;
alter table chat.lesson add constraint lesson_teacher_is_never_double_booked
  exclude using gist (teacher_id with =, tstzrange(starts_at, ends_at) with &&)
  where (kind = 'regular' and (outcome is null or outcome in ('held', 'student_no_show', 'teacher_no_show')));
comment on constraint lesson_teacher_is_never_double_booked on chat.lesson is
  'One teacher, one REGULAR lesson at a time. A make-up or a trial may share a time with any lesson (owner, 2026-12-17).';
