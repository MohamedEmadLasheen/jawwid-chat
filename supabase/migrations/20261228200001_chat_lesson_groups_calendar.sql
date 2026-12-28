-- PD-94 group lessons, the lesson side: the schedule (chat.calendar_lessons) and the report digest know a group lesson.
--
-- * chat.lesson_group_members_at(group, instant): the students a group lesson has (joined on or before its day, not left
--   before it). One definition for the schedule, the report and the clash flag. `left_on` is the last day the student is in.
-- * chat.calendar_lessons: the body of 20261226100000 unchanged for a private lesson or a trial; a group lesson stays while any
--   of its students is active (closed account, permanent suspension, package lock, stopped family hold -- per student).
-- * chat.report_digest_due: a group lesson without a report is ONE line of the teacher's daily list, named by the group.
-- Rollback: db/rollback/20261228200001_chat_lesson_groups_calendar.down.sql

create or replace function chat.lesson_group_members_at(p_group uuid, p_at timestamptz)
returns setof chat.lesson_group_member
language sql
stable
set search_path = chat, pg_temp
as $$
  select m.*
    from chat.lesson_group_member m
   where m.group_id = p_group
     and m.joined_on <= (p_at at time zone 'Africa/Cairo')::date
     and (m.left_on is null or m.left_on >= (p_at at time zone 'Africa/Cairo')::date);
$$;
revoke all on function chat.lesson_group_members_at(uuid, timestamptz) from public;
grant execute on function chat.lesson_group_members_at(uuid, timestamptz) to chat_app;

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
     and case when l.group_id is not null
              -- A GROUP lesson (PD-94) is ONE lesson of many students: it stays on the schedule while ANY of its students is
              -- active (each student is checked as a private lesson's learner is), and while it has no student yet or any more
              -- (the teacher's time is taken all the same).
              then not exists (select 1 from chat.lesson_group_members_at(l.group_id, l.starts_at))
                   or exists (
                     select 1 from chat.lesson_group_members_at(l.group_id, l.starts_at) gm
                       join chat.learner n on n.id = gm.learner_id
                       left join chat.family f on f.id = n.family_id
                      where n.purged_at is null and f.purged_at is null
                        and not exists (select 1 from chat.learner_suspension s
                                         where s.learner_id = gm.learner_id and s.kind = 'permanent' and s.status = 'active'
                                           and s.starts_on <= (l.starts_at at time zone 'Africa/Cairo')::date)
                        and not exists (select 1 from chat.package_lock p
                                         where p.learner_id = gm.learner_id and p.state = 'locked'
                                           and l.outcome is null and l.starts_at >= p.locked_at)
                        and not ((l.outcome is null or l.outcome in ('student_apology', 'teacher_apology'))
                                 and exists (select 1 from chat.family_schedule_hold h
                                              where h.family_id = n.family_id and h.released_at is null and l.starts_at >= h.hidden_from)))
              when l.learner_id is null then true
              else not exists (select 1 from chat.learner n
                                 left join chat.family f on f.id = n.family_id
                                where n.id = l.learner_id and (n.purged_at is not null or f.purged_at is not null))
               and not exists (select 1 from chat.learner_suspension s
                                where s.learner_id = l.learner_id and s.kind = 'permanent' and s.status = 'active'
                                  and s.starts_on <= (l.starts_at at time zone 'Africa/Cairo')::date)
               and not exists (select 1 from chat.package_lock p
                                where p.learner_id = l.learner_id and p.state = 'locked'
                                  and l.outcome is null and l.kind <> 'trial' and l.starts_at >= p.locked_at)
               -- A family whose account was stopped has an open hold (chat.family_schedule_hold): its lessons still to be
               -- taught (no outcome) from the stop on are off, and stay off after a reactivation until the hold is released.
               and not (l.kind <> 'trial' and (l.outcome is null or l.outcome in ('student_apology', 'teacher_apology'))
                        and exists (select 1 from chat.learner n
                                      join chat.family_schedule_hold h on h.family_id = n.family_id and h.released_at is null
                                     where n.id = l.learner_id and l.starts_at >= h.hidden_from))
         end;
$$;

revoke all on function chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz) from public;

create or replace function chat.report_digest_due(p_now timestamptz default now())
returns table (teacher_id uuid, organization_id uuid, local_day date, missing integer, names text[], oldest timestamptz)
language sql
stable
set search_path = chat, pg_temp
as $$
  with cfg as (select chat.config_num('lessons.report_digest_hour') as hour),
  t as (
    select te.id, te.organization_id,
           coalesce(chat.teacher_zone(te.id),
                    (select c.value #>> '{}' from chat.config c where c.key = 'schedule.timezone'),
                    'Africa/Cairo') as zone
      from chat.teacher te
     where te.is_active
  ), due as (
    select t.id, t.organization_id, (p_now at time zone t.zone)::date as day
      from t, cfg
     where cfg.hour between 0 and 23
       and extract(hour from (p_now at time zone t.zone)) >= cfg.hour
  )
  select d.id, d.organization_id, d.day, count(*)::int,
         array_agg(coalesce(lr.name, g.name, '') order by l.ends_at),
         min(l.ends_at)
    from due d
    join chat.lesson l on l.teacher_id = d.id and l.outcome is null and l.ends_at < p_now and l.kind <> 'trial'
    left join chat.learner lr on lr.id = l.learner_id
    left join chat.lesson_group g on g.id = l.group_id
   where not exists (select 1 from chat.report_digest r where r.teacher_id = d.id and r.local_day = d.day)
   group by d.id, d.organization_id, d.day;
$$;
revoke all on function chat.report_digest_due(timestamptz) from public;
grant execute on function chat.report_digest_due(timestamptz) to chat_app;
