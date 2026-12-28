-- Rollback of 20261228200002_chat_lesson_group_chat.sql. Run it only after the API of this change is rolled back.
-- Group chats (their members and messages) are removed first: the shape CHECK and the guards would refuse them otherwise.
delete from chat.conversation where type = 'class_group';
drop trigger if exists conversation_member_class_group_eligible on chat.conversation_member;
drop function if exists chat.guard_class_group_member();
drop trigger if exists conversation_class_group_coherent on chat.conversation;
drop function if exists chat.guard_class_group_conversation();
drop index if exists chat.conversation_one_class_group_per_lesson_group;
alter table chat.conversation drop constraint if exists conversation_class_group_shape;
alter table chat.conversation drop column if exists lesson_group_id;
-- Re-apply the previous bodies:
--   chat.assert_message_author_exists           20260905094000_chat_od01_conversation_reconciliation.sql
--   chat.assert_conversation_family_scope       20260905094000_chat_od01_conversation_reconciliation.sql
--   chat.conversation_responsible_supervisor    20261015120000_chat_pd008_org_structure.sql
--   chat.handover_primary                       20261226140000_chat_cover_sees_everything.sql
--   chat.staff_conversation_standing            20261027100000_chat_pd035_department_rooms.sql
--   chat.staff_visible_conversation_ids         20261210140000_chat_handover_teacher_chats.sql
