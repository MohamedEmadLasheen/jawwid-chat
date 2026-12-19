-- PD-70 / DEC-26: a shift-handover substitute works as the primary supervisor for the primary's classes, for as long as the handover lives.
--
-- Until now a handover (PD-61) reached the substitute through the CHAT functions only (chat.handover_primary, chat.active_substitution,
-- chat.staff_conversation_access, chat.staff_visible_conversation_ids). She was never one of the primary's PD-8 PRINCIPALS, so every
-- check outside chat -- the lesson acts (the apology, the excuse, the report fixes, the make-up, the package panel), the supervisor's
-- calendar and student directory, the teacher-change candidates, the schedule rule, supervision cases and the Operations scope -- asked
-- "is this child's supervisor one of my principals?" and answered no. A PD-33 backup (chat.supervisor_backup) already passed all of them.
--
-- Fix: chat.staff_principals(staff, at) also returns the primary of every LIVE handover the staff member holds. Nothing else changes:
--   * chat.staff_acts_for is NOT changed: the substitute is still not a 'backup' there, so what only a backup/manager may do through it
--     (approvals, moderation, membership -- owner, 2026-12-08: "read + write, never moderation, membership or approvals") stays closed;
--   * chat.staff_reaches_family is NOT changed: she opens no NEW parent conversation under her own name (the parent would see her);
--   * the parent mask is untouched: it is decided by chat.active_substitution, not by principals.
--
-- Scope: exactly the classes the primary supervises (chat.learner_supervision.supervisor_id = the primary), as the primary's own
-- checks give them. Live: the row is read on every call; chat.shift_handover.ended_at ends it, with no job and no cache, so every
-- extra right drops back with the next request.
-- Forward-only. Rollback: db/rollback/20261212100000_chat_handover_substitute_principal.down.sql.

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
   where d.manager_id = p_staff and chat.is_core_department_kind(d.kind)
  union
  -- PD-70: the primary of a live shift handover this person holds. The same liveness chat.handover_primary applies.
  select h.primary_staff_id from chat.shift_handover h
    join chat.staff sub on sub.id = h.substitute_staff_id
    join chat.staff pri on pri.id = h.primary_staff_id
   where h.substitute_staff_id = p_staff
     and h.ended_at is null and h.created_at <= p_at
     and sub.is_active and sub.left_at is null and sub.role in ('admin', 'coverage')
     and pri.is_active and pri.left_at is null;
$$;
