-- PD-82 Accounts phase 6: the payroll engine (المرتبات, automatic).
--
--   * One payslip per payee (a teacher, or a staff member of a department) per month. A DRAFT slip is not stored: the API computes it
--     from the data on every read, so it cannot drift. APPROVING stores a frozen snapshot (lines, net, the USD rate and amount) in
--     chat.payroll_slip; PAID is a second step. Only the owner un-approves (reason required; the slip row goes, a history row keeps
--     who, when, why and the old lines). A locked month freezes everything.
--   * Inputs the manager ticks or types (never calculates): chat.payroll_payee (full/part-time marker, and for staff the fixed monthly
--     salary), chat.payroll_month_input (KPI hit), chat.payroll_line (a bonus or a deduction with a reason), chat.payroll_name_request
--     (the student asked for the teacher by name), chat.payroll_advance (+ its installments, recorded when a slip is approved).
--   * Rates live in chat.config 'payroll.rates' (owner-editable): KPI USD 20 full-time / 10 part-time, hourly KPI +10 EGP, name request
--     +10 EGP. Every amount is an integer in minor units.
--   * Server-only tables (as PD-18): row-level security on, nothing granted to the request roles.
-- Forward-only. Rollback: db/rollback/20261221100000_chat_payroll_engine.down.sql (run it only after the API of this change is rolled back).

