-- The schedule never shows a lesson of an account that is closed (owner, 2026-12-20).
--
-- THE BUG. chat.calendar_lessons -- the one definition of "the lessons that hold calendar time", read by the window, the
-- month, the stats, the capacity (booked / empty / free time) and find-free -- looked only at the lesson. "Delete account
-- completely" (PD-73) deliberately KEEPS the lessons that have an outcome or have begun (the records about a teacher), so the
-- family's shell survived with its lessons, and the schedule kept drawing them under "حساب محذوف" (production, 2026-12-20:
-- 3 deleted families, 5 children, 32 lessons, 10 of them drawn). The same gap held for a child who was stopped for good
-- (their future lessons stay in the table as "paused") and for a child whose package is locked (their future open lessons
-- stay open).
--
-- THE FIX is here, on the read side, so it holds the moment the account changes and for every path that closes one
-- (nothing has to remember to void lessons): a lesson is out of the calendar when its child
--   * has been deleted (learner.purged_at), or their family has (family.purged_at);
--   * has been stopped for good (an active 'permanent' suspension that has started) -- from its start day on;
--   * has a locked package (chat.package_lock) -- its lessons still to be taught (no outcome) from the lock on. A renewal
--     unlocks the package and they are on the schedule again.
-- A temporary pause is NOT hidden: its lessons are drawn as paused, by design. The lessons themselves are never touched
-- (they are records: payroll, reports, history read them); only what the calendar draws and counts changes.
--
-- Written as one inlinable SQL select (see PD-38: no SET clause, or the index scan is lost).
-- Rollback: db/rollback/20261225200000_chat_schedule_hides_closed_accounts.down.sql

create or replace function chat.calendar_lessons(p_org uuid, p_teachers uuid[], p_from timestamptz, p_to timestamptz)
returns setof chat.lesson
language sql
stable
as $$
  select l.*
    from chat.lesson l
   where l.organization_id = p_org
     and (p_teachers is null or l.teacher_id = any (p_teachers))
     -- A lesson lasts at most 4 hours (lesson_has_a_duration): the index bounds the scan.
     and l.starts_at >= p_from - interval '4 hours' and l.starts_at < p_to
     and l.ends_at > p_from
     and chat.calendar_status(l.kind, l.outcome) <> 'void'
     -- CASE, not AND: with a NULL outcome `NOT (NULL AND EXISTS ...)` still
     -- runs the subquery, once per lesson of the window (17 s for a month of
     -- 100 teachers). Only a system hold ever asks.
     and case when l.outcome = 'suspended' and l.outcome_by_kind = 'system' and l.schedule_slot_id is not null
              then not exists (select 1 from chat.lesson x
                                where x.schedule_slot_id = l.schedule_slot_id and x.starts_at = l.starts_at
                                  and x.id <> l.id and (x.outcome is null or x.outcome <> 'suspended'))
              else true end
     -- A closed account has nothing on the schedule. A trial (no learner yet) has no account to close.
     and case when l.learner_id is null then true
              else not exists (select 1 from chat.learner n
                                 left join chat.family f on f.id = n.family_id
                                where n.id = l.learner_id and (n.purged_at is not null or f.purged_at is not null))
               and not exists (select 1 from chat.learner_suspension s
                                where s.learner_id = l.learner_id and s.kind = 'permanent' and s.status = 'active'
                                  and s.starts_on <= (l.starts_at at time zone 'Africa/Cairo')::date)
               and not exists (select 1 from chat.package_lock p
                                where p.learner_id = l.learner_id and p.state = 'locked'
                                  and l.outcome is null and l.kind <> 'trial' and l.starts_at >= p.locked_at)
         end;
$$;

revoke all on function chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz) from public;
