-- PD-74 phase 1: birthdays and join anniversaries -- the data, and the off switches.
--   * chat.person_occasion: one row per person (staff, teacher, parent contact, student): birth day + month (year
--     optional), the day they joined, and a personal off switch. One nullable foreign key per kind (never a polymorphic
--     uuid), exactly one set.
--   * chat.family_occasion_setting: a family's off switch (silences its parents and its children).
--   * Backfill: joined_on = the day the row was created, in the academy's own zone (Africa/Cairo); a teacher's recorded
--     chat.teacher_file.joined_on wins. A student's birth date is NOT copied: it stays in chat.learner_enrollment.birth_date,
--     read through one service (OccasionsService).
-- Read and written by the API only: the super admin and department managers (never a parent, a teacher or a student).
-- Row-level security: restrictive organization isolation plus super-admin / manager policies to `authenticated`.
-- NOT `for all to chat_app using (true)`.
-- Forward-only. Rollback: db/rollback/20261215100000_chat_person_occasion.down.sql (run it only after the API of this change is rolled back).
do $pre$
begin
  if to_regclass('chat.staff') is null or to_regclass('chat.teacher') is null or to_regclass('chat.contact') is null
     or to_regclass('chat.learner') is null or to_regclass('chat.family') is null or to_regclass('chat.teacher_file') is null then
    raise exception 'person_occasion precondition failed: identity tables missing';
  end if;
  if to_regprocedure('chat.current_organization_id()') is null or to_regprocedure('chat.current_staff_role()') is null then
    raise exception 'person_occasion precondition failed: session helper functions missing';
  end if;
end
$pre$;

create table if not exists chat.person_occasion (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  staff_id        uuid unique references chat.staff (id) on delete cascade,
  teacher_id      uuid unique references chat.teacher (id) on delete cascade,
  contact_id      uuid unique references chat.contact (id) on delete cascade,
  learner_id      uuid unique references chat.learner (id) on delete cascade,
  birth_month     smallint check (birth_month between 1 and 12),
  birth_day       smallint check (birth_day between 1 and 31),
  -- Optional, never required: a person who gives only day and month is greeted all the same.
  birth_year      smallint check (birth_year between 1900 and 2100),
  joined_on       date,
  -- backfill = copied by the migration; default = the person's created_at, read on the fly; admin = typed by an administrator.
  joined_source   text not null default 'admin' check (joined_source in ('backfill', 'admin')),
  -- This person is not greeted (birthday and anniversary).
  opted_out       boolean not null default false,
  updated_by      uuid references chat.staff (id) on delete set null,
  updated_at      timestamptz not null default now(),
  constraint person_occasion_one_subject check (num_nonnulls(staff_id, teacher_id, contact_id, learner_id) = 1),
  constraint person_occasion_birth_pair check ((birth_month is null) = (birth_day is null)),
  constraint person_occasion_birth_valid check (
    birth_day is null
    or birth_day <= case birth_month when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end
  ),
  constraint person_occasion_year_needs_date check (birth_year is null or birth_month is not null)
);

comment on table chat.person_occasion is
  'PD-74: a person''s birthday (day + month, year optional), the day they joined, and their own off switch. Staff-only reads; a student''s birth date is read from chat.learner_enrollment.';

create table if not exists chat.family_occasion_setting (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  family_id       uuid primary key references chat.family (id) on delete cascade,
  opted_out       boolean not null default false,
  updated_by      uuid references chat.staff (id) on delete set null,
  updated_at      timestamptz not null default now()
);

comment on table chat.family_occasion_setting is
  'PD-74: a family''s off switch for birthday and anniversary greetings (its parents and its children).';

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table chat.person_occasion enable row level security;
alter table chat.family_occasion_setting enable row level security;

drop policy if exists person_occasion_organization_isolation on chat.person_occasion;
create policy person_occasion_organization_isolation on chat.person_occasion
  as restrictive for all
  using (organization_id = chat.current_organization_id())
  with check (organization_id = chat.current_organization_id());

drop policy if exists family_occasion_setting_organization_isolation on chat.family_occasion_setting;
create policy family_occasion_setting_organization_isolation on chat.family_occasion_setting
  as restrictive for all
  using (organization_id = chat.current_organization_id())
  with check (organization_id = chat.current_organization_id());

drop policy if exists person_occasion_read_by_managers on chat.person_occasion;
create policy person_occasion_read_by_managers on chat.person_occasion
  for select to authenticated
  using (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

drop policy if exists person_occasion_written_by_managers on chat.person_occasion;
create policy person_occasion_written_by_managers on chat.person_occasion
  for insert to authenticated
  with check (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

drop policy if exists person_occasion_updated_by_managers on chat.person_occasion;
create policy person_occasion_updated_by_managers on chat.person_occasion
  for update to authenticated
  using (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false))
  with check (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

drop policy if exists family_occasion_setting_read_by_managers on chat.family_occasion_setting;
create policy family_occasion_setting_read_by_managers on chat.family_occasion_setting
  for select to authenticated
  using (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

drop policy if exists family_occasion_setting_written_by_managers on chat.family_occasion_setting;
create policy family_occasion_setting_written_by_managers on chat.family_occasion_setting
  for insert to authenticated
  with check (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

drop policy if exists family_occasion_setting_updated_by_managers on chat.family_occasion_setting;
create policy family_occasion_setting_updated_by_managers on chat.family_occasion_setting
  for update to authenticated
  using (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false))
  with check (coalesce(chat.current_staff_role() in ('super_admin', 'manager'), false));

grant select, insert, update on chat.person_occasion, chat.family_occasion_setting to authenticated, chat_app;
grant select, insert, update, delete on chat.person_occasion, chat.family_occasion_setting to service_role;

-- ---------------------------------------------------------------------------
-- Backfill: joined_on from created_at (the academy's own day). Idempotent.
-- ---------------------------------------------------------------------------
insert into chat.person_occasion (organization_id, staff_id, joined_on, joined_source)
select s.organization_id, s.id, (s.created_at at time zone 'Africa/Cairo')::date, 'backfill'
  from chat.staff s
on conflict (staff_id) do nothing;

insert into chat.person_occasion (organization_id, teacher_id, joined_on, joined_source)
select t.organization_id, t.id, coalesce(f.joined_on, (t.created_at at time zone 'Africa/Cairo')::date), 'backfill'
  from chat.teacher t
  left join chat.teacher_file f on f.teacher_id = t.id
on conflict (teacher_id) do nothing;

insert into chat.person_occasion (organization_id, contact_id, joined_on, joined_source)
select c.organization_id, c.id, (c.created_at at time zone 'Africa/Cairo')::date, 'backfill'
  from chat.contact c
on conflict (contact_id) do nothing;

insert into chat.person_occasion (organization_id, learner_id, joined_on, joined_source)
select l.organization_id, l.id, (l.created_at at time zone 'Africa/Cairo')::date, 'backfill'
  from chat.learner l
on conflict (learner_id) do nothing;

do $assert$
begin
  if to_regclass('chat.person_occasion') is null or to_regclass('chat.family_occasion_setting') is null then
    raise exception 'person_occasion tables were not created';
  end if;
  if exists (select 1 from chat.staff s where not exists (select 1 from chat.person_occasion o where o.staff_id = s.id)) then
    raise exception 'person_occasion backfill left a staff member without a row';
  end if;
end
$assert$;
