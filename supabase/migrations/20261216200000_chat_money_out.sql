-- PD-75 Accounts phase 4: money out. Every expense is recorded by department and money line (original amount + rate + USD), ads
-- have their own place, recurring expenses (tools, subscriptions) appear as a monthly draft for the super admin to confirm, and
-- everything flows into the phase 2 books from the books start date. Corrections are reversals, never edits or deletes.
-- Nothing here touches money in, teacher pay or the lock.
--
--   * chat.expense: one row per expense (kind expense | ads) or per reversal (kind reversal). Append-only.
--   * chat.expense_recurring / chat.expense_draft: the monthly drafts. A draft is confirmed (amount editable), skipped, or waits.
--   * chat.expense_posting: which ledger entry an expense (or its reversal) became.
--   * chat.money_out_v: the one list the screens read.
--   * chat.money_out_post_pending(): posts what has not been posted from the books start date on; a locked month or a currency
--     with no rate leaves the row waiting, never fails the caller.
-- The feature is off by default: chat.config 'feature.money_out' = {"staff": []}.

insert into chat.config (key, value, scope, description)
values ('feature.money_out', '{"staff": []}'::jsonb, 'global',
        'PD-75 phase 4. staff: the staff ids who see the expenses screens (then the finance rules apply: super admin all, a department manager their department read-only).')
on conflict (key) do nothing;

-- Two more ads lines (Meta, Google and TikTok exist since phase 2); the super admin may rename or switch them off like any line.
insert into chat.fin_account (organization_id, key, name_ar, name_en, kind, department_id, is_system, sort_order)
select o.id, a.key, a.name_ar, a.name_en, 'expense', d.id, false, a.sort_order
  from chat.organization o
 cross join (values
   ('snapchat_ads', 'إعلانات سناب شات', 'Snapchat ads', 26),
   ('other_ads',    'إعلانات أخرى',     'Other ads',     27)
 ) as a (key, name_ar, name_en, sort_order)
  join chat.fin_department d on d.organization_id = o.id and d.key = 'sales'
on conflict (organization_id, key) do nothing;

-- ---------------------------------------------------------------------------
-- Recurring expenses and their drafts
-- ---------------------------------------------------------------------------
create table if not exists chat.expense_recurring (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(btrim(name)) between 1 and 120),
  department_id   uuid not null references chat.fin_department (id),
  account_id      uuid not null references chat.fin_account (id),
  currency        text not null references chat.fin_currency (code),
  amount_minor    bigint not null check (amount_minor > 0),
  day_of_month    smallint not null check (day_of_month between 1 and 31),
  note            text check (note is null or length(note) <= 200),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  stopped_at      timestamptz
);

-- ---------------------------------------------------------------------------
-- The expenses (append-only)
-- ---------------------------------------------------------------------------
create table if not exists chat.expense (
  organization_id    uuid not null default chat.default_organization_id() references chat.organization (id),
  id                 uuid primary key default gen_random_uuid(),
  kind               text not null check (kind in ('expense', 'ads', 'reversal')),
  expense_date       date not null,
  department_id      uuid not null references chat.fin_department (id),
  account_id         uuid not null references chat.fin_account (id),
  currency           text not null references chat.fin_currency (code),
  amount_minor       bigint not null check (amount_minor > 0),
  rate_units_per_usd numeric(20, 8) not null check (rate_units_per_usd > 0),
  rate_date          date not null,
  rate_source        text not null,
  amount_usd_minor   bigint not null check (amount_usd_minor > 0),
  note               text check (note is null or length(note) <= 200),
  -- An object-storage key under finance-receipts/<organization>/ (the receipt file), checked by the API when it is attached.
  receipt_key        text check (receipt_key is null or receipt_key ~ '^finance-receipts/[0-9a-f-]{36}/[A-Za-z0-9._-]{8,120}$'),
  ads_platform       text check (ads_platform is null or ads_platform in ('meta', 'google', 'tiktok', 'snapchat', 'other')),
  campaign           text check (campaign is null or length(btrim(campaign)) between 1 and 120),
  period_from        date,
  period_to          date,
  recurring_id       uuid references chat.expense_recurring (id),
  reverses_expense_id uuid unique references chat.expense (id),
  reverse_reason     text check (reverse_reason is null or length(reverse_reason) <= 200),
  created_at         timestamptz not null default now(),
  check ((kind = 'reversal') = (reverses_expense_id is not null)),
  check ((kind = 'reversal') = (reverse_reason is not null)),
  check (kind <> 'ads' or (ads_platform is not null and campaign is not null and period_from is not null and period_to is not null and period_to >= period_from)),
  check (kind = 'ads' or (ads_platform is null and campaign is null and period_from is null and period_to is null))
);
create index if not exists expense_org_date on chat.expense (organization_id, expense_date desc);

