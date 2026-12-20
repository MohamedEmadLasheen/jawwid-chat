-- Group lock when the package ends (owner, 2026-12-20). Supersedes how PD-63 stage 4 decided "closed".
--
-- WHY: stage 4 derived "closed" from the balance on every read and applied it only with SUBSCRIPTION_LOCK_ENFORCED on, which is
-- off in production, so a finished package never closed anything there. It also never touched the teacher, and a balance that
-- drifts (grace, corrections) could close or open a group with nobody acting.
--
-- NOW the lock is a stored fact, set by an event and cleared by an event:
--   locks    the moment the report of the package's LAST counted lesson is submitted (chat.lesson.outcome is written: attended
--            or an absence that costs a lesson), i.e. the balance reaches 0 or less -- chat.pd030_lesson_refreshes_access.
--            Also by the one-off admin command (chat.refresh_package_lock(child, true)).
--   unlocks  a renewal / new package (balance > 0 again), or exceptional lessons granted by chat.grant_extra_lessons.
--   re-locks after the last exceptional lesson's report, by the same rule.
-- The stored state is chat.package_lock; chat.learner_package_closed / chat.conversation_package_closed (stage 4's API
-- surface) now read it, so every existing consumer (send refusal, booking refusal, materializer hold, cards) follows.
--
-- WHAT THIS DOES NOT TOUCH: lessons, messages, subscriptions, the ledger, the PD-30 payment lock, chat.lesson_counts.
-- Rollback: db/rollback/20261224200000_chat_group_package_lock.down.sql.

set local lock_timeout = '5s';

create table chat.package_lock (
  learner_id       uuid primary key references chat.learner (id) on delete cascade,
  organization_id  uuid not null references chat.organization (id),
  state            text not null check (state in ('locked', 'open')),
  locked_at        timestamptz,
  -- Exceptional lessons: while set, the child may be taught until this many counted lessons are used in all.
  extra_until_used integer,
  changed_at       timestamptz not null default now()
);
comment on table chat.package_lock is
  'Group package lock: locked = the package ended (report of its last lesson submitted); open + extra_until_used = exceptional lessons running.';
alter table chat.package_lock enable row level security;
revoke all on chat.package_lock from public, anon, authenticated, chat_app;

create table chat.package_extra_grant (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  learner_id      uuid not null references chat.learner (id) on delete cascade,
  lessons         integer not null check (lessons between 1 and 100),
  reason          text not null check (length(btrim(reason)) between 1 and 500),
  granted_by      uuid not null references chat.staff (id),
  granted_at      timestamptz not null default now(),
  used_before     integer not null,
  until_used      integer not null
);
comment on table chat.package_extra_grant is
  'Exceptional lessons granted on a finished package, even unpaid. Insert-only ledger; chat.package_lock.extra_until_used is the running total.';
create index package_extra_grant_learner_idx on chat.package_extra_grant (learner_id, granted_at desc);
alter table chat.package_extra_grant enable row level security;
revoke all on chat.package_extra_grant from public, anon, authenticated, chat_app;

-- Who may grant: the child's primary supervisor, her standing backup, the department manager, the super admin.
create or replace function chat.can_grant_extra_lessons(p_staff uuid, p_learner uuid)
returns boolean
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  select exists (
    select 1 from chat.staff s
      join chat.learner l on l.organization_id = s.organization_id
     where s.id = p_staff and s.is_active and s.left_at is null and l.id = p_learner
       and (s.role = 'super_admin'
            or exists (select 1 from chat.learner_supervision ls
                        where ls.learner_id = l.id
                          and chat.staff_acts_for(s.id, ls.supervisor_id, now()) in ('self', 'backup', 'manager'))));
$$;

-- The standing lock of one child. p_may_lock = the caller is a lesson report (or the admin command): only then may it lock.
create or replace function chat.refresh_package_lock(p_learner uuid, p_may_lock boolean)
returns text
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_org      uuid;
  v_from     date;
  v_included integer;
  v_before   integer;
  v_used     integer;
  v_balance  integer;
  r          chat.package_lock%rowtype;
