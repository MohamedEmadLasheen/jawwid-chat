-- PD-75 Accounts phase 3: money in. Every parent payment is tagged Sales or Operations, flows into the books (phase 2 ledger)
-- once the books have started, and can be listed and broken down. Nothing here touches teacher pay, lessons or the lock.
--
--   * chat.payment.department: Sales (the family's first paid subscription) or Operations (everything after), set by a trigger on
--     insert so every way a payment is recorded (staff, Stripe checkout, receipt approval) is tagged the same way.
--   * chat.stripe_charge: a Stripe charge Chat did not open itself (a recurring monthly charge, a payment taken elsewhere on the
--     same Stripe account). It is NOT a chat.payment: it never credits lessons or sends a parent notice (the lesson lock stays off,
--     recurring-billing note). Matched to a family, it counts as money in; unmatched, it waits on the super admin's list.
--   * chat.money_in_v: the one list of money in (payments + matched Stripe charges) the screen and the report read.
--   * chat.money_in_post_pending(): posts what has not been posted (income, the Stripe fee, refunds, voids) from the books start
--     date on; a month that is locked or a currency with no rate leaves the row waiting, never fails the caller.
-- The feature is off by default: chat.config 'feature.money_in' = {"ingest": false, "staff": []}.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
insert into chat.config (key, value, scope, description)
values
  ('feature.money_in', '{"ingest": false, "staff": []}'::jsonb, 'global',
   'PD-75 phase 3. ingest: foreign Stripe charges are recorded and payments are posted to the books. staff: the staff ids who see the money-in screens.'),
  ('money_in.bands_aed', '[200, 300, 500, 1000]'::jsonb, 'global',
   'PD-75 phase 3. The monthly-amount bands of the customer breakdown, in AED (upper bounds of the lower bands).')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- The tag on a payment
-- ---------------------------------------------------------------------------
alter table chat.payment
  add column if not exists department        text check (department in ('sales', 'operations')),
  add column if not exists tag_reason        text,
  add column if not exists tag_changed_by    uuid references chat.staff (id) on delete set null,
  add column if not exists tag_changed_at    timestamptz,
  add column if not exists stripe_fee_minor  bigint check (stripe_fee_minor is null or stripe_fee_minor >= 0),
  add column if not exists stripe_fee_currency text check (stripe_fee_currency is null or stripe_fee_currency ~ '^[A-Z]{3}$');

-- ---------------------------------------------------------------------------
-- Stripe charges Chat did not open
-- ---------------------------------------------------------------------------
create table if not exists chat.stripe_charge (
  organization_id   uuid not null default chat.default_organization_id() references chat.organization (id),
  id                uuid primary key default gen_random_uuid(),
  charge_id         text not null unique,
  payment_intent_id text,
  customer_id       text,
  invoice_id        text,
  -- Stripe's own reason for the invoice: subscription_create (the first), subscription_cycle (a renewal), ... Null for a one-off.
  billing_reason    text,
  amount_minor      bigint not null check (amount_minor > 0),
  currency          text not null check (currency ~ '^[A-Z]{3}$'),
  paid_on           date not null,
  fee_minor         bigint check (fee_minor is null or fee_minor >= 0),
  fee_currency      text check (fee_currency is null or fee_currency ~ '^[A-Z]{3}$'),
  refunded_minor    bigint not null default 0 check (refunded_minor >= 0),
  -- The months the subscription's price covers, when Stripe says (a monthly price: 1; a 3-month price: 3).
  plan_months       smallint check (plan_months is null or plan_months in (1, 3, 6, 12)),
  payer_email       text,
  livemode          boolean not null default false,
  family_id         uuid references chat.family (id) on delete set null,
  -- needs_matching: waits on the super admin; matched: counts as money in; ignored: not a parent's payment (the super admin said so).
  status            text not null default 'needs_matching' check (status in ('needs_matching', 'matched', 'ignored')),
  department        text check (department in ('sales', 'operations')),
  tag_reason        text,
  tag_changed_by    uuid references chat.staff (id) on delete set null,
  tag_changed_at    timestamptz,
  matched_by        uuid references chat.staff (id) on delete set null,
  matched_at        timestamptz,
  created_at        timestamptz not null default now(),
  check (status <> 'matched' or (family_id is not null and department is not null))
);
create index if not exists stripe_charge_status on chat.stripe_charge (organization_id, status, created_at desc);
create index if not exists stripe_charge_family on chat.stripe_charge (family_id) where family_id is not null;
create index if not exists stripe_charge_intent on chat.stripe_charge (payment_intent_id) where payment_intent_id is not null;

create table if not exists chat.stripe_charge_refund (
  organization_id  uuid not null default chat.default_organization_id() references chat.organization (id),
  id               uuid primary key default gen_random_uuid(),
  stripe_charge_id uuid not null references chat.stripe_charge (id) on delete cascade,
  stripe_refund_id text not null unique,
  amount_minor     bigint not null check (amount_minor > 0),
  created_at       timestamptz not null default now()
);

-- A family's first paid subscription is Sales; renewals, upgrades, new curricula, camps and siblings after it are Operations.
-- "Paid before" counts the family's standing payments and its matched Stripe charges; a trial payment (no family yet) is Sales.
create or replace function chat.money_in_default_department(p_family uuid, p_exclude uuid)
returns text
language sql stable
set search_path = chat, pg_temp
as $$
  select case
    when p_family is null then 'sales'
    when exists (select 1 from chat.payment p
                  where p.family_id = p_family and p.voided_at is null and p.id is distinct from p_exclude
                    and p.method in ('card', 'bank_transfer', 'invoice'))
      or exists (select 1 from chat.stripe_charge c
                  where c.family_id = p_family and c.status = 'matched' and c.id is distinct from p_exclude)
    then 'operations'
    else 'sales'
  end
$$;

-- ---------------------------------------------------------------------------
-- What has been posted to the books
-- ---------------------------------------------------------------------------
create table if not exists chat.money_in_posting (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  -- income | fee | refund | void
  kind            text not null check (kind in ('income', 'fee', 'refund', 'void')),
  -- The payment or stripe_charge id (income, fee, void) or the refund's id (refund).
  ref_id          uuid not null,
  entry_id        uuid not null unique references chat.fin_entry (id),
  created_at      timestamptz not null default now(),
  -- Set when a retag reversed this posting so the row can be posted again under the new department.
  superseded_at   timestamptz
);
create unique index if not exists money_in_posting_live on chat.money_in_posting (kind, ref_id) where superseded_at is null;

-- ---------------------------------------------------------------------------
-- The one list of money in
-- ---------------------------------------------------------------------------
create or replace view chat.money_in_v as
  select 'payment'::text as source, p.id, p.organization_id, p.family_id, p.method, p.amount_minor, p.currency, p.paid_on,
         p.department, p.stripe_fee_minor as fee_minor, p.stripe_fee_currency as fee_currency, p.voided_at,
         coalesce((select sum(r.amount_minor) from chat.payment_refund r where r.payment_id = p.id), 0)::bigint as refunded_minor,
         rq.plan_months::int as plan_months, p.tag_reason, p.recorded_at as created_at
    from chat.payment p
    left join chat.payment_request rq on rq.id = p.request_id
  union all
  select 'stripe'::text, c.id, c.organization_id, c.family_id, 'card'::text, c.amount_minor, c.currency, c.paid_on,
         c.department, c.fee_minor, c.fee_currency, null::timestamptz, c.refunded_minor,
         c.plan_months::int, c.tag_reason, c.created_at
    from chat.stripe_charge c
   where c.status = 'matched'
     and not exists (select 1 from chat.payment p
                      where p.stripe_charge_id = c.charge_id
                         or (c.payment_intent_id is not null and p.stripe_payment_intent_id = c.payment_intent_id));

-- ---------------------------------------------------------------------------
-- The tag, set on every payment as it is recorded
-- ---------------------------------------------------------------------------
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

drop trigger if exists payment_set_department on chat.payment;
create trigger payment_set_department before insert on chat.payment for each row execute function chat.payment_set_department();

-- Payments recorded before this change get their tag too (the report must work on them): the family's earliest standing payment is Sales.
update chat.payment p
   set department = case
         when p.family_id is null then 'sales'
         when p.id = (select p2.id from chat.payment p2
                       where p2.family_id = p.family_id and p2.voided_at is null and p2.method in ('card', 'bank_transfer', 'invoice')
                       order by p2.paid_on, p2.recorded_at, p2.id limit 1) then 'sales'
         else 'operations' end
 where p.department is null;

-- ---------------------------------------------------------------------------
-- Posting
-- ---------------------------------------------------------------------------
create or replace function chat.money_in_feature_on(p_org uuid) returns boolean
language sql stable
set search_path = chat, pg_temp
as $$
  select coalesce((select (value ->> 'ingest')::boolean from chat.config where key = 'feature.money_in'), false)
$$;

-- Post what is waiting: income, then Stripe fees, refunds and voids. One failure (a locked month, no rate) skips that row only.
-- Returns what was posted and what is still waiting. Posts nothing until the books have started and the feature is on.
create or replace function chat.money_in_post_pending(p_org uuid)
returns table (posted integer, waiting integer)
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_start date;
  v_cash uuid; v_income uuid; v_fees uuid; v_refunds uuid;
  v_posted integer := 0; v_waiting integer := 0;
  r record;
  v_entry uuid; v_dept uuid; v_rate record; v_usd bigint; v_fee_dept uuid; v_ref_dept uuid;
  v_orig_entry uuid; v_orig_line record; v_day date;
begin
  if not chat.money_in_feature_on(p_org) then return query select 0, 0; return; end if;
  select books_start_date into v_start from chat.fin_setting where organization_id = p_org;
  if v_start is null then return query select 0, 0; return; end if;
  select id into v_cash    from chat.fin_account where organization_id = p_org and key = 'cash_bank';
  select id into v_income  from chat.fin_account where organization_id = p_org and key = 'subscriptions';
  select id into v_fees    from chat.fin_account where organization_id = p_org and key = 'stripe_fees';
  select id into v_refunds from chat.fin_account where organization_id = p_org and key = 'refunds';
  select department_id into v_fee_dept from chat.fin_account where id = v_fees;

  -- Income
  for r in
    select m.* from chat.money_in_v m
     where m.organization_id = p_org and m.voided_at is null and m.method in ('card', 'bank_transfer')
       and m.paid_on >= v_start and m.department is not null
       and not exists (select 1 from chat.money_in_posting x where x.kind = 'income' and x.ref_id = m.id and x.superseded_at is null)
     order by m.paid_on, m.created_at, m.id
  loop
    begin
      select * into v_rate from chat.fin_rate_on(p_org, r.currency, r.paid_on);
      if v_rate.units_per_usd is null then raise exception 'no rate'; end if;
      select id into v_dept from chat.fin_department where organization_id = p_org and key = r.department;
      v_usd := round(r.amount_minor::numeric / v_rate.units_per_usd);
      if v_usd <= 0 then raise exception 'too small'; end if;
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref)
        values (p_org, r.paid_on, format('Payment received (%s) %s', r.method, left(r.id::text, 8)), 'payment', r.id::text)
        returning id into v_entry;
      insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                       rate_units_per_usd, rate_date, rate_source, amount_usd_minor)
        values (p_org, v_entry, 1, v_cash, v_dept, 'debit', r.currency, r.amount_minor, v_rate.units_per_usd, v_rate.rate_date, v_rate.source, v_usd),
               (p_org, v_entry, 2, v_income, v_dept, 'credit', r.currency, r.amount_minor, v_rate.units_per_usd, v_rate.rate_date, v_rate.source, v_usd);
      insert into chat.money_in_posting (organization_id, kind, ref_id, entry_id) values (p_org, 'income', r.id, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  -- The Stripe fee of a posted income: money out to the Stripe fees line.
  for r in
    select m.*, i.entry_id as income_entry from chat.money_in_v m
      join chat.money_in_posting i on i.kind = 'income' and i.ref_id = m.id and i.superseded_at is null
     where m.organization_id = p_org and m.fee_minor is not null and m.fee_minor > 0 and m.fee_currency is not null
       and not exists (select 1 from chat.money_in_posting x where x.kind = 'fee' and x.ref_id = m.id and x.superseded_at is null)
  loop
    begin
      select * into v_rate from chat.fin_rate_on(p_org, r.fee_currency, r.paid_on);
      if v_rate.units_per_usd is null then raise exception 'no rate'; end if;
      v_usd := round(r.fee_minor::numeric / v_rate.units_per_usd);
      if v_usd <= 0 then raise exception 'too small'; end if;
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref)
        values (p_org, r.paid_on, format('Stripe fee %s', left(r.id::text, 8)), 'payment_fee', r.id::text)
        returning id into v_entry;
      insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                       rate_units_per_usd, rate_date, rate_source, amount_usd_minor)
        values (p_org, v_entry, 1, v_cash, v_fee_dept, 'credit', r.fee_currency, r.fee_minor, v_rate.units_per_usd, v_rate.rate_date, v_rate.source, v_usd),
               (p_org, v_entry, 2, v_fees, v_fee_dept, 'debit', r.fee_currency, r.fee_minor, v_rate.units_per_usd, v_rate.rate_date, v_rate.source, v_usd);
      insert into chat.money_in_posting (organization_id, kind, ref_id, entry_id) values (p_org, 'fee', r.id, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  -- Refunds of a posted income: the money given back, on the Refunds line, under the payment's department, at the payment's rate.
  for r in
    select rf.id as refund_id, rf.amount_minor, rf.created_at, m.id as pid, m.currency, m.department, i.entry_id as income_entry
      from (select 'payment'::text as src, f.id, f.payment_id as source_id, f.amount_minor, f.created_at from chat.payment_refund f
            union all
            select 'stripe', f.id, f.stripe_charge_id, f.amount_minor, f.created_at from chat.stripe_charge_refund f) rf
      join chat.money_in_v m on m.id = rf.source_id and m.source = rf.src
      join chat.money_in_posting i on i.kind = 'income' and i.ref_id = m.id and i.superseded_at is null
     where m.organization_id = p_org
       and not exists (select 1 from chat.money_in_posting x where x.kind = 'refund' and x.ref_id = rf.id and x.superseded_at is null)
     order by rf.created_at, rf.id
  loop
    begin
      select l.rate_units_per_usd, l.rate_date, l.rate_source into v_orig_line
        from chat.fin_entry_line l where l.entry_id = r.income_entry and l.line_no = 1;
      v_usd := round(r.amount_minor::numeric / v_orig_line.rate_units_per_usd);
      if v_usd <= 0 then raise exception 'too small'; end if;
      select id into v_ref_dept from chat.fin_department where organization_id = p_org and key = r.department;
      v_day := greatest((r.created_at at time zone 'UTC')::date, v_start);
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref)
        values (p_org, v_day, format('Refund %s', left(r.pid::text, 8)), 'payment_refund', r.refund_id::text)
        returning id into v_entry;
      insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                       rate_units_per_usd, rate_date, rate_source, amount_usd_minor)
        values (p_org, v_entry, 1, v_cash, v_ref_dept, 'credit', r.currency, r.amount_minor, v_orig_line.rate_units_per_usd, v_orig_line.rate_date, v_orig_line.rate_source, v_usd),
               (p_org, v_entry, 2, v_refunds, v_ref_dept, 'debit', r.currency, r.amount_minor, v_orig_line.rate_units_per_usd, v_orig_line.rate_date, v_orig_line.rate_source, v_usd);
      insert into chat.money_in_posting (organization_id, kind, ref_id, entry_id) values (p_org, 'refund', r.refund_id, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  -- A voided payment that was posted: a reversing entry of the income, dated today or the books start.
  for r in
    select m.id as pid, i.entry_id as income_entry from chat.money_in_v m
      join chat.money_in_posting i on i.kind = 'income' and i.ref_id = m.id and i.superseded_at is null
     where m.organization_id = p_org and m.voided_at is not null
       and not exists (select 1 from chat.money_in_posting x where x.kind = 'void' and x.ref_id = m.id and x.superseded_at is null)
  loop
    begin
      v_entry := chat.money_in_reverse(p_org, r.income_entry, 'Voided payment');
      insert into chat.money_in_posting (organization_id, kind, ref_id, entry_id) values (p_org, 'void', r.pid, v_entry);
      v_posted := v_posted + 1;
    exception when others then
      v_waiting := v_waiting + 1;
    end;
  end loop;

  return query select v_posted, v_waiting;
end
$$;

-- A reversing entry of an entry, dated today (or the books start date): every line the other way, never an edit.
create or replace function chat.money_in_reverse(p_org uuid, p_entry uuid, p_why text)
returns uuid
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  v_start date;
  v_day date;
  v_new uuid;
  v_desc text;
  l record;
begin
  select books_start_date into v_start from chat.fin_setting where organization_id = p_org;
  v_day := greatest(current_date, v_start);
  select description into v_desc from chat.fin_entry where id = p_entry and organization_id = p_org;
  if not found then raise exception 'no such entry'; end if;
  insert into chat.fin_entry (organization_id, entry_date, description, source_kind, source_ref, reverses_entry_id)
    values (p_org, v_day, left(format('Reversal: %s (%s)', v_desc, p_why), 200), 'payment_reversal', p_entry::text, p_entry)
    returning id into v_new;
  for l in select * from chat.fin_entry_line where entry_id = p_entry order by line_no loop
    insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                     rate_units_per_usd, rate_date, rate_source, amount_usd_minor, subject_staff_id, memo)
      values (p_org, v_new, l.line_no, l.account_id, l.department_id, case l.side when 'debit' then 'credit' else 'debit' end,
              l.currency, l.amount_minor, l.rate_units_per_usd, l.rate_date, l.rate_source, l.amount_usd_minor, l.subject_staff_id, l.memo);
  end loop;
  return v_new;