insert into chat.config (key, value, scope, description)
values ('payroll.rates',
        jsonb_build_object('kpi_full_usd_minor', 2000, 'kpi_part_usd_minor', 1000, 'hourly_kpi_egp_minor', 1000, 'name_request_egp_minor', 1000),
        'global',
        'PD-82 payroll rates, integer minor units: KPI bonus USD for full/part-time staff, hourly KPI +EGP per hour, name-request +EGP per lesson.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- The people who are paid
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_payee (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  teacher_id      uuid unique references chat.teacher (id),
  staff_id        uuid unique references chat.staff (id),
  dept            text not null check (dept in ('teaching', 'sales', 'operations', 'supervision', 'marketing')),
  -- Full-time (8h) or part-time (4h): decides the KPI bonus of a fixed-salary payee. Null: not set yet.
  time_kind       text check (time_kind in ('full', 'part')),
  -- Staff only: the fixed monthly salary (a teacher's terms are PD-18's).
  currency        text references chat.fin_currency (code),
  base_minor      bigint check (base_minor is null or (base_minor > 0 and base_minor < 100000000000000)),
  updated_by      uuid not null references chat.staff (id),
  updated_at      timestamptz not null default now(),
  check ((teacher_id is not null) <> (staff_id is not null)),
  check ((teacher_id is not null) = (dept = 'teaching')),
  check (teacher_id is not null or (currency is not null and base_minor is not null))
);

-- One tick per payee per month: did the teachers supervision say the KPI was hit.
create table if not exists chat.payroll_month_input (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  payee_id        uuid not null references chat.payroll_payee (id) on delete cascade,
  month           date not null check (month = date_trunc('month', month)::date),
  kpi_hit         boolean not null default false,
  updated_by      uuid not null references chat.staff (id),
  updated_at      timestamptz not null default now(),
  primary key (payee_id, month)
);

-- A bonus or a deduction the manager enters for one payee-month, with the reason shown on the slip.
create table if not exists chat.payroll_line (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  payee_id        uuid not null references chat.payroll_payee (id) on delete cascade,
  month           date not null check (month = date_trunc('month', month)::date),
  kind            text not null check (kind in ('bonus', 'deduction')),
  amount_minor    bigint not null check (amount_minor > 0 and amount_minor < 100000000000000),
  reason          text not null check (length(btrim(reason)) between 1 and 200),
  created_by      uuid not null references chat.staff (id),
  created_at      timestamptz not null default now()
);
create index if not exists payroll_line_payee_month on chat.payroll_line (payee_id, month);

-- The student asked for this teacher by name: +10 EGP on each paid lesson of that student with that teacher.
create table if not exists chat.payroll_name_request (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  learner_id      uuid not null references chat.learner (id),
  teacher_id      uuid not null references chat.teacher (id),
  set_by          uuid not null references chat.staff (id),
  set_at          timestamptz not null default now(),
  primary key (learner_id, teacher_id)
);
create index if not exists payroll_name_request_teacher on chat.payroll_name_request (teacher_id);

-- ---------------------------------------------------------------------------
-- Advances: a manual amount and a monthly installment. The installment of a month is min(installment, remaining), recorded when
-- that month's slip is approved (chat.payroll_advance_deduction), so the remaining balance is amount - sum(installments).
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_advance (
  organization_id   uuid not null default chat.default_organization_id() references chat.organization (id),
  id                uuid primary key default gen_random_uuid(),
  payee_id          uuid not null references chat.payroll_payee (id),
  currency          text not null references chat.fin_currency (code),
  amount_minor      bigint not null check (amount_minor > 0 and amount_minor < 100000000000000),
  installment_minor bigint not null check (installment_minor > 0),
  -- The first month the installment is taken from.
  start_month       date not null check (start_month = date_trunc('month', start_month)::date),
  note              text check (note is null or length(note) <= 200),
  created_by        uuid not null references chat.staff (id),
  created_at        timestamptz not null default now(),
  check (installment_minor <= amount_minor)
);
create index if not exists payroll_advance_payee on chat.payroll_advance (payee_id);

-- ---------------------------------------------------------------------------
-- The approved slip (frozen snapshot) and the history of un-approvals
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_slip (
  organization_id    uuid not null default chat.default_organization_id() references chat.organization (id),
  id                 uuid primary key default gen_random_uuid(),
  payee_id           uuid not null references chat.payroll_payee (id),
  dept               text not null check (dept in ('teaching', 'sales', 'operations', 'supervision', 'marketing')),
  month              date not null check (month = date_trunc('month', month)::date),
  status             text not null default 'approved' check (status in ('approved', 'paid')),
  currency           text not null references chat.fin_currency (code),
  lines              jsonb not null,
  net_minor          bigint not null check (net_minor >= 0),
  rate_units_per_usd numeric(20, 8) not null check (rate_units_per_usd > 0),
  net_usd_minor      bigint not null check (net_usd_minor >= 0),
  approved_by        uuid not null references chat.staff (id),
  approved_at        timestamptz not null default now(),
  paid_by            uuid references chat.staff (id),
  paid_at            timestamptz,
  unique (payee_id, month),
  check ((status = 'paid') = (paid_by is not null and paid_at is not null))
);
create index if not exists payroll_slip_month on chat.payroll_slip (organization_id, month, dept);

create table if not exists chat.payroll_advance_deduction (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  advance_id      uuid not null references chat.payroll_advance (id),
  slip_id         uuid not null references chat.payroll_slip (id) on delete cascade,
  amount_minor    bigint not null check (amount_minor > 0),
  primary key (advance_id, slip_id)
);

create table if not exists chat.payroll_slip_history (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              bigint generated always as identity primary key,
  payee_id        uuid not null references chat.payroll_payee (id),
  month           date not null,
  action          text not null check (action = 'unapproved'),
  by_staff_id     uuid not null references chat.staff (id),
  at              timestamptz not null default now(),
  reason          text not null check (length(btrim(reason)) between 1 and 200),
  was_status      text not null,
  net_minor       bigint not null,
  currency        text not null,
  lines           jsonb not null
);
create index if not exists payroll_slip_history_payee on chat.payroll_slip_history (payee_id, month, at);

-- ---------------------------------------------------------------------------
-- Guards (one trigger function per table)
-- ---------------------------------------------------------------------------
create or replace function chat.payroll_slip_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_org uuid;
  v_month date;
  v_staff uuid;
begin
  v_org := case when tg_op = 'INSERT' then new.organization_id else old.organization_id end;
  v_month := case when tg_op = 'INSERT' then new.month else old.month end;
  if exists (select 1 from chat.fin_period_lock l where l.organization_id = v_org and l.month = v_month) then
    raise exception 'the month % is locked: it cannot change', to_char(v_month, 'YYYY-MM') using errcode = 'P0001', hint = 'month_locked';
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from chat.staff s where s.id = new.approved_by and s.role = 'super_admin') then
      raise exception 'a payslip is approved by the finance owner' using errcode = 'P0001', hint = 'slip_approval';
    end if;
    select p.staff_id into v_staff from chat.payroll_payee p where p.id = new.payee_id;
    if v_staff is not null and v_staff = new.approved_by then
      raise exception 'nobody approves their own pay' using errcode = 'P0001', hint = 'slip_self_approval';
    end if;
    if new.status <> 'approved' then
      raise exception 'a payslip starts approved' using errcode = 'P0001', hint = 'slip_state';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    -- The one way back: the owner's un-approval, which writes its history row in this same transaction first. A paid slip stays.
    if old.status = 'approved'
       and exists (select 1 from chat.payroll_slip_history h where h.payee_id = old.payee_id and h.month = old.month and h.action = 'unapproved' and h.at = now()) then
      return old;
    end if;
    raise exception 'an approved payslip is read-only: the owner un-approves it first' using errcode = 'P0001', hint = 'slip_readonly';
  end if;
  -- Update: only approved -> paid, by the owner, changing nothing else.
  if old.status = 'approved' and new.status = 'paid'
     and new.paid_by is not null and new.paid_at is not null
     and exists (select 1 from chat.staff s where s.id = new.paid_by and s.role = 'super_admin')
     and (new.id, new.organization_id, new.payee_id, new.dept, new.month, new.currency, new.lines, new.net_minor, new.rate_units_per_usd, new.net_usd_minor, new.approved_by, new.approved_at)
         is not distinct from
         (old.id, old.organization_id, old.payee_id, old.dept, old.month, old.currency, old.lines, old.net_minor, old.rate_units_per_usd, old.net_usd_minor, old.approved_by, old.approved_at) then
    return new;
  end if;
  raise exception 'an approved payslip is read-only' using errcode = 'P0001', hint = 'slip_readonly';
