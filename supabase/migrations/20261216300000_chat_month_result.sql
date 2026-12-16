-- PD-75 Accounts phase 5: the month result ("نتيجة الشهر"). Per department and in total: money in, money out, result. The page reads
-- phases 3 and 4 as they are (nothing here changes money in, money out or the ledger) and adds one thing: a hand-typed salaries
-- total per department per month, until payroll (phase 6) exists.
--
--   * chat.month_salary: one total (USD) per department per month. It may be typed and changed until the month is locked; a locked
--     month, or a month with no books start date yet, refuses it in the database too, so no writer can get round the page.
-- The feature is off by default: chat.config 'feature.month_result' = {"staff": []}.

insert into chat.config (key, value, scope, description)
values ('feature.month_result', '{"staff": []}'::jsonb, 'global',
        'PD-75 phase 5. staff: the staff ids who see the month result page (the finance owner only; everyone else gets a 404).')
on conflict (key) do nothing;

create table if not exists chat.month_salary (
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  month            date not null check (month = date_trunc('month', month)::date),
  department_id    uuid not null references chat.fin_department (id),
  amount_usd_minor bigint not null check (amount_usd_minor >= 0 and amount_usd_minor < 100000000000),
  updated_at       timestamptz not null default now(),
  primary key (organization_id, month, department_id)
);

create or replace function chat.month_salary_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_start date;
begin
  if tg_op = 'DELETE' then
    raise exception 'a salaries total is never deleted: set it to 0' using errcode = 'P0001', hint = 'month_salary_no_delete';
  end if;
  select books_start_date into v_start from chat.fin_setting where organization_id = new.organization_id;
  if v_start is null then
    raise exception 'the books start date is not set: nothing can be recorded yet' using errcode = 'P0001', hint = 'books_not_started';
  end if;
  if new.month < date_trunc('month', v_start)::date then
    raise exception 'the month % is before the books start date %', to_char(new.month, 'YYYY-MM'), v_start using errcode = 'P0001', hint = 'before_books_start';
  end if;
  if exists (select 1 from chat.fin_period_lock l where l.organization_id = new.organization_id and l.month = new.month) then
    raise exception 'the month % is locked: it cannot change', to_char(new.month, 'YYYY-MM') using errcode = 'P0001', hint = 'month_locked';
  end if;
  if tg_op = 'UPDATE' and (new.organization_id <> old.organization_id or new.month <> old.month or new.department_id <> old.department_id) then
    raise exception 'a salaries total cannot move to another month or department' using errcode = 'P0001', hint = 'month_salary_key';
  end if;
  new.updated_at := now();
  return new;
end
$$;

drop trigger if exists month_salary_guard on chat.month_salary;
create trigger month_salary_guard before insert or update or delete on chat.month_salary for each row execute function chat.month_salary_guard();

alter table chat.month_salary enable row level security;
drop policy if exists month_salary_organization_isolation on chat.month_salary;
create policy month_salary_organization_isolation on chat.month_salary as restrictive for all
  using (organization_id = chat.current_organization_id()) with check (organization_id = chat.current_organization_id());
drop policy if exists month_salary_read_by_super_admin on chat.month_salary;
create policy month_salary_read_by_super_admin on chat.month_salary for select to authenticated
  using (coalesce(chat.current_staff_role() = 'super_admin', false));

grant select, insert, update on chat.month_salary to chat_app;
grant select on chat.month_salary to authenticated;
grant select, insert, update, delete on chat.month_salary to service_role;

comment on table chat.month_salary is 'PD-75 phase 5: the hand-typed salaries total of a department for a month (USD), until payroll exists. Editable until the month is locked.';
