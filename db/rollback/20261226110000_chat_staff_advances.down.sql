-- Rollback of 20261226110000_chat_staff_advances. Run it only after the API of this change is rolled back.
-- It drops the original amount/currency/rate columns and restores the guard that refuses every update of an advance.
alter table chat.payroll_advance
  drop column if exists original_currency, drop column if exists original_minor, drop column if exists original_per_usd,
  drop column if exists egp_per_usd, drop column if exists installment_changed_by, drop column if exists installment_changed_at;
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
