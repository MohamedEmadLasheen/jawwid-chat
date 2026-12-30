-- Rollback of 20261229130000_chat_hiring_practical_task_stage.sql (PD-96). An application sitting in the practical-task stage
-- goes back to 'received' (its task rows and answers stay); then the stage check is the previous one.
update chat.teacher_application set stage = 'received' where stage = 'practical_task';
update chat.teacher_application set rejected_from_stage = 'received' where rejected_from_stage = 'practical_task';
update chat.teacher_application_event set to_stage = 'received' where to_stage = 'practical_task';
update chat.teacher_application_event set from_stage = 'received' where from_stage = 'practical_task';
delete from chat.teacher_application_message where stage = 'practical_task';
alter table chat.teacher_application drop constraint if exists teacher_application_stage_check;
alter table chat.teacher_application add constraint teacher_application_stage_check
  check (stage in ('received', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected'));
