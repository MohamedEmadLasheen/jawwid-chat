-- Rollback of 20261215170000_chat_auto_triggers.sql. Run ONLY after the API of this change is rolled back.
delete from chat.notification_rule where key = 'trial_owner_t30m';
delete from chat.notification_template where key in (
  'inbox.lesson_cancelled_parent','lesson_cancelled_parent_named','lesson_cancelled_parent',
  'inbox.lesson_cancelled_teacher','lesson_cancelled_teacher_named','lesson_cancelled_teacher',
  'inbox.teacher_leave_parent','teacher_leave_parent_named','teacher_leave_parent',
  'inbox.lesson_absent_parent','lesson_absent_parent_named','lesson_absent_parent',
  'inbox.trial_reminder_owner','trial_reminder_owner_named','trial_reminder_owner');
