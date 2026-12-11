-- PD-69 (owner, 2026-12-09): every conversation has a call button, and anyone who can open it can call in it.
--
-- The finance, technical and academic roles (the `legacy_department` tier, no department placement) held no calls.use,
-- so even a role that is later allowed into a conversation would be refused at the route. They now hold it, like every
-- other staff tier. Nothing else changes in the database: a call's type is a column, and a group call already takes
-- any number of seats (chat.assert_call_br1 limits only a DIRECT call to two).
--
-- Additive: one bundle row. No existing row is touched. Reversible: db/rollback/20261209160000_chat_calls_every_staff_role.down.sql.

select set_config('chat.pd040_catalogue_change', 'on', true);
-- BEGIN GENERATED calls catalogue rows -- by test/unit/authorization/pd040-catalogue-seed.spec.ts; do not edit
insert into chat.legacy_permission_bundle (tier, department_kind, permission_key) values
  ('legacy_department', 'none', 'calls.use');
-- END GENERATED calls catalogue rows
select set_config('chat.pd040_catalogue_change', 'off', true);
