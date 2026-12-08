-- A recorded payment opens the child's sessions (owner, 2026-12-04).
--
-- Until now only a payment request that carried `lessons_included` (or an instalment plan with its own package)
-- credited lessons. A payment recorded any other way -- bank transfer or cash entered by hand, a card payment of a
-- request with no package, a payment with no request at all -- credited nothing, so a family that had paid still
-- showed no lessons. The API (PaymentLedger.record, the one place every payment path goes through) now credits the
-- child's next month for such a payment. This migration gives that credit a home:
--
--   chat.learner_subscription.source   'payment'  (the credit a payment itself made)
--   chat.learner_subscription.payment_id        the payment it came from (exactly when source = 'payment')
--
-- and makes voiding the payment void the credit, as it already does for a request's credit.
-- Idempotent; the previous API only ever writes the old sources, which still work.

alter table chat.learner_subscription add column if not exists payment_id uuid;

alter table chat.learner_subscription drop constraint if exists learner_subscription_source_check;
alter table chat.learner_subscription add constraint learner_subscription_source_check
  check (source in ('payment_request', 'instalment_plan', 'staff', 'backfill', 'carried_over', 'payment'));

alter table chat.learner_subscription drop constraint if exists learner_subscription_payment_source;
alter table chat.learner_subscription add constraint learner_subscription_payment_source
  check ((source = 'payment') = (payment_id is not null));

-- A payment credits its lessons once while it stands; a void frees it.
create unique index if not exists learner_subscription_one_per_payment on chat.learner_subscription (payment_id)
  where payment_id is not null and voided_at is null;

create or replace function chat.payment_voids_its_lessons()
returns trigger
language plpgsql
security definer
set search_path = chat, pg_temp
as $$
begin
  if old.voided_at is null and new.voided_at is not null then
    update chat.learner_subscription
       set voided_at = now(), void_reason = 'the payment for it was voided'
     where payment_id = new.id and voided_at is null;
  end if;
  return null;
end;
$$;

revoke all on function chat.payment_voids_its_lessons() from public;

drop trigger if exists payment_voids_its_lessons on chat.payment;
create trigger payment_voids_its_lessons
  after update of voided_at on chat.payment
  for each row execute function chat.payment_voids_its_lessons();
