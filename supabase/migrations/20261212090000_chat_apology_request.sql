-- PD-70: an apology from a parent or a teacher is a REQUEST that supervision performs.
--
-- Until now a parent's "apology" closed the lesson at once (and so counted against the child's monthly allowance the moment
-- it was sent), and a teacher's closed it too. From now on a parent or a teacher can only ASK. The request is a row here,
-- and on its own it changes nothing: no outcome on the lesson, no apology count (chat.lesson_sets_absence_basis fires on an
-- outcome, and none is written), no make-up owed (chat.lesson_owes_makeup reads the outcome), no warning. Supervision then
-- approves it -- which writes the apology exactly as a supervisor's own apology always did, so the count, the make-up and the
-- cards come from the one existing path -- or rejects it, and the lesson stays as it was.
--
-- WHAT THIS ADDS
--   chat.apology_request          one row per request: who asked, for which lesson, why, its status (pending / approved /
--                                 rejected), who decided and when, and the warning the requester was shown.
--   chat.message_card_kind        + lesson_apology_requested, lesson_apology_rejected (the approved one is the lesson's own
--                                 apology card, as for a supervisor's apology).
--   chat.apology_outlook(lesson)  REPLACED: now also counts the child's OTHER apology requests that are still waiting in the
--                                 same month, so the warning shown when a request is sent is true when requests are
--                                 queued ("if approving this one would make it the third").
--
-- NOT TOUCHED: any lesson, outcome, basis, package row or balance; chat.lesson_ruling (a family's apology AFTER the start is
-- still a ruling); the allowance (chat.config lessons.apology_allowance_per_month); the counting rule.
--
-- Rollback: db/rollback/20261212090000_chat_apology_request.down.sql (keeps the rows it holds in a renamed table).

set local lock_timeout = '5s';

create table chat.apology_request (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  -- No cascade: a lesson is never deleted, and neither is what was asked about it.
  lesson_id       uuid not null references chat.lesson (id),
  -- Whose absence: the student's (a parent asked) or the teacher's (the teacher asked).
  side            text not null check (side in ('student', 'teacher')),
  requested_by_kind text not null check (requested_by_kind in ('contact', 'teacher')),
  requested_by    uuid not null,
  requested_at    timestamptz not null default now(),
  -- The reason as chat.lesson_reason names it (a code) and/or the requester's own words.
  reason_code     text check (reason_code is null or length(btrim(reason_code)) between 1 and 60),
  reason_note     text check (reason_note is null or length(btrim(reason_note)) between 1 and 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  -- What the requester was shown when sending (chat.apology_outlook, a student's request only): the warning is data too.
  warned_used     integer check (warned_used is null or warned_used >= 0),
  warned_allowance integer check (warned_allowance is null or warned_allowance >= 0),
  warned_will_count boolean,
  decided_by      uuid references chat.staff (id),
  decided_at      timestamptz,
  decision_note   text check (decision_note is null or length(btrim(decision_note)) between 1 and 1000),
  -- decided_by is null for the system's own settlement: the lesson was recorded another way before supervision answered.
  constraint apology_request_decision_is_whole check (
    (status = 'pending') = (decided_at is null) and (status = 'pending' or decided_by is not null or decision_note is not null)),
  constraint apology_request_teacher_has_reason check (side = 'student' or reason_note is not null)
);

comment on table chat.apology_request is
  'PD-70: a parent''s or a teacher''s request that supervision excuse a lesson before its start. Pending changes nothing; approved writes the apology through the supervisor path; rejected leaves the lesson as it was.';

-- One request waits per lesson; a rejected one may be followed by another.
create unique index apology_request_one_pending on chat.apology_request (lesson_id) where status = 'pending';
create index apology_request_open_idx on chat.apology_request (organization_id, requested_at) where status = 'pending';
create index apology_request_lesson_idx on chat.apology_request (lesson_id, requested_at desc);

-- A decision is final: a request is never edited once decided, and never deleted.
create or replace function chat.guard_apology_request()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'an apology request is never deleted' using errcode = 'check_violation';
  end if;
  if old.status <> 'pending' then
    raise exception 'a decided apology request is never changed' using errcode = 'check_violation';
  end if;
  if new.lesson_id is distinct from old.lesson_id or new.side is distinct from old.side
     or new.requested_by is distinct from old.requested_by or new.reason_code is distinct from old.reason_code
     or new.reason_note is distinct from old.reason_note or new.warned_will_count is distinct from old.warned_will_count then
    raise exception 'an apology request keeps what was asked' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger apology_request_is_kept
  before update or delete on chat.apology_request
  for each row execute function chat.guard_apology_request();

insert into chat.message_card_kind (kind) values ('lesson_apology_requested'), ('lesson_apology_rejected') on conflict do nothing;

-- No request role touches it: only the API's own connection writes and reads.
alter table chat.apology_request enable row level security;
revoke all on chat.apology_request from public, anon, authenticated, chat_app;
revoke all on function chat.guard_apology_request() from public;

-- ---------------------------------------------------------------------------
-- The outlook, with the requests still waiting.
-- ---------------------------------------------------------------------------
-- used = the child's apologies already filed in the lesson's academy month (the rule chat.lesson_sets_absence_basis applies)
--      + the child's student-side requests still waiting for OTHER lessons of that month. Those may yet be approved, and
--      approval order is arrival order, so this request would come after them. will_count = used >= allowance.
create or replace function chat.apology_outlook(p_lesson uuid)
returns table (used integer, allowance integer, month date, will_count boolean)
language sql
stable
set search_path = chat, pg_temp
as $$
  select u.used,
         a.allowance,
         chat.academy_month(l.starts_at),
         u.used >= a.allowance
    from chat.lesson l
   cross join lateral (select chat.config_num('lessons.apology_allowance_per_month')::integer as allowance) a
   cross join lateral (
     select (select count(*)::integer
               from chat.lesson o
              where o.learner_id = l.learner_id and o.id <> l.id and o.kind <> 'trial'
                and o.absence_basis in ('apology_within_allowance', 'apology_over_allowance')
                and chat.academy_month(o.starts_at) = chat.academy_month(l.starts_at))
          + (select count(*)::integer
               from chat.apology_request r
               join chat.lesson o on o.id = r.lesson_id
              where r.status = 'pending' and r.side = 'student'
                and o.learner_id = l.learner_id and o.id <> l.id and o.kind <> 'trial'
                and o.outcome is null
                and chat.academy_month(o.starts_at) = chat.academy_month(l.starts_at)) as used) u
   where l.id = p_lesson and l.learner_id is not null and l.kind in ('regular', 'makeup');
$$;
revoke all on function chat.apology_outlook(uuid) from public;
grant execute on function chat.apology_outlook(uuid) to chat_app;
comment on function chat.apology_outlook(uuid) is
  'PD-70: how many apologies the lesson''s child has used in the lesson''s month (filed ones plus requests still waiting for other lessons), the allowance, and whether an apology for this lesson would count (be taken from the package, no make-up).';
