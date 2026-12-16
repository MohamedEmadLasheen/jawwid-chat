-- Detailed search (2026-12-16): one folding rule for names and one for phone numbers, and the indexes that keep the
-- admin search fast. No table and no column changes; read-only helpers and indexes only.
--
-- chat.search_fold(text): what two spellings of the same Arabic or English name have in common. Lower case, no
-- tashkeel or tatweel, alef forms (أ إ آ ٱ) -> ا, ة -> ه, ى -> ي, ؤ -> و, ئ -> ي, Arabic-Indic digits -> 0-9, runs of spaces
-- -> one. The API folds the typed text the same way (SQL, never twice in two languages), so index and query agree.
-- chat.phone_digits(text): digits only, a leading 00 dropped. A phone is compared by its last 7+ digits.
--
-- Rollback: db/rollback/20261216110000_chat_detailed_search.down.sql.
create extension if not exists pg_trgm;

create or replace function chat.search_fold(t text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(
    translate(
      lower(regexp_replace(coalesce(t, ''), '[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]', '', 'g')),
      U&'\0623\0625\0622\0671\0629\0649\0624\0626\0660\0661\0662\0663\0664\0665\0666\0667\0668\0669\06F0\06F1\06F2\06F3\06F4\06F5\06F6\06F7\06F8\06F9',
      'ااااهيوي01234567890123456789'),
    '\s+', ' ', 'g'))
$$;

create or replace function chat.phone_digits(t text) returns text
language sql immutable parallel safe as $$
  select regexp_replace(regexp_replace(chat.search_fold(t), '[^0-9]', '', 'g'), '^00', '')
$$;

-- Names: partial match is a trigram (ILIKE-style) lookup on the folded name.
create index if not exists contact_search_name_idx on chat.contact using gin (chat.search_fold(name) gin_trgm_ops);
create index if not exists learner_search_name_idx on chat.learner using gin (chat.search_fold(name) gin_trgm_ops);
create index if not exists family_search_name_idx on chat.family using gin (chat.search_fold(display_name) gin_trgm_ops);
create index if not exists teacher_search_name_idx on chat.teacher using gin (chat.search_fold(name) gin_trgm_ops);
create index if not exists staff_search_name_idx on chat.staff using gin (chat.search_fold(name) gin_trgm_ops);

-- Phone: the last seven digits are the key; the rest is compared after the lookup.
create index if not exists parent_file_search_tail_idx on chat.parent_file (organization_id, right(chat.phone_digits(phone), 7));
create index if not exists teacher_file_search_tail_idx on chat.teacher_file (organization_id, right(chat.phone_digits(phone), 7));
-- E-mail: partial, case-insensitive.
create index if not exists parent_file_search_email_idx on chat.parent_file using gin (lower(email) gin_trgm_ops);
create index if not exists teacher_file_search_email_idx on chat.teacher_file using gin (lower(email) gin_trgm_ops);

-- Stripe references: a customer, a payment intent or a charge, typed whole or in part.
create index if not exists stripe_customer_search_idx on chat.stripe_customer using gin (lower(stripe_customer_id) gin_trgm_ops);
create index if not exists payment_search_pi_idx on chat.payment using gin (lower(stripe_payment_intent_id) gin_trgm_ops);
create index if not exists payment_search_charge_idx on chat.payment using gin (lower(stripe_charge_id) gin_trgm_ops);
create index if not exists payment_search_customer_idx on chat.payment using gin (lower(stripe_customer_id) gin_trgm_ops);

-- A child's standing, one rule for the search and its filter: ended (a permanent suspension is active), paused (a
-- temporary one), active (a package that is not voided), otherwise trial (no paid package yet).
create or replace function chat.search_learner_status(learner uuid) returns text
language sql stable parallel safe as $$
  select case
    when exists (select 1 from chat.learner_suspension s where s.learner_id = learner and s.status = 'active' and s.kind = 'permanent') then 'ended'
    when exists (select 1 from chat.learner_suspension s where s.learner_id = learner and s.status = 'active') then 'paused'
    when exists (select 1 from chat.learner_subscription b where b.learner_id = learner and b.voided_at is null) then 'active'
    else 'trial' end
$$;
