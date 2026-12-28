-- Rollback of 20261228200000_chat_lesson_groups.sql. Only before any group exists: it drops every group table.
drop trigger if exists payment_request_credits_group_lessons on chat.payment_request;
drop function if exists chat.lesson_group_request_credits();
alter table chat.payment_request drop column if exists lesson_group_lessons, drop column if exists lesson_group_member_id;
alter table chat.trial_prospect drop column if exists lesson_group_id;
drop function if exists chat.materialize_group_lessons(timestamptz, timestamptz);
drop function if exists chat.lesson_group_lessons_left(uuid);
drop function if exists chat.lesson_group_clashes(uuid, timestamptz, timestamptz);
drop function if exists chat.learner_busy(uuid, timestamptz, timestamptz, uuid);
drop table if exists chat.lesson_substitute, chat.lesson_attendance;
delete from chat.lesson where group_id is not null;
alter table chat.lesson drop constraint lesson_trial_is_for_a_prospect;
alter table chat.lesson add constraint lesson_trial_is_for_a_prospect
  check ((kind = 'trial') = (prospect_id is not null) and (kind = 'trial') = (learner_id is null));
drop index if exists chat.lesson_group_one_per_occurrence;
alter table chat.lesson drop column group_slot_id, drop column group_id;
drop table if exists chat.lesson_group_credit, chat.lesson_group_pay, chat.lesson_group_slot, chat.lesson_group_member, chat.lesson_group;
-- chat.guard_lesson and chat.lesson_owes_makeup: restore the bodies of 20261219100000 and 20261210120000.