end
$$;
drop trigger if exists payroll_slip_guard on chat.payroll_slip;
create trigger payroll_slip_guard before insert or update or delete on chat.payroll_slip for each row execute function chat.payroll_slip_guard();

create or replace function chat.payroll_slip_history_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'the payslip history is never changed or deleted' using errcode = 'P0001', hint = 'finance_append_only';
  end if;
  if not exists (select 1 from chat.staff s where s.id = new.by_staff_id and s.role = 'super_admin') then
    raise exception 'only the finance owner un-approves a payslip' using errcode = 'P0001', hint = 'slip_unapprove_owner';
  end if;
  return new;
end
$$;
drop trigger if exists payroll_slip_history_guard on chat.payroll_slip_history;
create trigger payroll_slip_history_guard before insert or update or delete on chat.payroll_slip_history for each row execute function chat.payroll_slip_history_guard();

-- The inputs of a month that has an approved or paid slip do not change (un-approve first), nor in a locked month.
create or replace function chat.payroll_month_input_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_payee uuid;
  v_month date;
  v_org uuid;
begin
  v_payee := case when tg_op = 'DELETE' then old.payee_id else new.payee_id end;
  v_month := case when tg_op = 'DELETE' then old.month else new.month end;
  v_org := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
  if exists (select 1 from chat.fin_period_lock l where l.organization_id = v_org and l.month = v_month) then
    raise exception 'the month % is locked: it cannot change', to_char(v_month, 'YYYY-MM') using errcode = 'P0001', hint = 'month_locked';
  end if;
  if exists (select 1 from chat.payroll_slip s where s.payee_id = v_payee and s.month = v_month) then
    raise exception 'this month''s payslip is approved: un-approve it first' using errcode = 'P0001', hint = 'slip_readonly';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
drop trigger if exists payroll_month_input_guard on chat.payroll_month_input;
create trigger payroll_month_input_guard before insert or update or delete on chat.payroll_month_input for each row execute function chat.payroll_month_input_guard();

create or replace function chat.payroll_line_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_payee uuid;
  v_month date;
  v_org uuid;
begin
  v_payee := case when tg_op = 'DELETE' then old.payee_id else new.payee_id end;
  v_month := case when tg_op = 'DELETE' then old.month else new.month end;
  v_org := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
  if tg_op = 'UPDATE' then
    raise exception 'a bonus or deduction is removed and entered again, never edited' using errcode = 'P0001', hint = 'payroll_line_no_update';
  end if;
  if exists (select 1 from chat.fin_period_lock l where l.organization_id = v_org and l.month = v_month) then
    raise exception 'the month % is locked: it cannot change', to_char(v_month, 'YYYY-MM') using errcode = 'P0001', hint = 'month_locked';
  end if;
  if exists (select 1 from chat.payroll_slip s where s.payee_id = v_payee and s.month = v_month) then
    raise exception 'this month''s payslip is approved: un-approve it first' using errcode = 'P0001', hint = 'slip_readonly';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
drop trigger if exists payroll_line_guard on chat.payroll_line;
create trigger payroll_line_guard before insert or update or delete on chat.payroll_line for each row execute function chat.payroll_line_guard();

-- An advance that has had an installment taken is never deleted or changed in amount; one that has not may be removed.
create or replace function chat.payroll_advance_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'an advance is never edited: remove it (before any installment) and enter it again' using errcode = 'P0001', hint = 'payroll_advance_no_update';
  end if;
  if tg_op = 'DELETE' and exists (select 1 from chat.payroll_advance_deduction d where d.advance_id = old.id) then
    raise exception 'an advance with installments taken is never deleted' using errcode = 'P0001', hint = 'payroll_advance_used';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
drop trigger if exists payroll_advance_guard on chat.payroll_advance;
create trigger payroll_advance_guard before update or delete on chat.payroll_advance for each row execute function chat.payroll_advance_guard();

-- ---------------------------------------------------------------------------
-- Server-only
-- ---------------------------------------------------------------------------
alter table chat.payroll_payee enable row level security;
alter table chat.payroll_month_input enable row level security;
alter table chat.payroll_line enable row level security;
alter table chat.payroll_name_request enable row level security;
alter table chat.payroll_advance enable row level security;
alter table chat.payroll_advance_deduction enable row level security;
alter table chat.payroll_slip enable row level security;
alter table chat.payroll_slip_history enable row level security;
revoke all on chat.payroll_payee, chat.payroll_month_input, chat.payroll_line, chat.payroll_name_request, chat.payroll_advance,
              chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_slip_history from public, anon, authenticated, chat_app;
revoke all on function chat.payroll_slip_guard(), chat.payroll_slip_history_guard(), chat.payroll_month_input_guard(),
              chat.payroll_line_guard(), chat.payroll_advance_guard() from public;

comment on table chat.payroll_slip is 'PD-82: the approved payslip of one payee for one month (frozen lines + net). A draft slip is computed on read and not stored. Server-only.';
