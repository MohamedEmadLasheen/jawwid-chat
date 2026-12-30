-- PD-96 (2026-12-29): staff hiring gets a stage of its own for the practical task, BEFORE the first interview.
-- Additive: the stage check only widens by 'practical_task'. No row is touched; nobody already in a stage is moved.
alter table chat.teacher_application drop constraint if exists teacher_application_stage_check;
alter table chat.teacher_application add constraint teacher_application_stage_check
  check (stage in ('received', 'practical_task', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected'));
