-- Stopping a family's account takes its coming lessons off the schedule, and they stay off until a supervisor decides
-- (owner, 2026-12-20).
--
-- "إيقاف الحساب" (admin Accounts page) only sets chat.account.status to 'suspended' and closes the parent's sessions; it never
-- touched the lessons, and the 20261225200000 filter did not look at it, so a stopped family kept all its lessons drawn
-- (production: two accounts stopped on 2026-12-20, 57 drawn lessons). The data must stay: nothing is deleted.
--
-- A reactivation must NOT bring the lessons back by itself: the supervisor first chooses to continue the old remaining
-- lessons or to start new ones with new dates (a later request). So the hide is a record, not a reading of the account's
-- present status:
--   * chat.family_schedule_hold: one open row per family (released_at is null) with hidden_from = the stop time. A trigger on
--     chat.account opens it when a parent account becomes suspended or deactivated and the family has no parent account still
--     open (a second open parent keeps the schedule). Reactivating the account does not touch it.
--   * accounts stopped before this migration get their hold here (hidden_from = the last stop of the family).
--   * the later choice screen releases a hold (released_at) when the supervisor decides; until then the lessons stay hidden.
-- chat.calendar_lessons leaves out a lesson with no outcome that starts at or after hidden_from while the hold is open.
-- Lessons before the stop and any with an outcome stay on their days (teacher history and hours). Same body as 20261225200000
-- plus that one condition, still one inlinable SQL select (PD-38: no SET clause).
-- Rollback: db/rollback/20261225220000_chat_schedule_hides_stopped_accounts.down.sql

create table chat.family_schedule_hold (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  family_id       uuid not null references chat.family (id) on delete cascade,
  hidden_from     timestamptz not null,
  created_at      timestamptz not null default now(),
  released_at     timestamptz
);
create unique index family_schedule_hold_open_uq on chat.family_schedule_hold (family_id) where released_at is null;
comment on table chat.family_schedule_hold is
  'A family whose parent account was stopped: its lessons still to be taught from hidden_from are off the schedule until released_at is set by a supervisor''s decision. Never deleted lessons.';
alter table chat.family_schedule_hold enable row level security;
revoke all on chat.family_schedule_hold from public, anon, authenticated, chat_app;

create function chat.hold_schedule_of_stopped_account()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  insert into chat.family_schedule_hold (organization_id, family_id, hidden_from)
  select f.organization_id, f.id, coalesce(new.deactivated_at, now())
    from chat.family f
   where exists (select 1 from chat.contact c where c.family_id = f.id and c.is_active and c.account_id = new.id)
     and not exists (select 1 from chat.contact c join chat.account a on a.id = c.account_id
                      where c.family_id = f.id and c.is_active and a.status = 'active')
  on conflict (family_id) where released_at is null do nothing;
  return null;
end;
$$;
revoke all on function chat.hold_schedule_of_stopped_account() from public, anon, authenticated, chat_app;

create trigger account_stop_holds_schedule
  after update of status on chat.account
  for each row
  when (new.status in ('suspended', 'deactivated') and old.status is distinct from new.status)
  execute function chat.hold_schedule_of_stopped_account();

-- Accounts stopped before today.
insert into chat.family_schedule_hold (organization_id, family_id, hidden_from)
select f.organization_id, f.id, max(a.deactivated_at)
  from chat.family f
  join chat.contact c on c.family_id = f.id and c.is_active
  join chat.account a on a.id = c.account_id and a.status in ('suspended', 'deactivated') and a.deactivated_at is not null
 where not exists (select 1 from chat.contact c2 join chat.account a2 on a2.id = c2.account_id
                    where c2.family_id = f.id and c2.is_active and a2.status = 'active')
 group by f.organization_id, f.id
on conflict (family_id) where released_at is null do nothing;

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
               -- A family whose account was stopped has an open hold (chat.family_schedule_hold): its lessons still to be
               -- taught (no outcome) from the stop on are off, and stay off after a reactivation until the hold is released.
               and not (l.outcome is null and l.kind <> 'trial'
                        and exists (select 1 from chat.learner n
                                      join chat.family_schedule_hold h on h.family_id = n.family_id and h.released_at is null
                                     where n.id = l.learner_id and l.starts_at >= h.hidden_from))
         end;
$$;

revoke all on function chat.calendar_lessons(uuid, uuid[], timestamptz, timestamptz) from public;
