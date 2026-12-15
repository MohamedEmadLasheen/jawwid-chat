-- PD-75 Accounts phase 2 (foundation): the academy's internal books. Internal management only: no tax, no external accounting app.
--   * chat.fin_entry + chat.fin_entry_line: a double-entry ledger. Every entry balances (in USD, checked at commit), is never
--     edited or deleted (a correction is a reversing entry), carries a currency, the original amount, the rate and the USD amount.
--   * chat.fin_account: the money lines (the chart of accounts, ~25), plain names Arabic / English. Edited by the super admin only.
--   * chat.fin_department: Sales, Operations, Teaching, Teachers supervision, Quality, General. Every money line and every entry
--     line carries one.
--   * chat.fin_currency / chat.fin_fx_rate: AED (3.6725) and SAR (3.75) are fixed per USD; USD is 1; EGP is a daily rate with its
--     history, and the super admin may override a day by hand (a new row; nothing is edited).
--   * chat.fin_period_lock: a locked month never changes; a fix goes to the next open month.
--   * chat.fin_setting: the books start date (everything before it is test data and never enters the books) and the approval
--     limit (left empty).
--   * chat.fin_view_log: who looked at a person's pay or bank details, and when.
-- The rules are triggers, so they hold for every writer (the API, a script, a person with psql): append-only, balanced, month
-- lock, books start date. (TRUNCATE is not trigger-guarded: the application roles hold no TRUNCATE grant.)
-- Row-level security: restrictive organization isolation plus super-admin-only reads. The API decides department scope for
-- department managers (apps/api/src/finance), exactly as it does for teacher payroll.
-- Forward-only. Rollback: db/rollback/20261215180000_chat_accounts_foundation.down.sql (run it only after the API of this change
-- is rolled back).
do $pre$
begin
  if to_regclass('chat.organization') is null or to_regclass('chat.staff') is null then
    raise exception 'accounts foundation precondition failed: organization / staff missing';
  end if;
  if to_regprocedure('chat.current_organization_id()') is null or to_regprocedure('chat.current_staff_role()') is null
     or to_regprocedure('chat.default_organization_id()') is null then
    raise exception 'accounts foundation precondition failed: session helper functions missing';
  end if;
end
$pre$;

-- ---------------------------------------------------------------------------
-- Settings: one row per organization.
-- ---------------------------------------------------------------------------
create table if not exists chat.fin_setting (
  organization_id          uuid primary key default chat.default_organization_id() references chat.organization (id),
  -- Null until the super admin sets it; nothing can be posted before it is set.
  books_start_date         date,
  -- Reserved: the amount above which a payment needs a second approval. Left empty in this phase; nothing reads it yet.
  approval_limit_usd_minor bigint check (approval_limit_usd_minor is null or approval_limit_usd_minor >= 0),
  -- Plain uuid, no foreign key: seeded reference rows must survive a cascade from chat.staff (test harnesses truncate it).
  updated_by               uuid,
  updated_at               timestamptz not null default now()
);

insert into chat.fin_setting (organization_id)
select id from chat.organization
on conflict (organization_id) do nothing;

-- ---------------------------------------------------------------------------
-- Departments (fixed six) and money lines.
-- ---------------------------------------------------------------------------
create table if not exists chat.fin_department (
  organization_id     uuid not null default chat.default_organization_id() references chat.organization (id),
  id                  uuid primary key default gen_random_uuid(),
  key                 text not null check (key ~ '^[a-z][a-z_]{1,30}$'),
  name_ar             text not null check (length(btrim(name_ar)) > 0),
  name_en             text not null check (length(btrim(name_en)) > 0),
  -- The organization department whose manager sees this department's money. Null: only the super admin sees it.
  org_department_kind text check (org_department_kind in ('operations', 'teachers', 'sales')),
  sort_order          smallint not null default 0,
  unique (organization_id, key),
  unique (organization_id, id)
);

