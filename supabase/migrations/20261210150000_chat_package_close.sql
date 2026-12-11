-- PD-63 stage 4: a package that reaches zero closes the group to the parent; a renewal reopens it; the family is told once
-- before the last lesson.
--
-- WHAT THIS ADDS (nothing existing is dropped or rewritten except chat.refresh_learner_access, below):
--   chat.learner_package_closed(learner)        true when the child has a standing package, its balance is 0 or less
--                                               (counted lessons: chat.lesson_counts) and no active 'balance' exception.
--                                               Computed NOW from the inputs, like chat.learner_lesson_lock: a renewal that
--                                               lands in a request opens the group in that request.
--   chat.conversation_package_closed(conv)      a family or student group is closed when every child in it that HAS a package
--                                               is closed (and at least one has). A sibling with lessons left keeps it open.
--   chat.package_event                          one row per closing, reopening and last-lesson notice, applied exactly once
--                                               by the API (claim FOR UPDATE SKIP LOCKED, like chat.learner_access_event).
--                                               A last-lesson notice is unique per (child, package) -- never one per lesson,
--                                               and a restart cannot repeat it: the row is the memory.
--   chat.refresh_package_events(learner)        writes those rows; called at the end of chat.refresh_learner_access, which
--                                               every ledger / lesson / exception write already calls in its own transaction.
--   chat.message_card_kind                      + package_closed, package_reopened, package_last_lesson.
--   chat.notification_template                  + package_last_lesson (ar, en).
--
-- WHAT THIS DOES NOT TOUCH: lessons, messages, subscriptions, the ledger, chat.learner_access's columns, the PD-30 lock
-- (chat.compute_learner_access / chat.learner_lesson_lock), the grace lessons, and the stored data of any child. Whether
-- anything is refused or announced is the API's, behind SUBSCRIPTION_LOCK_ENFORCED; with it off the rows are recorded and
-- marked applied unseen. Rollback: db/rollback/20261210150000_chat_package_close.down.sql.

set local lock_timeout = '5s';

insert into chat.message_card_kind (kind) values ('package_closed'), ('package_reopened'), ('package_last_lesson')
on conflict do nothing;

insert into chat.notification_template (key, locale, version, title, body) values
  ('package_last_lesson', 'ar', 1, 'جَوِّد', 'بقيت حصة واحدة في باقة {learner}. جدّدوا الباقة قبل {renew_by} حتى لا تتوقف المحادثة.'),
  ('package_last_lesson', 'en', 1, 'Jawwid', 'One lesson is left in {learner}''s package. Renew before {renew_by} so the group does not close.')
on conflict (key, locale, version) do nothing;

