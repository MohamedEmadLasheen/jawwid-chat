-- PD-86: payroll by department. A department manager enters the month for their own people, then SUBMITS the department to the owner;
-- the owner approves it. One row per (department, month): "submitted" locks the manager's inputs until the manager withdraws it or the
-- owner approves ("approved"). The slips themselves (draft -> approved -> paid) are unchanged; this table is only the hand-over between
-- the manager and the owner. Forward-only; rollback: db/rollback/20261223120000_chat_payroll_submission.down.sql.
-- Server-only table (as PD-82): row-level security on, nothing granted to the request roles. Nothing here touches existing rows, so it
-- applies to existing accounts as they are: every department starts the month "not submitted".

create table if not exists chat.payroll_submission (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  department_id   uuid not null references chat.department (id) on delete cascade,
  month           date not null check (extract(day from month) = 1),
  status          text not null default 'submitted' check (status in ('submitted', 'approved')),
  submitted_by    uuid not null references chat.staff (id),
  submitted_at    timestamptz not null default now(),
  approved_by     uuid references chat.staff (id),
  approved_at     timestamptz,
  constraint payroll_submission_one_per_month unique (department_id, month),
  constraint payroll_submission_approval_shape check ((status = 'approved') = (approved_by is not null and approved_at is not null))
);
create index if not exists payroll_submission_month on chat.payroll_submission (organization_id, month);

alter table chat.payroll_submission enable row level security;
revoke all on chat.payroll_submission from public, anon, authenticated, chat_app;
comment on table chat.payroll_submission is 'PD-86: a department''s payroll of a month handed to the owner (submitted) and approved by the owner. Server-only.';
