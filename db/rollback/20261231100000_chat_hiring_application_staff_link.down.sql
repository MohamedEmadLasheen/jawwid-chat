-- Rolls back PD-101: the link between a hiring application and the staff account made for it is dropped.
-- Accounts and applications are untouched; the new employee simply stops seeing a stage bar.
alter table chat.teacher_application drop constraint if exists teacher_application_staff_circle;
drop index if exists chat.teacher_application_staff_uq;
alter table chat.teacher_application drop column if exists staff_id;
