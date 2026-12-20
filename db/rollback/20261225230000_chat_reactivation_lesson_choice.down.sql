-- Rollback of 20261225230000 (deleted lessons stay deleted).
drop function if exists chat.delete_untaken_lessons(uuid, boolean);
alter table chat.family_schedule_hold drop constraint if exists family_schedule_hold_released_has_decision;
alter table chat.family_schedule_hold drop column if exists decided_at, drop column if exists decided_by, drop column if exists decision;
