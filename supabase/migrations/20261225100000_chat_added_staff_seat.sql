-- Staff brought into a student / family group by its supervisor, who later leave by themselves.
--
-- A staff member with no standing of their own in a group (a Teachers supervision account, any other department) is
-- added to it by whoever manages its members. The add writes the person's live, visible member row AND a seat of this
-- new reason, because a plain member row of a non-staff group grants no access (chat.staff_conversation_access: only
-- the PD-8 standing and a granting seat do). The seat also keeps the person through a group re-sync (a reconcile
-- never ends a seat) and lets them leave on their own, which ends only their own member row.
--
-- The seat holds exactly while the member row is live (the supervisor removing the person ends the row, and the
-- close_seat_with_member trigger ends the seat), so no standing is needed to stay. Never idle-swept (idle_days 0):
-- the person was asked in to handle a problem and leaves when it is handled.
--
-- Rollback (forward-only in practice): update chat.conversation_seat set left_at = now(), left_kind = 'removed'
-- where reason = 'added' and left_at is null; delete from chat.seat_reason where reason = 'added';
-- drop function chat.seat_eligible_added(uuid, uuid, timestamptz);

create or replace function chat.seat_eligible_added(p_staff uuid, p_conversation uuid, p_at timestamptz)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
      from chat.conversation c
      join chat.staff s on s.id = p_staff and s.organization_id = c.organization_id
                       and s.is_active and s.left_at is null
      join chat.conversation_member m on m.conversation_id = c.id and m.actor_id = p_staff
                       and m.actor_kind = 'staff' and m.left_at is null
     where c.id = p_conversation and c.archived_at is null
       and c.type in ('student_group', 'family_group'));
$$;

insert into chat.seat_reason (reason, grants_access, allowed_in_direct, eligibility_fn, idle_days) values
  ('added', true, false, 'chat.seat_eligible_added(uuid, uuid, timestamptz)'::regprocedure, 0);

revoke all on function chat.seat_eligible_added(uuid, uuid, timestamptz) from public;