insert into chat.fin_department (organization_id, key, name_ar, name_en, org_department_kind, sort_order)
select o.id, d.key, d.name_ar, d.name_en, d.kind, d.sort_order
  from chat.organization o
 cross join (values
   ('sales',       'المبيعات',         'Sales',               'sales',      1),
   ('operations',  'العمليات',         'Operations',          'operations', 2),
   ('teaching',    'التدريس',          'Teaching',            'teachers',   3),
   ('supervision', 'الإشراف على المعلمين', 'Teachers supervision', 'teachers',   4),
   ('quality',     'الجودة',           'Quality',             null,         5),
   ('general',     'عام',              'General',             null,         6)
 ) as d (key, name_ar, name_en, kind, sort_order)
on conflict (organization_id, key) do nothing;

create table if not exists chat.fin_account (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  key             text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name_ar         text not null check (length(btrim(name_ar)) > 0),
  name_en         text not null check (length(btrim(name_en)) > 0),
  -- income / expense are the profit-and-loss lines; asset / liability / equity hold the other side of an entry.
  kind            text not null check (kind in ('income', 'expense', 'asset', 'liability', 'equity')),
  department_id   uuid not null,
  -- A system line (cash and bank, FX differences, opening balance) cannot be deactivated.
  is_system       boolean not null default false,
  is_active       boolean not null default true,
  sort_order      smallint not null default 0,
  -- Plain uuid, no foreign key: seeded reference rows must survive a cascade from chat.staff (test harnesses truncate it).
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  unique (organization_id, key),
  unique (organization_id, id),
  foreign key (organization_id, department_id) references chat.fin_department (organization_id, id)
);

insert into chat.fin_account (organization_id, key, name_ar, name_en, kind, department_id, is_system, sort_order)
select o.id, a.key, a.name_ar, a.name_en, a.kind, d.id, a.is_system, a.sort_order
  from chat.organization o
 cross join (values
   ('subscriptions',        'الاشتراكات',               'Subscriptions',             'income',  'sales',       false, 1),
   ('other_income',         'إيرادات أخرى',             'Other income',              'income',  'general',     false, 2),
   ('refunds',              'المبالغ المستردة',          'Refunds',                   'expense', 'operations',  false, 3),
   ('stripe_fees',          'رسوم سترايب',              'Stripe fees',               'expense', 'operations',  false, 4),
   ('bank_fees',            'رسوم بنكية',               'Bank fees',                 'expense', 'general',     false, 5),
   ('teacher_salaries',     'رواتب المعلمين',           'Teacher salaries',          'expense', 'teaching',    false, 6),
   ('supervision_salaries', 'رواتب الإشراف',            'Supervision salaries',      'expense', 'supervision', false, 7),
   ('sales_salaries',       'رواتب المبيعات',           'Sales salaries',            'expense', 'sales',       false, 8),
   ('operations_salaries',  'رواتب العمليات',           'Operations salaries',       'expense', 'operations',  false, 9),
   ('quality_salaries',     'رواتب الجودة',             'Quality salaries',          'expense', 'quality',     false, 10),
   ('general_salaries',     'رواتب الإدارة',            'Management salaries',       'expense', 'general',     false, 11),
   ('sales_commission',     'عمولة المبيعات',           'Sales commission',          'expense', 'sales',       false, 12),
   ('supervisors_bonus',    'مكافآت المشرفين',          'Supervisors bonus',         'expense', 'supervision', false, 13),
   ('grants_kpi',           'المنح ومؤشرات الأداء',      'Grants / KPI',              'expense', 'teaching',    false, 14),
   ('advances',             'السلف',                    'Advances',                  'asset',   'general',     false, 15),
   ('meta_ads',             'إعلانات ميتا',             'Meta ads',                  'expense', 'sales',       false, 16),
   ('google_ads',           'إعلانات جوجل',             'Google ads',                'expense', 'sales',       false, 17),
   ('tiktok_ads',           'إعلانات تيك توك',          'TikTok ads',                'expense', 'sales',       false, 18),
   ('hosting_servers',      'الاستضافة والخوادم',        'Hosting / servers',         'expense', 'general',     false, 19),
   ('software',             'البرمجيات',                'Software',                  'expense', 'general',     false, 20),
   ('office_rent',          'إيجار المكتب',             'Office rent',               'expense', 'general',     false, 21),
   ('other_expenses',       'مصروفات أخرى',             'Other',                     'expense', 'general',     false, 22),
   ('fx_differences',       'فروق العملة',              'FX differences',            'expense', 'general',     true,  23),
   ('cash_bank',            'النقد والبنك',             'Cash and bank',             'asset',   'general',     true,  24),
   ('opening_balance',      'الرصيد الافتتاحي',          'Opening balance',           'equity',  'general',     true,  25)
 ) as a (key, name_ar, name_en, kind, dept, is_system, sort_order)
  join chat.fin_department d on d.organization_id = o.id and d.key = a.dept
