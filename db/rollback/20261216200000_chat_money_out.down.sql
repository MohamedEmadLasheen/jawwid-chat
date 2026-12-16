-- Rollback of 20261216200000_chat_money_out. Run it only after the API of this change is rolled back.
-- Ledger entries already posted stay in chat.fin_entry (append-only); only the link to their expenses is dropped.
drop view if exists chat.money_out_v;
drop function if exists chat.money_out_generate_drafts(uuid, date);
drop function if exists chat.money_out_post_pending(uuid);
drop table if exists chat.expense_posting, chat.expense_draft, chat.expense, chat.expense_recurring cascade;
drop function if exists chat.expense_append_only();
delete from chat.config where key = 'feature.money_out';
-- The two added ads lines (snapchat_ads, other_ads) stay: ledger lines may already point at them.
