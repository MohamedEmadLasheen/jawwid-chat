-- PD-75 Accounts, payroll tabs per department (المرتبات).
--
--   * chat.salary_entry: one salary a department manager (or the owner) records for one person for one month, in a pay tab
--     (sales, operations, supervision, marketing). It starts 'entered'; the finance owner approves it; an approved row is
--     read-only for every writer (trigger), and so is any row of a locked month. Only the owner un-approves (reason required, history kept). Original amount + currency (default EGP) + the
--     rate on the day + the USD amount are stored, as everywhere in the books.
--   * Two expense lines the Operations manager records from the "other expenses" tab (maintenance, entertainment). Those entries go
--     to the existing expenses ledger (chat.expense), not to a second ledger.
--   * The feature is behind chat.config 'feature.payroll_tabs' = {"staff": [...]}: only the people listed see the tabs. It is seeded
--     with the super admin named "Jawwid Management" alone, so the owner tries it first.
-- Forward-only. Rollback: db/rollback/20261218200000_chat_payroll_tabs.down.sql (run it only after the API of this change is rolled back).

insert into chat.config (key, value, scope, description)
select 'feature.payroll_tabs',
       jsonb_build_object('staff', coalesce((select jsonb_agg(s.id::text) from chat.staff s where s.role = 'super_admin' and s.name = 'Jawwid Management'), '[]'::jsonb)),
       'global',
       'PD-75 payroll tabs. staff: the staff ids who see the department pay tabs (then the finance rules decide which tab and what they may do).'
on conflict (key) do nothing;

insert into chat.fin_account (organization_id, key, name_ar, name_en, kind, department_id, is_system, sort_order)
select o.id, a.key, a.name_ar, a.name_en, 'expense', d.id, false, a.sort_order
  from chat.organization o
 cross join (values
   ('maintenance',   'صيانة',  'Maintenance',   26),
   ('entertainment', 'ترفيه',  'Entertainment', 27)
 ) as a (key, name_ar, name_en, sort_order)
  join chat.fin_department d on d.organization_id = o.id and d.key = 'operations'
on conflict (organization_id, key) do nothing;

-- Marketing is its own department line in the month result (it holds the media buyer, designer and others): not counted under Sales.
insert into chat.fin_department (organization_id, key, name_ar, name_en, org_department_kind, sort_order)
select o.id, 'marketing', 'التسويق', 'Marketing', null, 7 from chat.organization o
on conflict (organization_id, key) do nothing;

insert into chat.fin_account (organization_id, key, name_ar, name_en, kind, department_id, is_system, sort_order)
select o.id, 'marketing_salaries', 'مرتبات التسويق', 'Marketing salaries', 'expense', d.id, false, 28
  from chat.organization o join chat.fin_department d on d.organization_id = o.id and d.key = 'marketing'
on conflict (organization_id, key) do nothing;

create table if not exists chat.salary_entry (
  organization_id    uuid not null default chat.default_organization_id() references chat.organization (id),
  id                 uuid primary key default gen_random_uuid(),
  month              date not null check (month = date_trunc('month', month)::date),
  tab                text not null check (tab in ('sales', 'operations', 'supervision', 'marketing')),
  -- Who is paid: a staff member, or (marketing only) a typed name. Exactly one of the two.
  payee_staff_id     uuid references chat.staff (id),
  payee_name         text check (payee_name is null or length(btrim(payee_name)) between 1 and 120),
  currency           text not null default 'EGP' references chat.fin_currency (code),
  amount_minor       bigint not null check (amount_minor > 0 and amount_minor < 100000000000000),
  rate_units_per_usd numeric(20, 8) not null check (rate_units_per_usd > 0),
  rate_date          date not null,
  amount_usd_minor   bigint not null check (amount_usd_minor > 0),
  note               text check (note is null or length(note) <= 200),
  status             text not null default 'entered' check (status in ('entered', 'approved')),
  entered_by         uuid not null references chat.staff (id),
  entered_at         timestamptz not null default now(),
  approved_by        uuid references chat.staff (id),
  approved_at        timestamptz,
  updated_at         timestamptz not null default now(),
  check ((payee_staff_id is not null) <> (payee_name is not null)),
  check (payee_name is null or tab = 'marketing'),
  check ((status = 'approved') = (approved_by is not null and approved_at is not null))
);
create unique index if not exists salary_entry_one_per_staff on chat.salary_entry (organization_id, month, tab, payee_staff_id) where payee_staff_id is not null;
create index if not exists salary_entry_month on chat.salary_entry (organization_id, month, tab);

create or replace function chat.salary_entry_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_org uuid;
  v_month date;