on conflict (organization_id, key) do nothing;

-- ---------------------------------------------------------------------------
-- Currencies and the rate history.
-- ---------------------------------------------------------------------------
create table if not exists chat.fin_currency (
  code             text primary key check (code ~ '^[A-Z]{3}$'),
  -- Set: the rate is fixed (units of this currency per 1 USD). Null: a daily rate in chat.fin_fx_rate.
  fixed_per_usd    numeric(20, 8) check (fixed_per_usd is null or fixed_per_usd > 0),
  minor_digits     smallint not null default 2 check (minor_digits = 2)
);

insert into chat.fin_currency (code, fixed_per_usd) values
  ('USD', 1), ('AED', 3.6725), ('SAR', 3.75), ('EGP', null)
on conflict (code) do nothing;

create table if not exists chat.fin_fx_rate (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  currency        text not null references chat.fin_currency (code),
  rate_date       date not null,
  units_per_usd   numeric(20, 8) not null check (units_per_usd > 0),
  source          text not null check (source in ('open_exchange_rates', 'open_er_api', 'currency_api', 'manual')),
  note            text,
  created_by      uuid references chat.staff (id) on delete set null,
  created_at      timestamptz not null default now(),
  constraint fin_fx_rate_manual_has_author check (source <> 'manual' or created_by is not null)
);
create index if not exists fin_fx_rate_lookup on chat.fin_fx_rate (organization_id, currency, rate_date, created_at desc);

-- The rate in force for a day: a manual override of that day wins, then the newest automatic rate of that day, then the newest
-- earlier day (a missing day never blocks the books). A fixed currency ignores the table. Null: no rate known.
create or replace function chat.fin_rate_on(p_org uuid, p_currency text, p_day date)
returns table (units_per_usd numeric, rate_date date, source text)
language plpgsql stable
as $$
declare
  v_fixed numeric;
begin
  select c.fixed_per_usd into v_fixed from chat.fin_currency c where c.code = p_currency;
  if not found then
    return;
  end if;
  if v_fixed is not null then
    return query select v_fixed, p_day, 'fixed'::text;
    return;
  end if;
  return query
    select r.units_per_usd, r.rate_date, r.source
      from chat.fin_fx_rate r
     where r.organization_id = p_org and r.currency = p_currency and r.rate_date <= p_day
     order by r.rate_date desc, (r.source = 'manual') desc, r.created_at desc
     limit 1;
end
$$;

