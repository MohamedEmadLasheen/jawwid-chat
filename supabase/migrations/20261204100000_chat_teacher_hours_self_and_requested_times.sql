-- Teacher working hours, end to end (owner, 2026-12-04).
--
-- 1. A teacher enters their OWN working hours. chat.teacher_availability.created_by was a NOT NULL reference to
--    chat.staff, so only staff could write a window. A window is now written either by a staff member
--    (created_by) or by the teacher it belongs to (created_by_teacher = teacher_id); exactly one of the two.
-- 2. The weekly times typed on the registration form are KEPT. When setting them fails (the teacher has no hours
--    yet, or the time is not free) they used to be dropped. chat.learner_requested_time holds them until the
--    teacher's hours make them possible, and the API applies them then.
-- Idempotent and forward-compatible: the previous API only ever writes created_by, which still works.

-- ---------------------------------------------------------------------------
-- 1. A teacher writes their own hours
-- ---------------------------------------------------------------------------
alter table chat.teacher_availability alter column created_by drop not null;

alter table chat.teacher_availability
  add column if not exists created_by_teacher uuid references chat.teacher (id);

alter table chat.teacher_availability drop constraint if exists teacher_availability_has_one_writer;
alter table chat.teacher_availability
  add constraint teacher_availability_has_one_writer
  check ((created_by is not null) <> (created_by_teacher is not null));

create or replace function chat.guard_teacher_availability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'an availability window is replaced, never edited' using errcode = 'check_violation';
  end if;
  if not chat.is_time_zone(new.timezone) then
    raise exception 'unknown time zone %', new.timezone using errcode = 'check_violation';
  end if;
  if not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id) then
    raise exception 'availability belongs to the teacher''s organization' using errcode = 'insufficient_privilege';
  end if;
  if new.created_by is not null
     and not exists (select 1 from chat.staff s where s.id = new.created_by and s.organization_id = new.organization_id) then
    raise exception 'availability belongs to the teacher''s organization' using errcode = 'insufficient_privilege';
  end if;
  -- A teacher may write only their own hours.
  if new.created_by_teacher is not null and new.created_by_teacher <> new.teacher_id then
    raise exception 'a teacher writes only their own working hours' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from chat.teacher_availability a
              where a.teacher_id = new.teacher_id and a.timezone <> new.timezone) then
    raise exception 'one teacher keeps one time zone' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The weekly times requested at registration
-- ---------------------------------------------------------------------------
create table if not exists chat.learner_requested_time (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references chat.organization (id),
  learner_id       uuid not null references chat.learner (id) on delete cascade,
  weekday          smallint not null check (weekday between 1 and 7),
  start_minute     integer not null check (start_minute between 0 and 1439),
  duration_minutes integer not null check (duration_minutes between 15 and 240),
  -- The staff member who entered the form: the times are applied on their behalf once the teacher has hours.
  requested_by     uuid not null references chat.staff (id),
  reason           text,
  created_at       timestamptz not null default now(),
  unique (learner_id, weekday, start_minute)
);
create index if not exists learner_requested_time_learner_idx on chat.learner_requested_time (learner_id);

comment on table chat.learner_requested_time is
  'The weekly times typed at registration that could not be set yet (no working hours, or not free). Kept, shown to staff, and applied by the API when the teacher''s hours are saved; deleted once they become regular times.';

alter table chat.learner_requested_time enable row level security;
revoke all on chat.learner_requested_time from public, anon, authenticated, chat_app;
