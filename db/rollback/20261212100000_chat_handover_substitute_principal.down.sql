-- Rollback of 20261212100000_chat_handover_substitute_principal: staff_principals as 20261124100000_chat_dept_kind_audit.sql defines it
-- (self, an active backup's primary, a manager's department members). A handover substitute is then no longer a principal.
create or replace function chat.staff_principals(p_staff uuid, p_at timestamptz)
returns setof uuid
language sql
stable
as $$
  select p_staff
  union
  select b.primary_id from chat.supervisor_backup b
   where b.backup_id = p_staff and chat.backup_is_active(b.primary_id, p_staff, p_at)
  union
  select m.staff_id from chat.department_member m
    join chat.department d on d.id = m.department_id
   where d.manager_id = p_staff and chat.is_core_department_kind(d.kind);
$$;
