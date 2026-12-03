-- Rollback of 20261203100000_chat_general_departments.sql.
-- REFUSES (the constraint cannot be restored) while any department of the super admin's own exists: delete those first.
alter table chat.department drop constraint if exists department_kind_check;
alter table chat.department
  add constraint department_kind_check check (kind in ('operations', 'teachers', 'sales'));