begin
  v_org := case when tg_op = 'INSERT' then new.organization_id else old.organization_id end;
  v_month := case when tg_op = 'INSERT' then new.month else old.month end;
  if exists (select 1 from chat.fin_period_lock l where l.organization_id = v_org and l.month = v_month) then
    raise exception 'the month % is locked: it cannot change', to_char(v_month, 'YYYY-MM') using errcode = 'P0001', hint = 'month_locked';
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'approved' and not exists (select 1 from chat.staff s where s.id = new.approved_by and s.role = 'super_admin') then
      raise exception 'a salary is approved by the finance owner' using errcode = 'P0001', hint = 'salary_approval';
    end if;
    return new;
  end if;
  if old.status = 'approved' then
    -- The one way back: the owner's un-approval, which writes its history row (who, when, why) in this same transaction first.
    if tg_op = 'UPDATE' and new.status = 'entered' and new.approved_by is null and new.approved_at is null
       and new.amount_minor = old.amount_minor and new.currency = old.currency and new.amount_usd_minor = old.amount_usd_minor
       and new.rate_units_per_usd = old.rate_units_per_usd and new.note is not distinct from old.note
       and exists (select 1 from chat.salary_entry_history h where h.entry_id = old.id and h.action = 'unapproved' and h.at = now()) then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'an approved salary is read-only' using errcode = 'P0001', hint = 'salary_approved_readonly';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.organization_id <> old.organization_id or new.month <> old.month or new.tab <> old.tab
     or new.payee_staff_id is distinct from old.payee_staff_id or new.payee_name is distinct from old.payee_name
     or new.entered_by <> old.entered_by then
    raise exception 'a salary cannot move to another month, tab or person' using errcode = 'P0001', hint = 'salary_key';
  end if;
  if new.status = 'approved' and not exists (select 1 from chat.staff s where s.id = new.approved_by and s.role = 'super_admin') then
    raise exception 'a salary is approved by the finance owner' using errcode = 'P0001', hint = 'salary_approval';
  end if;
  if new.status = 'approved' and new.approved_by = new.payee_staff_id then
    raise exception 'nobody approves their own pay' using errcode = 'P0001', hint = 'salary_self_approval';
  end if;
  new.updated_at := now();
  return new;
end
$$;

-- Who un-approved a salary, when and why. Append-only; written in the same transaction as the un-approval.
create table if not exists chat.salary_entry_history (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              bigint generated always as identity primary key,
  entry_id        uuid not null references chat.salary_entry (id) on delete cascade,
  action          text not null check (action = 'unapproved'),
  by_staff_id     uuid not null references chat.staff (id),
  at              timestamptz not null default now(),
  reason          text not null check (length(btrim(reason)) between 1 and 200)
);
create index if not exists salary_entry_history_entry on chat.salary_entry_history (entry_id, at);

create or replace function chat.salary_entry_history_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'the un-approval history is never changed or deleted' using errcode = 'P0001', hint = 'finance_append_only';
  end if;
  if not exists (select 1 from chat.staff s where s.id = new.by_staff_id and s.role = 'super_admin') then
    raise exception 'only the finance owner un-approves a salary' using errcode = 'P0001', hint = 'salary_unapprove_owner';
  end if;
  if not exists (select 1 from chat.salary_entry e where e.id = new.entry_id and e.status = 'approved') then
    raise exception 'only an approved salary is un-approved' using errcode = 'P0001', hint = 'salary_unapprove_state';
  end if;
  if exists (select 1 from chat.salary_entry e join chat.fin_period_lock l on l.organization_id = e.organization_id and l.month = e.month where e.id = new.entry_id) then
    raise exception 'the month is locked: it cannot change' using errcode = 'P0001', hint = 'month_locked';
  end if;
  return new;
end
$$;
drop trigger if exists salary_entry_history_guard on chat.salary_entry_history;
create trigger salary_entry_history_guard before insert or update or delete on chat.salary_entry_history for each row execute function chat.salary_entry_history_guard();

drop trigger if exists salary_entry_guard on chat.salary_entry;
create trigger salary_entry_guard before insert or update or delete on chat.salary_entry for each row execute function chat.salary_entry_guard();

alter table chat.salary_entry enable row level security;
drop policy if exists salary_entry_organization_isolation on chat.salary_entry;
create policy salary_entry_organization_isolation on chat.salary_entry as restrictive for all
  using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id());
drop policy if exists salary_entry_read_by_super_admin on chat.salary_entry;
create policy salary_entry_read_by_super_admin on chat.salary_entry for select to authenticated
  using (coalesce(chat.current_staff_role() = 'super_admin', false));

alter table chat.salary_entry_history enable row level security;
drop policy if exists salary_entry_history_organization_isolation on chat.salary_entry_history;
create policy salary_entry_history_organization_isolation on chat.salary_entry_history as restrictive for all
  using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id());
drop policy if exists salary_entry_history_read_by_super_admin on chat.salary_entry_history;
create policy salary_entry_history_read_by_super_admin on chat.salary_entry_history for select to authenticated
  using (coalesce(chat.current_staff_role() = 'super_admin', false));
grant select, insert on chat.salary_entry_history to chat_app;
grant select on chat.salary_entry_history to authenticated;
grant select, insert, update, delete on chat.salary_entry_history to service_role;

grant select, insert, update, delete on chat.salary_entry to chat_app;
grant select on chat.salary_entry to authenticated;
grant select, insert, update, delete on chat.salary_entry to service_role;

comment on table chat.salary_entry is 'PD-75 payroll tabs: a salary entered by a department manager (or the owner) and approved by the finance owner; approved = read-only; locked month = frozen.';
