-- Rollback of 20261204110000_chat_payment_opens_sessions.sql.
-- REFUSES while any payment-sourced subscription exists: a subscription is append-only (voided, never deleted), so the
-- old source list cannot be restored over them. Archive or keep the migration instead.
do $$
begin
  if exists (select 1 from chat.learner_subscription where source = 'payment') then
    raise exception 'payment-sourced subscriptions exist; keep the migration';
  end if;
end $$;

drop trigger if exists payment_voids_its_lessons on chat.payment;
drop function if exists chat.payment_voids_its_lessons();
drop index if exists chat.learner_subscription_one_per_payment;
alter table chat.learner_subscription drop constraint if exists learner_subscription_payment_source;
alter table chat.learner_subscription drop constraint if exists learner_subscription_source_check;
alter table chat.learner_subscription add constraint learner_subscription_source_check
  check (source in ('payment_request', 'instalment_plan', 'staff', 'backfill', 'carried_over'));
alter table chat.learner_subscription drop column if exists payment_id;