begin
  select l.organization_id into v_org from chat.learner l where l.id = p_learner;
  if v_org is null then
    return null;
  end if;
  select min(s.starts_on), sum(s.lessons_included)::integer, sum(s.lessons_used_before)::integer
    into v_from, v_included, v_before
    from chat.learner_subscription s where s.learner_id = p_learner and s.voided_at is null;
  if v_from is null then
    return null;
  end if;
  v_used := chat.learner_lessons_used(p_learner, v_from);
  v_balance := v_included - v_before - v_used;
  select * into r from chat.package_lock where learner_id = p_learner for update;

  if v_balance > 0 then
    -- A renewal (or any lesson back in the package) unlocks, and absorbs unused exceptional lessons.
    if r.learner_id is not null and (r.state = 'locked' or r.extra_until_used is not null) then
      update chat.package_lock set state = 'open', extra_until_used = null, changed_at = now() where learner_id = p_learner;
    end if;
    return 'open';
  end if;
  if not p_may_lock then
    return coalesce(r.state, 'open');
  end if;
  if r.state = 'locked' then
    return 'locked';
  end if;
  if r.extra_until_used is not null and v_used < r.extra_until_used then
    return 'open';
  end if;
  insert into chat.package_lock (learner_id, organization_id, state, locked_at, extra_until_used)
  values (p_learner, v_org, 'locked', now(), null)
  on conflict (learner_id) do update
    set state = 'locked', locked_at = now(), extra_until_used = null, changed_at = now();
  return 'locked';
end;
$$;

-- A report of a counted lesson locks (the report is the outcome being written); any outcome change may unlock.
create or replace function chat.pd030_lesson_refreshes_access()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  if new.learner_id is not null and new.kind <> 'trial' and new.outcome is distinct from old.outcome then
    perform chat.refresh_package_lock(new.learner_id, new.outcome is not null and chat.lesson_counts(new));
    perform chat.refresh_learner_access(new.learner_id);
  end if;
  return null;
end;
$$;