-- ---------------------------------------------------------------------------
-- The ledger.
-- ---------------------------------------------------------------------------
create table if not exists chat.fin_entry (
  organization_id    uuid not null default chat.default_organization_id() references chat.organization (id),
  id                 uuid primary key default gen_random_uuid(),
  -- The day the money moved (the books' day); its month is the month that locks.
  entry_date         date not null,
  description        text not null check (length(btrim(description)) > 0),
  -- 'manual' = typed by the super admin; later phases add their own kinds (payment, expense, payroll).
  source_kind        text not null default 'manual' check (source_kind ~ '^[a-z][a-z_]{1,30}$'),
  source_ref         text,
  -- A correction: the entry this one cancels. One reversal per entry, and a reversal is never itself reversed.
  reverses_entry_id  uuid unique references chat.fin_entry (id),
  created_by         uuid references chat.staff (id) on delete set null,
  created_at         timestamptz not null default now(),
  unique (organization_id, id)
);
create index if not exists fin_entry_date on chat.fin_entry (organization_id, entry_date);

create table if not exists chat.fin_entry_line (
  organization_id     uuid not null,
  id                  uuid primary key default gen_random_uuid(),
  entry_id            uuid not null,
  line_no             smallint not null check (line_no > 0),
  account_id          uuid not null,
  department_id       uuid not null,
  side                text not null check (side in ('debit', 'credit')),
  currency            text not null references chat.fin_currency (code),
  amount_minor        bigint not null check (amount_minor > 0),
  rate_units_per_usd  numeric(20, 8) not null check (rate_units_per_usd > 0),
  rate_date           date not null,
  rate_source         text not null,
  amount_usd_minor    bigint not null check (amount_usd_minor > 0),
  -- The person a pay line is about (phase 3 payroll); null for everything else. Governs who may see the line.
  subject_staff_id    uuid references chat.staff (id) on delete set null,
  memo                text,
  unique (entry_id, line_no),
  foreign key (organization_id, entry_id) references chat.fin_entry (organization_id, id),
  foreign key (organization_id, account_id) references chat.fin_account (organization_id, id),
  foreign key (organization_id, department_id) references chat.fin_department (organization_id, id),
  constraint fin_entry_line_usd_is_one check (currency <> 'USD' or (rate_units_per_usd = 1 and amount_usd_minor = amount_minor))
);
create index if not exists fin_entry_line_entry on chat.fin_entry_line (entry_id);
create index if not exists fin_entry_line_department on chat.fin_entry_line (organization_id, department_id);
create index if not exists fin_entry_line_subject on chat.fin_entry_line (subject_staff_id) where subject_staff_id is not null;

create table if not exists chat.fin_period_lock (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  month           date not null check (month = date_trunc('month', month)::date),
  locked_by       uuid not null references chat.staff (id),
  locked_at       timestamptz not null default now(),
  primary key (organization_id, month)
);

create table if not exists chat.fin_view_log (
  id               bigint generated always as identity primary key,
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  viewer_id        uuid not null references chat.staff (id),
  subject_staff_id uuid not null references chat.staff (id),
  subject_kind     text not null check (subject_kind in ('pay', 'bank_details')),
  via              text not null,
  at               timestamptz not null default now()
);
create index if not exists fin_view_log_subject on chat.fin_view_log (organization_id, subject_staff_id, at desc);

comment on table chat.fin_entry is 'PD-75: the ledger. Append-only; a correction is a reversing entry. Staff never see debit/credit words.';

-- ---------------------------------------------------------------------------
-- Rules (triggers): they hold for every writer.
-- ---------------------------------------------------------------------------
create or replace function chat.fin_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'finance rows are never changed or deleted (%): post a reversing entry instead', tg_table_name
    using errcode = 'P0001', hint = 'finance_append_only';
end
$$;

do $guards$
declare
  t text;
begin
  foreach t in array array['fin_entry', 'fin_entry_line', 'fin_fx_rate', 'fin_period_lock', 'fin_view_log'] loop
    execute format('drop trigger if exists %I on chat.%I', t || '_append_only', t);
    execute format('create trigger %I before update or delete on chat.%I for each row execute function chat.fin_append_only()', t || '_append_only', t);
  end loop;
end
$guards$;

-- An entry: the books must have started, the day must be on or after the start date, and its month must be open.
create or replace function chat.fin_guard_entry() returns trigger
language plpgsql as $$
declare
  v_start date;
  v_original record;
begin
  select books_start_date into v_start from chat.fin_setting where organization_id = new.organization_id;
  if v_start is null then
    raise exception 'the books start date is not set: nothing can be posted yet' using errcode = 'P0001', hint = 'books_not_started';
  end if;
  if new.entry_date < v_start then
    raise exception 'the day % is before the books start date %: it is test data and never enters the books', new.entry_date, v_start
      using errcode = 'P0001', hint = 'before_books_start';
  end if;
  if exists (
    select 1 from chat.fin_period_lock l
     where l.organization_id = new.organization_id and l.month = date_trunc('month', new.entry_date)::date
  ) then
    raise exception 'the month % is locked: post the fix in the next open month', to_char(new.entry_date, 'YYYY-MM')
      using errcode = 'P0001', hint = 'month_locked';
  end if;
  if new.reverses_entry_id is not null then
    select organization_id, reverses_entry_id into v_original from chat.fin_entry where id = new.reverses_entry_id;
    if not found or v_original.organization_id <> new.organization_id then
      raise exception 'the entry to reverse does not exist' using errcode = 'P0001', hint = 'reversal_target';
    end if;
    if v_original.reverses_entry_id is not null then
      raise exception 'a reversing entry is never reversed itself' using errcode = 'P0001', hint = 'reversal_of_reversal';
    end if;
  end if;
  -- One clock: the lines of this entry must be written in this same transaction (see fin_guard_line).
  new.created_at := now();
  return new;
end
$$;

drop trigger if exists fin_entry_guard on chat.fin_entry;
create trigger fin_entry_guard before insert on chat.fin_entry for each row execute function chat.fin_guard_entry();

-- A line: written in the entry's own transaction, on an active account, with a USD amount that follows its rate.
create or replace function chat.fin_guard_line() returns trigger
language plpgsql as $$
declare
  v_created timestamptz;
  v_reversal boolean;
  v_active boolean;
  v_expected numeric;
begin
  select created_at, reverses_entry_id is not null into v_created, v_reversal from chat.fin_entry where id = new.entry_id;
  if v_created is distinct from now() then
    raise exception 'lines can only be written together with their entry' using errcode = 'P0001', hint = 'finance_append_only';
  end if;
  select is_active into v_active from chat.fin_account where id = new.account_id;
  -- A reversal may use a line that has since been switched off: it only undoes what was posted.
  if not coalesce(v_active, false) and not coalesce(v_reversal, false) then
    raise exception 'that money line is switched off' using errcode = 'P0001', hint = 'account_inactive';
  end if;
  v_expected := round(new.amount_minor::numeric / new.rate_units_per_usd);
  if abs(new.amount_usd_minor - v_expected) > 1 then
    raise exception 'the USD amount does not follow the rate' using errcode = 'P0001', hint = 'usd_mismatch';
  end if;
  return new;
end
$$;

drop trigger if exists fin_entry_line_guard on chat.fin_entry_line;
create trigger fin_entry_line_guard before insert on chat.fin_entry_line for each row execute function chat.fin_guard_line();

-- At commit: at least two lines, and what comes in equals what goes out (in USD). One trigger function per table
-- (reading NEW.x in a TG_TABLE_NAME branch fails on the other table); both call the one check.
create or replace function chat.fin_assert_balanced(p_entry uuid) returns void
language plpgsql as $$
declare
  v_lines int;
  v_debit numeric;
  v_credit numeric;
begin
  select count(*), coalesce(sum(amount_usd_minor) filter (where side = 'debit'), 0), coalesce(sum(amount_usd_minor) filter (where side = 'credit'), 0)
    into v_lines, v_debit, v_credit
    from chat.fin_entry_line where entry_id = p_entry;
  if v_lines < 2 or v_debit = 0 or v_credit = 0 or v_debit <> v_credit then
    raise exception 'the entry does not balance (% lines, in % out %)', v_lines, v_debit, v_credit
      using errcode = 'P0001', hint = 'entry_unbalanced';
  end if;
end
$$;

create or replace function chat.fin_entry_check_balanced() returns trigger
language plpgsql as $$
begin
  perform chat.fin_assert_balanced(new.id);
  return null;
end
$$;

create or replace function chat.fin_line_check_balanced() returns trigger
language plpgsql as $$
begin
  perform chat.fin_assert_balanced(new.entry_id);
  return null;
end
$$;

drop trigger if exists fin_entry_balanced on chat.fin_entry;
create constraint trigger fin_entry_balanced after insert on chat.fin_entry
  deferrable initially deferred for each row execute function chat.fin_entry_check_balanced();
drop trigger if exists fin_entry_line_balanced on chat.fin_entry_line;
create constraint trigger fin_entry_line_balanced after insert on chat.fin_entry_line
  deferrable initially deferred for each row execute function chat.fin_line_check_balanced();

-- The books start date cannot move once anything is posted; a money line's key and kind never change; no money line is deleted.
create or replace function chat.fin_guard_setting() returns trigger
language plpgsql as $$
begin
  if new.books_start_date is distinct from old.books_start_date and exists (select 1 from chat.fin_entry where organization_id = new.organization_id) then
    raise exception 'the books start date cannot change after the first entry' using errcode = 'P0001', hint = 'books_started';
  end if;
  new.updated_at := now();
  return new;
end
$$;
drop trigger if exists fin_setting_guard on chat.fin_setting;
create trigger fin_setting_guard before update on chat.fin_setting for each row execute function chat.fin_guard_setting();

create or replace function chat.fin_guard_account() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'a money line is switched off, never deleted' using errcode = 'P0001', hint = 'finance_append_only';
  end if;
  if NEW.key is distinct from OLD.key or NEW.kind is distinct from OLD.kind or NEW.organization_id is distinct from OLD.organization_id
     or NEW.is_system is distinct from OLD.is_system then
    raise exception 'a money line''s key and kind never change' using errcode = 'P0001', hint = 'account_immutable';
  end if;
  if old.is_system and not new.is_active then
    raise exception 'a system money line cannot be switched off' using errcode = 'P0001', hint = 'account_system';
  end if;
  new.updated_at := now();
  return new;
end
$$;
drop trigger if exists fin_account_guard on chat.fin_account;
create trigger fin_account_guard before update or delete on chat.fin_account for each row execute function chat.fin_guard_account();

-- Departments and currencies are fixed by migration.
create or replace function chat.fin_fixed_reference() returns trigger
language plpgsql as $$
begin
  raise exception 'departments and currencies change by migration only' using errcode = 'P0001', hint = 'finance_fixed';
end
$$;
drop trigger if exists fin_department_fixed on chat.fin_department;
create trigger fin_department_fixed before update or delete on chat.fin_department for each row execute function chat.fin_fixed_reference();
drop trigger if exists fin_currency_fixed on chat.fin_currency;
create trigger fin_currency_fixed before update or delete on chat.fin_currency for each row execute function chat.fin_fixed_reference();

-- ---------------------------------------------------------------------------
-- Row level security: organization isolation, and reads for the super admin only. Department managers are served by the API
-- (which narrows by department). NOT `for all to chat_app using (true)`.
-- ---------------------------------------------------------------------------
do $rls$
declare
  t text;
begin
  foreach t in array array['fin_setting', 'fin_department', 'fin_account', 'fin_fx_rate', 'fin_entry', 'fin_entry_line', 'fin_period_lock', 'fin_view_log'] loop
    execute format('alter table chat.%I enable row level security', t);
    execute format('drop policy if exists %I on chat.%I', t || '_organization_isolation', t);
    execute format(
      'create policy %I on chat.%I as restrictive for all using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id())',
      t || '_organization_isolation', t);
    execute format('drop policy if exists %I on chat.%I', t || '_read_by_super_admin', t);
    execute format(
      'create policy %I on chat.%I for select to authenticated using (coalesce(chat.current_staff_role() = ''super_admin'', false))',
      t || '_read_by_super_admin', t);
  end loop;
end
$rls$;

alter table chat.fin_currency enable row level security;
drop policy if exists fin_currency_read on chat.fin_currency;
create policy fin_currency_read on chat.fin_currency for select to authenticated using (true);

grant select on chat.fin_currency to authenticated, chat_app;
grant select, insert on chat.fin_entry, chat.fin_entry_line, chat.fin_fx_rate, chat.fin_period_lock, chat.fin_view_log to chat_app;
grant select on chat.fin_entry, chat.fin_entry_line, chat.fin_fx_rate, chat.fin_period_lock, chat.fin_view_log, chat.fin_department to authenticated;
grant select, update on chat.fin_setting, chat.fin_account to chat_app;
grant insert on chat.fin_account to chat_app;
grant select on chat.fin_setting, chat.fin_account, chat.fin_department to authenticated;
grant select on chat.fin_department to chat_app;
grant select, insert, update, delete on chat.fin_entry, chat.fin_entry_line, chat.fin_fx_rate, chat.fin_period_lock, chat.fin_view_log,
  chat.fin_setting, chat.fin_account, chat.fin_department, chat.fin_currency to service_role;
grant usage on all sequences in schema chat to chat_app;

do $assert$
declare
  n int;
begin
  select count(*) into n from chat.fin_account a join chat.organization o on o.id = a.organization_id;
  if n < 25 then raise exception 'accounts foundation: the money lines were not seeded (%)', n; end if;
  select count(*) into n from chat.fin_department;
  if n < 6 then raise exception 'accounts foundation: the departments were not seeded'; end if;
end
$assert$;
