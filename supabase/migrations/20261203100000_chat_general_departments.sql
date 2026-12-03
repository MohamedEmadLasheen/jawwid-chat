-- The super admin creates departments of his own (owner, 2026-12-03). Until now chat.department.kind was one
-- of three (operations, teachers, sales), one row per kind per organization. A department of his own takes the
-- kind 'general:<slug>': every such kind is its own value, so `unique (organization_id, kind)` (and every
-- ON CONFLICT (organization_id, kind) in the code) still holds, while chat.is_core_department_kind() stays false
-- for it -- no built-in workflow semantics and no tier-default access (M2). Forward-only.

alter table chat.department drop constraint if exists department_kind_check;
alter table chat.department
  add constraint department_kind_check
  check (kind in ('operations', 'teachers', 'sales') or kind ~ '^general:[a-z0-9][a-z0-9-]{0,59}$');
