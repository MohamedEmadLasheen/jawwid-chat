-- Rollback of 20261222100000_chat_payroll_phase7 (PD-84). Run it only after the API of this change is rolled back.
-- It deletes the cross-sale markers and the record of which subscriptions were paid: export them first if they hold real numbers.
drop table if exists chat.payroll_award cascade;
drop table if exists chat.payroll_cross_sell cascade;
-- The rates the owner set stay in chat.config 'payroll.rates' (the older API ignores unknown keys).
