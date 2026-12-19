-- PD-85: finance fixes (admin web). Two additions, both forward-only. Rollback: db/rollback/20261222300000_chat_finance_fixes.down.sql.
--   * chat.teacher_file.subject: the one subject a teacher teaches (quran, arabic, math, english, science, other). Employment, not
--     finance. Empty stays empty (shown as "other / unset"): nothing is guessed or backfilled.
--   * chat.payroll_slip_send: a payslip was SENT ("إرسال") to its person. One row per approved slip, written when the send succeeds;
--     it hangs on the slip, so un-approving (the slip row goes) clears it and a re-approved slip starts unsent; a new month has new
--     slips and so starts everyone unsent. Server-only table (as PD-82): row-level security on, nothing granted to the request roles.

alter table chat.teacher_file
  add column if not exists subject text
    constraint teacher_file_subject_shape check (subject in ('quran', 'arabic', 'math', 'english', 'science', 'other'));

create table if not exists chat.payroll_slip_send (
  slip_id         uuid primary key references chat.payroll_slip (id) on delete cascade,
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  payee_id        uuid not null references chat.payroll_payee (id),
  month           date not null,
  sent_by         uuid not null references chat.staff (id),
  sent_at         timestamptz not null default now(),
  message_id      uuid references chat.message (id) on delete set null
);
create index if not exists payroll_slip_send_month on chat.payroll_slip_send (organization_id, month);

alter table chat.payroll_slip_send enable row level security;
revoke all on chat.payroll_slip_send from public, anon, authenticated, chat_app;
comment on table chat.payroll_slip_send is 'PD-85: a payslip was sent to its person (one row per slip, cleared with the slip). Server-only.';