-- Stage 4's question, answered from the stored lock.
create or replace function chat.learner_package_closed(p_learner uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = chat, pg_temp
as $$
begin
  if not exists (
    select 1 from chat.learner l
     where l.id = p_learner
       and (chat.caller_is_server_side()
            or l.family_id in (select chat.current_contact_family_ids())
            or (chat.current_staff_id() is not null and l.organization_id = chat.current_organization_id()))) then
    return false;
  end if;
  if not exists (select 1 from chat.learner_subscription s where s.learner_id = p_learner and s.voided_at is null) then
    return false;
  end if;
  -- PD-63 stage 5: a child's study paused for a date range does not read as closed.
  if exists (
    select 1 from chat.learner_suspension z
     where z.learner_id = p_learner and z.status = 'active' and z.kind = 'temporary'
       and chat.pd030_today() >= z.starts_on and chat.pd030_today() < z.return_on) then
    return false;
  end if;
  -- PD-30 balance exception: a child the owner's roles let go on past the end of the package.
  if exists (select 1 from chat.subscription_exception e
              where e.learner_id = p_learner and e.revoked_at is null and e.valid_until >= chat.pd030_today()
                and e.kind in ('balance', 'both')) then
    return false;
  end if;
  return exists (select 1 from chat.package_lock k where k.learner_id = p_learner and k.state = 'locked');
end;
$$;

-- refresh_learner_access: unlock on renewal (never lock) before the events are written.
create or replace function chat.refresh_learner_access(p_learner uuid)
returns text
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_learner chat.learner%rowtype;
  cur       chat.learner_access%rowtype;
  c         record;
  v_changed boolean;
begin
  select * into v_learner from chat.learner where id = p_learner;
  if v_learner.id is null then
    return null;
  end if;
  insert into chat.learner_access (learner_id, organization_id, family_id)
  values (p_learner, v_learner.organization_id, v_learner.family_id)
  on conflict (learner_id) do nothing;
  select * into cur from chat.learner_access where learner_id = p_learner for update;
  select * into c from chat.compute_learner_access(p_learner);

  v_changed := cur.state is distinct from c.state
            or cur.reasons is distinct from c.reasons
            or (c.state = 'grace' and cur.grace_left is distinct from c.grace_left);

  if v_changed
     or (cur.organization_id, cur.family_id, cur.excepted, cur.balance, cur.grace_left,
         cur.overdue_instalment_id, cur.overdue_due_on)
        is distinct from
        (v_learner.organization_id, v_learner.family_id, c.excepted, c.balance, c.grace_left,
         c.overdue_instalment_id, c.overdue_due_on) then
    update chat.learner_access
       set organization_id = v_learner.organization_id,
           family_id = v_learner.family_id,
           state = c.state,
           reasons = c.reasons,
           excepted = c.excepted,
           balance = c.balance,
           grace_left = c.grace_left,
           overdue_instalment_id = c.overdue_instalment_id,
           overdue_due_on = c.overdue_due_on,
           changed_at = case when v_changed then now() else cur.changed_at end,
           computed_at = now()
     where learner_id = p_learner;
  end if;

  if v_changed then
    insert into chat.learner_access_event
      (organization_id, learner_id, family_id, from_state, to_state, reasons, grace_left,
       overdue_instalment_id, overdue_due_on)
    values
      (v_learner.organization_id, p_learner, v_learner.family_id, cur.state, c.state, c.reasons,
       c.grace_left, c.overdue_instalment_id, c.overdue_due_on);
  end if;
  -- Group package lock: a renewal unlocks here; only a lesson report (or the admin command) locks.
  perform chat.refresh_package_lock(p_learner, false);
  perform chat.refresh_package_events(p_learner);
  return c.state;
end;
$$;

-- Exceptional lessons: reopen the group for N more lessons; after the last one's report it locks again.
create or replace function chat.grant_extra_lessons(p_learner uuid, p_staff uuid, p_lessons integer, p_reason text)
returns integer
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_org      uuid;
  v_from     date;
  v_included integer;
  v_before   integer;
  v_used     integer;
  v_base     integer;
  v_until    integer;
  r          chat.package_lock%rowtype;
begin
  if p_lessons is null or p_lessons < 1 or p_lessons > 100 then
    raise exception 'extra lessons: a whole number from 1 to 100' using errcode = '22023';
  end if;
  if not chat.can_grant_extra_lessons(p_staff, p_learner) then
    raise exception 'extra lessons are granted by the child''s supervisor, her backup, the department manager or the super admin'
      using errcode = '42501';
  end if;
  select l.organization_id into v_org from chat.learner l where l.id = p_learner;
  -- ONE LOCK ORDER (as chat.pd030_lesson_locks_access_first): the child's access row, then the package lock.
  insert into chat.learner_access (learner_id, organization_id, family_id)
  select l.id, l.organization_id, l.family_id from chat.learner l where l.id = p_learner
  on conflict (learner_id) do nothing;
  perform 1 from chat.learner_access where learner_id = p_learner for update;
  select min(s.starts_on), sum(s.lessons_included)::integer, sum(s.lessons_used_before)::integer
    into v_from, v_included, v_before
    from chat.learner_subscription s where s.learner_id = p_learner and s.voided_at is null;
  if v_from is null then
    raise exception 'this child has no standing package' using errcode = '22023';
  end if;
  v_used := chat.learner_lessons_used(p_learner, v_from);
  select * into r from chat.package_lock where learner_id = p_learner for update;
  v_base := greatest(v_used, v_included - v_before, coalesce(r.extra_until_used, 0));
  v_until := v_base + p_lessons;
  insert into chat.package_extra_grant (organization_id, learner_id, lessons, reason, granted_by, used_before, until_used)
  values (v_org, p_learner, p_lessons, btrim(p_reason), p_staff, v_used, v_until);
  insert into chat.package_lock (learner_id, organization_id, state, locked_at, extra_until_used)
  values (p_learner, v_org, 'open', null, v_until)
  on conflict (learner_id) do update set state = 'open', extra_until_used = v_until, changed_at = now();
  perform chat.refresh_learner_access(p_learner);
  return v_until - v_used;
end;
$$;

-- Exceptional lessons still to teach (0 when none).
create or replace function chat.package_extras_left(p_learner uuid)
returns integer
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  select coalesce((
    select greatest(k.extra_until_used - chat.learner_lessons_used(p_learner,
             (select min(s.starts_on) from chat.learner_subscription s where s.learner_id = p_learner and s.voided_at is null)), 0)
      from chat.package_lock k
     where k.learner_id = p_learner and k.state = 'open' and k.extra_until_used is not null), 0);
$$;

revoke all on function chat.can_grant_extra_lessons(uuid, uuid) from public;
revoke all on function chat.refresh_package_lock(uuid, boolean) from public;
revoke all on function chat.grant_extra_lessons(uuid, uuid, integer, text) from public;
revoke all on function chat.package_extras_left(uuid) from public;
grant execute on function chat.can_grant_extra_lessons(uuid, uuid) to chat_app;
grant execute on function chat.refresh_package_lock(uuid, boolean) to chat_app;
grant execute on function chat.grant_extra_lessons(uuid, uuid, integer, text) to chat_app;
grant execute on function chat.package_extras_left(uuid) to chat_app;

-- PD-30's balance counts exceptional lessons still to teach (identical to 20261106160000 except the balance line).
create or replace function chat.compute_learner_access(
  p_learner uuid,
  out state text,
  out reasons text[],
  out excepted text[],
  out balance integer,
  out grace_left integer,
  out overdue_instalment_id uuid,
  out overdue_due_on date)
language plpgsql
stable
security definer
set search_path = chat, pg_temp
as $$
declare
  v_today    date := chat.pd030_today();
  v_grace    integer := chat.pd030_grace_lessons();
  v_family   uuid;
  v_from     date;
  v_included integer;
  v_before   integer;
  v_exc_bal  boolean;
  v_exc_due  boolean;
  v_in_grace boolean := false;
begin
  reasons := '{}';
  excepted := '{}';
  select l.family_id into v_family from chat.learner l where l.id = p_learner;

  select bool_or(e.kind in ('balance', 'both')), bool_or(e.kind in ('overdue', 'both'))
    into v_exc_bal, v_exc_due
    from chat.subscription_exception e
   where e.learner_id = p_learner and e.revoked_at is null and e.valid_until >= v_today;

  select min(s.starts_on), sum(s.lessons_included)::integer, sum(s.lessons_used_before)::integer
    into v_from, v_included, v_before
    from chat.learner_subscription s
   where s.learner_id = p_learner and s.voided_at is null;

  if v_from is not null then
    -- Group package lock: exceptional lessons granted by staff count as lessons left (chat.package_extras_left), so the child
    -- can be booked and taught them even with no payment behind them.
    -- package_extras_left counts down from the whole entitlement (package + extras) to the used lessons, so while any are left it IS
    -- the balance, whatever earlier extras have already been used.
    balance := v_included - v_before - chat.learner_lessons_used(p_learner, v_from);
    if chat.package_extras_left(p_learner) > 0 then
      balance := chat.package_extras_left(p_learner);
    end if;
    if balance <= 0 then
      grace_left := greatest(v_grace + balance, 0);
      if grace_left > 0 then
        v_in_grace := true;
      elsif coalesce(v_exc_bal, false) then
        excepted := excepted || 'balance'::text;
      else
        reasons := reasons || 'balance'::text;
      end if;
    end if;
  end if;

  select i.id, i.due_date into overdue_instalment_id, overdue_due_on
    from chat.family_instalment i
   where i.family_id = v_family
     -- D-2 (owner, 2026-11-06): only an instalment of THIS child's lesson
     -- package that stands -- the only kind payable in the app (R-4) -- pauses
     -- lessons. Matched on the package's child, so a row naming the package but
     -- no child (allowed by 20261106100000) still counts for that child only.
     and (i.learner_id is null or i.learner_id = p_learner)
     and i.lesson_subscription_id is not null
     and exists (select 1 from chat.learner_subscription s
                  where s.id = i.lesson_subscription_id and s.learner_id = p_learner and s.voided_at is null)
     and i.voided_at is null and i.paid_on is null
     and i.due_date < v_today
     and chat.pd030_overdue_from() is not null
     and i.due_date >= chat.pd030_overdue_from()
   order by i.due_date, i.created_at
   limit 1;
  if overdue_instalment_id is not null then
    if coalesce(v_exc_due, false) then
      excepted := excepted || 'overdue'::text;
      overdue_instalment_id := null;
      overdue_due_on := null;
    else
      reasons := reasons || 'overdue'::text;
    end if;
  end if;

  state := case when cardinality(reasons) > 0 then 'locked' when v_in_grace then 'grace' else 'open' end;
end;
$$;

-- Existing "closed" events of groups that are NOT locked under the new rule get a silent "reopened", so the event memory
-- matches the stored state and nobody is told "reopened" for a group that was never locked. The admin command locks them.
insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, applied_at)
select e.organization_id, e.learner_id, e.family_id, e.subscription_id, 'reopened', e.lessons_included, now()
  from chat.package_event e
 where e.kind = 'closed'
   and e.at = (select max(x.at) from chat.package_event x where x.learner_id = e.learner_id and x.kind in ('closed', 'reopened'));

-- Pushes. Parent: the owner's text. Teacher: the student's name (the generic push when they hide names on the lock screen).
insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('package_closed_parent', 'ar', 'Jawwid', 'انتهت باقتك. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.'),
    ('package_closed_parent', 'en', 'Jawwid', 'Your package has ended. Contact the supervisor to renew or to activate more lessons.'),
    ('package_stopped_teacher', 'ar', 'Jawwid', '{learner} متوقف لحين التجديد'),
    ('package_stopped_teacher', 'en', 'Jawwid', '{learner} is stopped until renewal')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

do $assert$
begin
  if (select count(*) from chat.notification_template where key in ('package_closed_parent', 'package_stopped_teacher')) < 4 then
    raise exception 'group package lock templates were not seeded';
  end if;
end
$assert$;