create table if not exists chat.expense_draft (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  recurring_id    uuid not null references chat.expense_recurring (id),
  month           date not null check (month = date_trunc('month', month)::date),
  due_date        date not null,
  amount_minor    bigint not null check (amount_minor > 0),
  status          text not null default 'draft' check (status in ('draft', 'confirmed', 'skipped')),
  expense_id      uuid references chat.expense (id),
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  unique (recurring_id, month),
  check ((status = 'confirmed') = (expense_id is not null))
);

create table if not exists chat.expense_posting (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  expense_id      uuid not null unique references chat.expense (id),
  entry_id        uuid not null unique references chat.fin_entry (id),
  created_at      timestamptz not null default now()
);

-- An expense is never changed or deleted: a correction is a reversal row (and a reversing ledger entry).
create or replace function chat.expense_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'expenses are never changed or deleted (%): reverse the expense instead', tg_table_name
    using errcode = 'P0001', hint = 'finance_append_only';
end
$$;
drop trigger if exists expense_append_only on chat.expense;
create trigger expense_append_only before update or delete on chat.expense for each row execute function chat.expense_append_only();
drop trigger if exists expense_posting_append_only on chat.expense_posting;
create trigger expense_posting_append_only before update or delete on chat.expense_posting for each row execute function chat.expense_append_only();

-- ---------------------------------------------------------------------------
-- The one list
-- ---------------------------------------------------------------------------
create or replace view chat.money_out_v as
select e.organization_id, e.id, e.kind, e.expense_date, e.department_id, e.account_id,
       d.key as dept_key, d.name_ar as dept_ar, d.name_en as dept_en,
       a.key as acct_key, a.name_ar as acct_ar, a.name_en as acct_en,
       e.currency, e.amount_minor, e.rate_units_per_usd, e.amount_usd_minor, e.note,
       (e.receipt_key is not null) as has_receipt, e.ads_platform, e.campaign, e.period_from, e.period_to,
       (e.recurring_id is not null) as recurring,
       exists (select 1 from chat.expense r where r.reverses_expense_id = e.id) as reversed,
       e.reverses_expense_id, e.reverse_reason, e.created_at,
       case
         when p.id is not null then 'posted'
         when e.kind = 'reversal' then
           case when exists (select 1 from chat.expense_posting op where op.expense_id = e.reverses_expense_id) then 'waiting' else 'not_in_books' end
         when exists (select 1 from chat.expense r where r.reverses_expense_id = e.id) then 'not_in_books'
         when s.books_start_date is null or e.expense_date < s.books_start_date then 'not_in_books'
         else 'waiting'
       end as ledger
  from chat.expense e
  join chat.fin_department d on d.id = e.department_id
  join chat.fin_account a on a.id = e.account_id
  left join chat.expense_posting p on p.expense_id = e.id
  left join chat.fin_setting s on s.organization_id = e.organization_id;

-- ---------------------------------------------------------------------------
-- Posting
-- ---------------------------------------------------------------------------
create or replace function chat.money_out_post_pending(p_org uuid)
returns table (posted integer, waiting integer)
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_start date;
  v_cash uuid;
  v_posted integer := 0; v_waiting integer := 0;
  r record;
  v_entry uuid; v_day date; l record;