end
$$;

-- Change a tag. If the payment was already posted, its income (and refunds) are reversed and posted again under the new department
-- by the next money_in_post_pending; a locked month makes this fail and nothing changes.
create or replace function chat.money_in_retag(p_org uuid, p_source text, p_id uuid, p_department text, p_staff uuid, p_reason text)
returns void
language plpgsql
set search_path = chat, pg_temp
as $$
declare
  p record;
  v_old text;
begin
  if p_department not in ('sales', 'operations') then raise exception 'the tag is sales or operations'; end if;
  if p_source = 'payment' then
    select department into v_old from chat.payment where id = p_id and organization_id = p_org for update;
    if not found then raise exception 'no such payment'; end if;
    update chat.payment set department = p_department, tag_reason = p_reason, tag_changed_by = p_staff, tag_changed_at = now() where id = p_id;
  elsif p_source = 'stripe' then
    select department into v_old from chat.stripe_charge where id = p_id and organization_id = p_org and status = 'matched' for update;
    if not found then raise exception 'no such charge'; end if;
    update chat.stripe_charge set department = p_department, tag_reason = p_reason, tag_changed_by = p_staff, tag_changed_at = now() where id = p_id;
  else
    raise exception 'unknown source';
  end if;
  if v_old is distinct from p_department then
    for p in
      select x.id, x.entry_id from chat.money_in_posting x
       where x.superseded_at is null and x.organization_id = p_org
         and ((x.kind = 'income' and x.ref_id = p_id)
           or (x.kind = 'refund' and x.ref_id in (select id from chat.payment_refund where payment_id = p_id
                                                  union all select id from chat.stripe_charge_refund where stripe_charge_id = p_id)))
    loop
      perform chat.money_in_reverse(p_org, p.entry_id, 'tag changed');
      update chat.money_in_posting set superseded_at = now() where id = p.id;
    end loop;
  end if;
