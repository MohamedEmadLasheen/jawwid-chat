-- Rollback of 20261229210000_chat_student_subjects.sql. Drops every added subject, its packages, locks and lessons' subject marks.
-- Lessons of an added subject lose their subject (they become lessons of the primary subject): review before running.
drop trigger if exists payment_request_credits_subject on chat.payment_request;
drop trigger if exists subject_package_refreshes_lock on chat.subject_package;
drop trigger if exists lesson_makeup_keeps_subject on chat.lesson;
drop trigger if exists lesson_subject_is_fixed on chat.lesson;
drop trigger if exists learner_schedule_slot_subject_is_fixed on chat.learner_schedule_slot;
drop index if exists chat.renewal_request_once_a_day;
alter table chat.renewal_request add constraint renewal_request_once_a_day unique (learner_id, requested_on);
drop index if exists chat.conversation_one_group_per_learner;
create unique index conversation_one_group_per_learner on chat.conversation (learner_id) where type = 'student_group' and archived_at is null;
alter table chat.renewal_request drop column subject_id;
alter table chat.payment_request drop column subject_id;
alter table chat.conversation drop column subject_id;
alter table chat.learner_schedule_slot drop column subject_id;
alter table chat.lesson drop column subject_id;
drop table chat.subject_extra_grant, chat.subject_lock, chat.subject_package, chat.learner_subject cascade;
-- The patched guards (guard_lesson, guard_learner_schedule_slot, materialize_lessons, pd030_request_credits_lessons),
-- learner_lessons_used, pd030_lesson_refreshes_access and conversation_package_closed must be restored from the previous
-- migrations (20261228200020, 20261018140000, 20261219100000, 20261026140000, 20261219100000, 20261224200000, 20261210150000).
-- Also restore chat.calendar_lessons (20261228200001) and chat.teacher_student_days (20261228120000), patched by sections 5 and 6.
-- Also drop chat.change_subject_teacher(uuid, uuid, uuid) and restore chat.transfer_learner (20261026110000), patched by sections 7 and 8.
drop function if exists chat.change_subject_teacher(uuid, uuid, uuid);
-- Section 9: drop trigger subject_lock_writes_events, functions chat.refresh_subject_events / chat.subject_lock_writes_events, and package_event.subject_id; restore chat.refresh_package_events (20261215150000).
