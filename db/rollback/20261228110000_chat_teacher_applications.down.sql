-- Rollback of 20261228110000_chat_teacher_applications.sql. Drops every applicant record; export first if any real applications exist.
drop function if exists chat.seed_teacher_application_defaults(uuid);
drop table if exists chat.teacher_application_message;
drop table if exists chat.teacher_application_event;
drop table if exists chat.teacher_application_file;
drop table if exists chat.teacher_application;
drop table if exists chat.teacher_application_text;
drop table if exists chat.teacher_application_question;
delete from chat.notification_template where key = 'teacher_application_stage';
drop function if exists chat.teacher_application_freeze();