begin
  select books_start_date into v_start from chat.fin_setting where organization_id = p_org;
  if v_start is null then return query select 0, 0; return; end if;
  select id into v_cash from chat.fin_account where organization_id = p_org and key = 'cash_bank';

  -- An expense (never one that has been reversed before it reached the books): money out of cash and bank to its money line.
  for r in
    select e.*, a.name_en as acct_en from chat.expense e
      join chat.fin_account a on a.id = e.account_id
     where e.organization_id = p_org and e.kind in ('expense', 'ads') and e.expense_date >= v_start
       and not exists (select 1 from chat.expense_posting x where x.expense_id = e.id)
       and not exists (select 1 from chat.expense x where x.reverses_expense_id = e.id)
     order by e.expense_date, e.created_at, e.id
  loop
    begin
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref)
        values (p_org, r.expense_date, left(case when r.kind = 'ads' then format('Ads: %s - %s', r.ads_platform, r.campaign) else format('Expense: %s', r.acct_en) end, 200),
                'expense', r.id::text)
        returning id into v_entry;
      insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                       rate_units_per_usd, rate_date, rate_source, amount_usd_minor, memo)
        values (p_org, v_entry, 1, v_cash, r.department_id, 'credit', r.currency, r.amount_minor, r.rate_units_per_usd, r.rate_date, r.rate_source, r.amount_usd_minor, null),
               (p_org, v_entry, 2, r.account_id, r.department_id, 'debit', r.currency, r.amount_minor, r.rate_units_per_usd, r.rate_date, r.rate_source, r.amount_usd_minor, r.note);
      insert into chat.expense_posting (organization_id, expense_id, entry_id) values (p_org, r.id, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  -- A reversal of an expense that was posted: the same entry with the sides swapped, dated the reversal's own day (the API picks the
-- first open day) or the books start date.
  for r in
    select rv.id as reversal_id, rv.reverse_reason, rv.expense_date as reversal_date, op.entry_id as orig_entry
      from chat.expense rv
      join chat.expense_posting op on op.expense_id = rv.reverses_expense_id
     where rv.organization_id = p_org and rv.kind = 'reversal'
       and not exists (select 1 from chat.expense_posting x where x.expense_id = rv.id)
     order by rv.created_at, rv.id
  loop
    begin
      v_day := greatest(r.reversal_date, v_start);
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref, reverses_entry_id)
        select p_org, v_day, left(format('Reversal: %s (%s)', f.description, r.reverse_reason), 200), 'expense_reversal', r.reversal_id::text, r.orig_entry
          from chat.fin_entry f where f.id = r.orig_entry
        returning id into v_entry;
      for l in select * from chat.fin_entry_line where entry_id = r.orig_entry order by line_no loop
        insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                         rate_units_per_usd, rate_date, rate_source, amount_usd_minor, subject_staff_id, memo)
          values (p_org, v_entry, l.line_no, l.account_id, l.department_id, case l.side when 'debit' then 'credit' else 'debit' end,
                  l.currency, l.amount_minor, l.rate_units_per_usd, l.rate_date, l.rate_source, l.amount_usd_minor, l.subject_staff_id, l.memo);
      end loop;
      insert into chat.expense_posting (organization_id, expense_id, entry_id) values (p_org, r.reversal_id, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  return query select v_posted, v_waiting;
end
$$;

-- Drafts of the recurring expenses for the month of p_today: one per recurring expense and month, however often this runs.
create or replace function chat.money_out_generate_drafts(p_org uuid, p_today date)
returns integer
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_first date := date_trunc('month', p_today)::date;
  v_last date := (date_trunc('month', p_today) + interval '1 month - 1 day')::date;
  n integer;
begin
  insert into chat.expense_draft (organization_id, recurring_id, month, due_date, amount_minor)
    select r.organization_id, r.id, v_first, least(v_first + (r.day_of_month - 1), v_last), r.amount_minor
      from chat.expense_recurring r
     where r.organization_id = p_org and r.active
    on conflict (recurring_id, month) do nothing;
  get diagnostics n = row_count;
  return n;
end
$$;

-- ---------------------------------------------------------------------------
-- Row level security (organization isolation; the super admin reads) and grants
-- ---------------------------------------------------------------------------
do $rls$
declare
  t text;
begin
  foreach t in array array['expense', 'expense_recurring', 'expense_draft', 'expense_posting'] loop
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

grant select, insert on chat.expense, chat.expense_posting to chat_app;
grant select, insert, update on chat.expense_recurring, chat.expense_draft to chat_app;
grant select on chat.expense, chat.expense_recurring, chat.expense_draft, chat.expense_posting to authenticated;
grant select, insert, update, delete on chat.expense, chat.expense_recurring, chat.expense_draft, chat.expense_posting to service_role;

comment on table chat.expense is 'PD-75 phase 4: an expense, an ad spend or a reversal. Append-only; a correction is a reversal.';
