-- PD-101: a staff account made for someone who applied through the hiring form is linked to that application, exactly as a teacher's
-- account is (teacher_application.teacher_id). The app uses the link to show the new employee their hiring stage; an employee with no
-- application, or an account made without choosing one, has no link and sees nothing.
--
-- Additive and idempotent. Deliberately no foreign key: like planned_teacher_id this is history of the application, and a purge or an
-- anonymising of the staff account must never be blocked by, or cascade into, a hiring record. At most one application per account.
-- Rollback: db/rollback/20261231100000_chat_hiring_application_staff_link.down.sql
alter table chat.teacher_application add column if not exists staff_id uuid;
create unique index if not exists teacher_application_staff_uq on chat.teacher_application (staff_id) where staff_id is not null;
alter table chat.teacher_application drop constraint if exists teacher_application_staff_circle;
alter table chat.teacher_application add constraint teacher_application_staff_circle check (staff_id is null or circle = 'hiring');
