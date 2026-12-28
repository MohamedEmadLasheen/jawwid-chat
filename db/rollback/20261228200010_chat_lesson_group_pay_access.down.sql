-- Rollback of 20261228200010_chat_lesson_group_pay_access.
revoke select, insert on chat.lesson_group_pay from chat_app;
drop policy if exists lesson_group_pay_finance on chat.lesson_group_pay;
drop policy if exists lesson_group_pay_organization_isolation on chat.lesson_group_pay;
