-- Stopping a family's account takes its coming lessons off the schedule (owner, 2026-12-20).
--
-- "إيقاف الحساب" (admin Accounts page) only sets chat.account.status to 'suspended' and closes the parent's sessions; it never
-- touched the lessons, and the 20261225200000 filter did not look at it, so a stopped family kept all its lessons drawn
-- (production: two accounts stopped on 2026-12-20, 57 drawn lessons). The data must stay: nothing is deleted.
--
-- A lesson with no outcome (still to be taught) whose start is at or after the stop time (account.deactivated_at) is out of the
-- calendar when the family has a stopped parent account (suspended or deactivated, so accounts stopped earlier are covered too)
-- and none still active. Lessons before the stop, and any with an outcome, stay on their days (teacher history and hours).
-- Reactivating clears deactivated_at: the lessons return in their times. Same body as 20261225200000 plus that one condition,
-- still one inlinable SQL select (PD-38: no SET clause).
-- Rollback: db/rollback/20261225220000_chat_schedule_hides_stopped_accounts.down.sql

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
               -- A stopped family account (status suspended or deactivated): the lessons still to be taught from the stop
               -- on are off. Only when the family has a stopped parent account and no parent account still open (a
               -- second parent keeps the schedule). Reactivation clears deactivated_at, and the lessons are back.
               and not (l.outcome is null and l.kind <> 'trial'
                        and exists (select 1 from chat.learner n
                                      join chat.contact c on c.family_id = n.family_id and c.is_active
                                      join chat.account a on a.id = c.account_id
                                     where n.id = l.learner_id and a.status in ('suspended', 'deactivated')
                                       and a.deactivated_at is not null and l.starts_at >= a.deactivated_at)
                        and not exists (select 1 from chat.learner n
                                          join chat.contact c on c.family_id = n.family_id and c.is_active
                                          join chat.account a on a.id = c.account_id
                                         where n.id = l.learner_id and a.status = 'active'))
         end;
$$;

revoke all on function chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz) from public;
