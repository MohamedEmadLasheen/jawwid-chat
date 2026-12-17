-- Rollback of 20261218100000_chat_staff_groups. Run it only after the API of this change is rolled back.
-- Staff groups (and their members and messages) are removed first: the type check would refuse them otherwise.
delete from chat.conversation where type = 'staff_group';
drop trigger if exists conversation_member_staff_group_eligible on chat.conversation_member;
drop function if exists chat.guard_staff_group_member();
alter table chat.conversation_member drop column if exists is_group_admin;
alter table chat.conversation drop constraint if exists conversation_staff_group_shape;
alter table chat.conversation drop constraint conversation_type_check;
alter table chat.conversation add constraint conversation_type_check
  check (type in ('direct', 'student_group', 'class_group', 'official', 'family_group',
                  'teacher_supervision', 'trial_group', 'department_room'));
-- chat.staff_conversation_access: re-apply the definition in 20261208150000_chat_shift_handover.sql (the staff group branch goes).
delete from chat.config where key = 'feature.staff_groups';
