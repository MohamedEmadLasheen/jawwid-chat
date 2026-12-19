-- Rollback of 20261216110000_chat_detailed_search. Run it only after the API of this change is rolled back.
drop index if exists chat.contact_search_name_idx, chat.learner_search_name_idx, chat.family_search_name_idx,
  chat.teacher_search_name_idx, chat.staff_search_name_idx, chat.parent_file_search_tail_idx,
  chat.teacher_file_search_tail_idx, chat.parent_file_search_email_idx, chat.teacher_file_search_email_idx,
  chat.stripe_customer_search_idx, chat.payment_search_pi_idx, chat.payment_search_charge_idx, chat.payment_search_customer_idx;
drop function if exists chat.search_learner_status(uuid);
drop function if exists chat.phone_digits(text);
drop function if exists chat.search_fold(text);
-- pg_trgm stays: chat.message search (20261020140000) uses it.
