-- Rollback of 20261216100000_chat_money_in. Run it only after the API of this change is rolled back.
-- Ledger entries already posted stay in chat.fin_entry (append-only); only the link to their payments is dropped.
drop trigger if exists payment_set_department on chat.payment;
drop function if exists chat.payment_set_department();
drop function if exists chat.money_in_retag(uuid, text, uuid, text, uuid, text);
drop function if exists chat.money_in_post_pending(uuid);
drop function if exists chat.money_in_reverse(uuid, uuid, text);
drop function if exists chat.money_in_feature_on(uuid);
drop view if exists chat.money_in_v;
drop table if exists chat.money_in_posting, chat.stripe_charge_refund, chat.stripe_charge cascade;
drop function if exists chat.money_in_default_department(uuid, uuid);
alter table chat.payment
  drop column if exists department, drop column if exists tag_reason, drop column if exists tag_changed_by,
  drop column if exists tag_changed_at, drop column if exists stripe_fee_minor, drop column if exists stripe_fee_currency;
delete from chat.config where key in ('feature.money_in', 'money_in.bands_aed');
