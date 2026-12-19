-- PD-84: payroll phase 7 (Sales commission, Operations renewal and cross-sale bonuses), computed from paid subscriptions.
--   * chat.payroll_cross_sell: the one marker the data cannot give (a child has ONE course row, no history): Operations marks a paid
--     subscription as a cross-sale of another course.
--   * chat.payroll_award: written when a slip is approved: which subscription paid which kind to which slip. unique (subscription, kind)
--     = a subscription pays at most once; un-approving deletes the slip and so releases its awards (cascade).
--   * The four rates are owner-set in chat.config 'payroll.rates' (keys sales_commission_usd_minor, renewal_3m_usd_minor,
--     renewal_6m_usd_minor, cross_sell_usd_minor); absent = not set, and the line shows 0 with the flag. Nothing is seeded.
-- Server-only tables (as PD-82). Forward-only. Rollback: db/rollback/20261222100000_chat_payroll_phase7.down.sql.

create table if not exists chat.payroll_cross_sell (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  subscription_id uuid primary key references chat.learner_subscription (id),
  marked_by       uuid not null references chat.staff (id),
  marked_at       timestamptz not null default now()
);

create table if not exists chat.payroll_award (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  subscription_id uuid not null references chat.learner_subscription (id),
  kind            text not null check (kind in ('sales_commission', 'renewal_3m', 'renewal_6m', 'cross_sell')),
  slip_id         uuid not null references chat.payroll_slip (id) on delete cascade,
  staff_id        uuid not null references chat.staff (id),
  amount_minor    bigint not null check (amount_minor > 0),
  primary key (subscription_id, kind)
);
create index if not exists payroll_award_slip on chat.payroll_award (slip_id);

alter table chat.payroll_cross_sell enable row level security;
alter table chat.payroll_award enable row level security;
revoke all on chat.payroll_cross_sell, chat.payroll_award from public, anon, authenticated, chat_app;
