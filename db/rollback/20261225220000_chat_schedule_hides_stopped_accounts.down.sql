-- Rollback of 20261225220000: back to the 20261225200000 definition (closed-account filter only), and the hold record is dropped.
drop trigger if exists account_stop_holds_schedule on chat.account;
drop function if exists chat.hold_schedule_of_stopped_account();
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

drop table if exists chat.family_schedule_hold;
