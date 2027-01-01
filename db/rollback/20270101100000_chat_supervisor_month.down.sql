-- Rolls back PD-103: the credited supervisor on a payment and its functions. The money-in tag trigger goes back to its original body.
create or replace function chat.payment_set_department() returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if new.department is null then
    new.department := chat.money_in_default_department(new.family_id, new.id);
  end if;
  return new;
end
$$;
drop function if exists chat.payment_credit_backfill(date);
drop function if exists chat.payment_credit_supervisor(uuid, uuid, uuid, uuid, uuid, uuid, timestamptz);
drop function if exists chat.learner_supervisor_at(uuid, timestamptz);
drop function if exists chat.trial_supervisor(uuid);
drop index if exists chat.payment_credited_idx;
drop index if exists chat.payment_org_paid_on_idx;
alter table chat.payment drop constraint if exists payment_credit_both, drop column if exists credit_basis, drop column if exists credited_supervisor_id;