end
$$;

-- Every money-in view, retag and posting belongs to the application role only through these functions and the view.

-- PD-73: money_in_posting.ref_id names a payment, a Stripe charge or a refund (three tables), so it has no single
-- foreign key. A purge never follows it: the ledger entry it points to is append-only and stays.
create or replace function chat._purge_polymorphic_ignored()
returns table (child text, col text)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select * from (values
    ('appreciation_certificate', 'request_key'), ('audit_log', 'actor_id'), ('audit_log', 'entity_id'),
    ('audit_log', 'impersonation_id'), ('call', 'initiator_id'), ('config', 'updated_by'),
    ('content_report', 'subject_id'), ('conversation_seat', 'source_id'), ('event_log', 'actor_id'),
    ('family_instalment', 'plan_id'),
    ('learner_access', 'overdue_instalment_id'), ('learner_access_event', 'overdue_instalment_id'),
    ('learner_reward_event', 'client_event_id'), ('learner_subscription', 'payment_id'),
    ('learner_subscription', 'plan_ref'), ('learner_subscription', 'request_id'),
    ('legal_document_version', 'created_by'), ('lesson', 'created_by'), ('lesson', 'outcome_by'),
    ('lesson_report', 'entered_by'), ('lesson_report_revision', 'by_id'), ('lesson_ruling', 'opened_by'),
    ('material_open', 'opened_by'), ('memorization_mark', 'by_id'), ('message', 'deleted_by'),
    ('message_approval', 'requested_by'), ('message_mention', 'mentioned_by'),
    ('message_mention', 'resolved_by'), ('message_pin', 'pinned_by'), ('message_revision', 'edited_by'),
    ('notification_item', 'owner_id'), ('package_event', 'subscription_id'),
    ('principal_revocation', 'account_id'), ('principal_revocation', 'principal_id'),
    ('principal_revocation', 'requested_by'), ('push_attempt', 'call_id'), ('quick_reply', 'created_by'),
    ('quick_reply', 'updated_by'), ('report_correction_request', 'resolved_by'),
    ('schedule_change_request', 'requested_by'), ('scheduled_call', 'cancelled_by'),
    ('scheduled_call', 'created_by'), ('story_audience', 'ref_id'), ('supervision_case', 'subject_id'),
    ('supervisor_cover_line', 'message_id'), ('teacher_leave_request', 'ended_by'),
    ('apology_request', 'requested_by'), ('whiteboard_access_log', 'viewer_id'),
    ('whiteboard_asset', 'claim_token'), ('work_task', 'closed_by'), ('work_task', 'source_id'),
    ('work_task_event', 'actor_id'), ('work_task_event', 'from_assignee'), ('work_task_event', 'to_assignee'),
    ('work_task_package_episode', 'subscription_id'),
    ('money_in_posting', 'ref_id')
  ) v (child, col)
$$;
