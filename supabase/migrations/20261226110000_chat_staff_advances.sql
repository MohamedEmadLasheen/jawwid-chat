-- Staff advances (السلف for every employee). Extends PD-82 advances:
--   * an advance is stored in EGP (amount_minor, installment_minor, remaining all EGP); the amount and currency the person typed
--     (EGP, USD or AED) and the rates used on that day are kept on the record for display and audit. Older rows have these null:
--     they keep their own currency column and behave as before.
--   * the monthly installment may change after it is set (the API allows the owner alone). Nothing else about an advance is ever edited.
alter table chat.payroll_advance
  add column if not exists original_currency   text references chat.fin_currency (code),
  add column if not exists original_minor      bigint check (original_minor is null or original_minor > 0),
  -- Units of original_currency per 1 USD and EGP per 1 USD on the day it was recorded (null when the advance was typed in EGP).
  add column if not exists original_per_usd    numeric(20, 8) check (original_per_usd is null or original_per_usd > 0),
  add column if not exists egp_per_usd         numeric(20, 8) check (egp_per_usd is null or egp_per_usd > 0),
  add column if not exists installment_changed_by uuid references chat.staff (id),
  add column if not exists installment_changed_at timestamptz;

create or replace function chat.payroll_advance_guard() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    -- Only the installment may change (the API lets the owner alone do it); every other column is fixed.
    if (to_jsonb(new) - 'installment_minor' - 'installment_changed_by' - 'installment_changed_at')
       is distinct from (to_jsonb(old) - 'installment_minor' - 'installment_changed_by' - 'installment_changed_at') then
      raise exception 'an advance is never edited: remove it (before any installment) and enter it again' using errcode = 'P0001', hint = 'payroll_advance_no_update';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' and exists (select 1 from chat.payroll_advance_deduction d where d.advance_id = old.id) then
    raise exception 'an advance with installments taken is never deleted' using errcode = 'P0001', hint = 'payroll_advance_used';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