create or replace function chat.learner_package_closed(p_learner uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = chat, pg_temp
as $$
declare
  v_balance integer;
  v_exc     boolean;
begin
  -- As chat.learner_lesson_lock: a request role learns only about a child it may see (its own family's, or -- staff --
  -- its organization's); the server-side path asks about any child.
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
  select a.balance into v_balance from chat.compute_learner_access(p_learner) a;
  if v_balance is null or v_balance > 0 then
    return false;
  end if;
  select coalesce(bool_or(e.kind in ('balance', 'both')), false) into v_exc
    from chat.subscription_exception e
   where e.learner_id = p_learner and e.revoked_at is null and e.valid_until >= chat.pd030_today();
  return not v_exc;
end;
$$;

create or replace function chat.conversation_package_closed(p_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = chat, pg_temp
as $$
  with conv as (
    select c.id, c.family_id, c.learner_id from chat.conversation c
     where c.id = p_conversation and c.type in ('family_group', 'student_group')
  ), named as (
    select cl.learner_id from chat.conversation_learner cl join conv on conv.id = cl.conversation_id
    union
    select conv.learner_id from conv where conv.learner_id is not null
  ), children as (
    select learner_id from named
    union
    select l.id from chat.learner l join conv on conv.family_id = l.family_id
     where not exists (select 1 from named)
  ), with_package as (
    select ch.learner_id from children ch
     where exists (select 1 from chat.learner_subscription s where s.learner_id = ch.learner_id and s.voided_at is null)
  )
  select exists (select 1 from with_package)
     and not exists (select 1 from with_package w where not chat.learner_package_closed(w.learner_id));
$$;

create table chat.package_event (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references chat.organization (id),
  learner_id       uuid not null references chat.learner (id) on delete cascade,
  family_id        uuid not null references chat.family (id) on delete cascade,
  -- The package the event is about: the child's newest standing subscription when it was written.
  subscription_id  uuid not null,
  kind             text not null check (kind in ('closed', 'reopened', 'last_lesson')),
  lessons_included integer,
  -- last_lesson: the day the last lesson is expected (the next one on the calendar, else the package's end).
  renew_by         date,
  at               timestamptz not null default clock_timestamp(),
  applied_at       timestamptz
);
comment on table chat.package_event is
  'PD-63 stage 4: a package closed, reopened, or has one lesson left. applied_at: the cards and push went out (or none were due).';
create index package_event_pending_idx on chat.package_event (at) where applied_at is null;
create index package_event_learner_idx on chat.package_event (learner_id, at desc);
-- One last-lesson notice per package, whatever happens to the process or the balance afterwards.
create unique index package_event_last_lesson_once on chat.package_event (learner_id, subscription_id) where kind = 'last_lesson';

alter table chat.package_event enable row level security;
revoke all on chat.package_event from public, anon, authenticated, chat_app;

create or replace function chat.refresh_package_events(p_learner uuid)
returns void
language plpgsql
volatile
security definer
set search_path = chat, pg_temp
as $$
declare
  v_learner  chat.learner%rowtype;
  v_key      uuid;
  v_included integer;
  v_left     integer;
  v_closed   boolean;
  v_last     text;
  v_renew    date;
begin
  select * into v_learner from chat.learner where id = p_learner;
  if v_learner.id is null then
    return;
  end if;
  select s.id into v_key from chat.learner_subscription s
   where s.learner_id = p_learner and s.voided_at is null
   order by s.created_at desc, s.id desc limit 1;
  if v_key is null then
    return;
  end if;
  select a.balance into v_left from chat.compute_learner_access(p_learner) a;
  select sum(s.lessons_included)::integer into v_included from chat.learner_subscription s
   where s.learner_id = p_learner and s.voided_at is null;
  v_closed := chat.learner_package_closed(p_learner);

  select e.kind into v_last from chat.package_event e
   where e.learner_id = p_learner and e.kind in ('closed', 'reopened')
   order by e.at desc, e.id desc limit 1;
  if v_closed and v_last is distinct from 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'closed', v_included);
  elsif not v_closed and v_last = 'closed' then
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'reopened', v_included);
  end if;

  if v_left = 1 then
    select coalesce(
             (select (l.starts_at at time zone chat.pd030_zone())::date from chat.lesson l
               where l.learner_id = p_learner and l.kind in ('regular', 'makeup') and l.outcome is null
                 and l.starts_at > now()
               order by l.starts_at limit 1),
             (select (s.starts_on + make_interval(months => coalesce(s.plan_months, 1)))::date - 1
                from chat.learner_subscription s where s.id = v_key))
      into v_renew;
    insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, lessons_included, renew_by)
    values (v_learner.organization_id, p_learner, v_learner.family_id, v_key, 'last_lesson', v_included, v_renew)
    on conflict do nothing;
  end if;
end;
$$;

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

  -- Written only when something differs, so the minute's sweep over every
  -- child is reads, not a write per row.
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
  -- PD-63 stage 4 (package close): the same transaction records a closing, a reopening and the last-lesson notice.
  perform chat.refresh_package_events(p_learner);
  return c.state;
end;
$$;

revoke all on function chat.learner_package_closed(uuid) from public;
revoke all on function chat.conversation_package_closed(uuid) from public;
revoke all on function chat.refresh_package_events(uuid) from public;
grant execute on function chat.learner_package_closed(uuid) to chat_app;
grant execute on function chat.conversation_package_closed(uuid) to chat_app;
