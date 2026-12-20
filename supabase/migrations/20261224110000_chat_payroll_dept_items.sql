-- PD-87: payroll by department items. Each department has its OWN list of pay items (a name in the manager's own words, a type bonus /
-- KPI / deduction, an amount per unit, a currency). The manager enters only a COUNT per item for each person and month; the system
-- multiplies and converts to EGP. Also: ad-hoc lines in their own currency, the rate frozen with a department's submission, the owner's
-- return-to-manager notes, the history of base-salary changes and the "who changed what" events of a payslip.
-- Forward-only; rollback: db/rollback/20261224110000_chat_payroll_dept_items.down.sql. Server-only tables (as PD-82): row-level security on,
-- nothing granted to the request roles. Works on existing data: it only adds; existing slips, lines and submissions read as before.

-- ---------------------------------------------------------------------------
-- The department's items, and the count per person and month
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_item (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  department_id   uuid not null references chat.department (id) on delete cascade,
  name            text not null check (length(btrim(name)) between 1 and 80),
  kind            text not null check (kind in ('bonus', 'kpi', 'deduction')),
  amount_minor    bigint not null check (amount_minor > 0 and amount_minor < 100000000000000),
  currency        text not null check (currency in ('EGP', 'USD', 'AED')),
  -- Set only on the rows the migration seeds, so seeding twice never adds a second copy (and a removed example is not brought back).
  seed_key        text,
  created_by      uuid references chat.staff (id) on delete set null,
  updated_by      uuid references chat.staff (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- A removed item stays for the history of the slips that counted it; it no longer appears or counts.
  removed_at      timestamptz
);
create unique index if not exists payroll_item_seed on chat.payroll_item (department_id, seed_key) where seed_key is not null;
create unique index if not exists payroll_item_name_live on chat.payroll_item (department_id, lower(btrim(name))) where removed_at is null;
create index if not exists payroll_item_department on chat.payroll_item (department_id) where removed_at is null;

create table if not exists chat.payroll_item_count (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  payee_id        uuid not null references chat.payroll_payee (id) on delete cascade,
  month           date not null check (month = date_trunc('month', month)::date),
  item_id         uuid not null references chat.payroll_item (id) on delete cascade,
  count           integer not null check (count > 0 and count <= 100000),
  updated_by      uuid not null references chat.staff (id),
  updated_at      timestamptz not null default now(),
  primary key (payee_id, month, item_id)
);

-- The counts of a month with an approved or paid slip do not change (un-approve first), nor in a locked month (as payroll_line).
create or replace function chat.payroll_item_count_guard() returns trigger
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
drop trigger if exists payroll_item_count_guard on chat.payroll_item_count;
create trigger payroll_item_count_guard before insert or update or delete on chat.payroll_item_count for each row execute function chat.payroll_item_count_guard();

-- ---------------------------------------------------------------------------
-- Ad-hoc lines: a name, a type (bonus / KPI / deduction) and their own currency (null = the slip's currency, as before)
-- ---------------------------------------------------------------------------
alter table chat.payroll_line add column if not exists name text check (name is null or length(btrim(name)) between 1 and 80);
alter table chat.payroll_line add column if not exists currency text check (currency is null or currency in ('EGP', 'USD', 'AED'));
alter table chat.payroll_line drop constraint if exists payroll_line_kind_check;
alter table chat.payroll_line add constraint payroll_line_kind_check check (kind in ('bonus', 'kpi', 'deduction'));

-- ---------------------------------------------------------------------------
-- The rate frozen with a department's submission (EGP per 1 USD, the day and where it came from)
-- ---------------------------------------------------------------------------
alter table chat.payroll_submission add column if not exists rate_egp_per_usd numeric(20, 8) check (rate_egp_per_usd is null or rate_egp_per_usd > 0);
alter table chat.payroll_submission add column if not exists rate_date date;
alter table chat.payroll_submission add column if not exists rate_source text;

-- ---------------------------------------------------------------------------
-- The owner returns a department (payee_id null) or one person to the manager, with a note the manager reads until they submit again
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_return (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  department_id   uuid not null references chat.department (id) on delete cascade,
  payee_id        uuid references chat.payroll_payee (id) on delete cascade,
  month           date not null check (month = date_trunc('month', month)::date),
  note            text not null check (length(btrim(note)) between 1 and 300),
  by_staff_id     uuid not null references chat.staff (id),
  at              timestamptz not null default now(),
  resolved_at     timestamptz
);
create index if not exists payroll_return_open on chat.payroll_return (department_id, month) where resolved_at is null;

-- ---------------------------------------------------------------------------
-- The base salary of a person: a change takes effect from a month on (earlier months keep what they had); who, when, from what
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_base_change (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  payee_id         uuid not null references chat.payroll_payee (id) on delete cascade,
  effective_month  date not null check (effective_month = date_trunc('month', effective_month)::date),
  base_minor       bigint not null check (base_minor > 0 and base_minor < 100000000000000),
  currency         text not null references chat.fin_currency (code),
  prior_base_minor bigint not null,
  prior_currency   text not null,
  by_staff_id      uuid not null references chat.staff (id),
  at               timestamptz not null default now()
);
create index if not exists payroll_base_change_payee on chat.payroll_base_change (payee_id, effective_month, at);

-- ---------------------------------------------------------------------------
-- Who changed what on a payslip (counts, ad-hoc lines, base, KPI, hand-over, returns, approvals). Append-only.
-- ---------------------------------------------------------------------------
create table if not exists chat.payroll_event (
  id              bigint generated always as identity primary key,
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  payee_id        uuid references chat.payroll_payee (id) on delete cascade,
  department_id   uuid references chat.department (id) on delete cascade,
  month           date not null,
  action          text not null check (action ~ '^[a-z_]{2,40}$'),
  by_staff_id     uuid not null references chat.staff (id),
  at              timestamptz not null default now(),
  detail          jsonb not null default '{}'::jsonb
);
create index if not exists payroll_event_payee on chat.payroll_event (payee_id, month, at);
create index if not exists payroll_event_department on chat.payroll_event (department_id, month, at);

create or replace function chat.payroll_event_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'UPDATE' or (tg_op = 'DELETE' and pg_trigger_depth() = 1) then
    raise exception 'the payroll history is never changed or deleted' using errcode = 'P0001', hint = 'finance_append_only';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
drop trigger if exists payroll_event_guard on chat.payroll_event;
create trigger payroll_event_guard before update or delete on chat.payroll_event for each row execute function chat.payroll_event_guard();

-- ---------------------------------------------------------------------------
-- The Operations examples (owner decision): ONLY the Operations department of an organization that has an active owner, as ordinary
-- editable items. Idempotent: a second run adds nothing, and an example the manager removed or changed is left as the manager left it.
-- ---------------------------------------------------------------------------
create or replace function chat.payroll_item_seed_operations() returns integer
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_n integer;
begin
  insert into chat.payroll_item (organization_id, department_id, name, kind, amount_minor, currency, seed_key)
  select d.organization_id, d.id, v.name, 'bonus', v.amount_minor, 'USD', v.seed_key
    from chat.department d
   cross join (values ('اشتراك 3 شهور', 100, 'ops_01_sub_3m'), ('اشتراك 6 شهور', 200, 'ops_02_sub_6m'), ('طالب جديد', 100, 'ops_03_new_student')) as v (name, amount_minor, seed_key)
   where d.kind = 'operations'
     and exists (select 1 from chat.staff s where s.organization_id = d.organization_id and s.role = 'super_admin' and s.is_active and s.left_at is null)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
select chat.payroll_item_seed_operations();

-- ---------------------------------------------------------------------------
-- Server-only
-- ---------------------------------------------------------------------------
alter table chat.payroll_item enable row level security;
alter table chat.payroll_item_count enable row level security;
alter table chat.payroll_return enable row level security;
alter table chat.payroll_base_change enable row level security;
alter table chat.payroll_event enable row level security;
revoke all on chat.payroll_item, chat.payroll_item_count, chat.payroll_return, chat.payroll_base_change, chat.payroll_event from public, anon, authenticated, chat_app;
revoke all on function chat.payroll_item_count_guard(), chat.payroll_event_guard(), chat.payroll_item_seed_operations() from public, anon, authenticated, chat_app;
comment on table chat.payroll_item is 'PD-87: a department''s own pay items (name, bonus / KPI / deduction, amount per unit, currency). Server-only.';
comment on table chat.payroll_item_count is 'PD-87: how many times an item applies to one person in one month. Server-only.';
comment on table chat.payroll_return is 'PD-87: the owner returned a department or one person to the manager, with a note. Server-only.';
comment on table chat.payroll_base_change is 'PD-87: a change of a person''s base salary, effective from a month. Server-only.';
comment on table chat.payroll_event is 'PD-87: who changed what on a payslip. Append-only, server-only.';
