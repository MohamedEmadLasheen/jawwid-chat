-- The official academy account (owner, 2026-12-09): a call from it shows the academy's identity and a verified check on the
-- parent's phone. The check is a fact the SERVER holds, never a view default. It is set by a super-admin/operator in SQL
-- (there is deliberately no API that writes it), at most one account per organization, and only a staff row can carry it.
-- Forward-only. Rollback: db/rollback/20261209140000_chat_official_academy_account.down.sql.
alter table chat.staff add column if not exists is_official_academy boolean not null default false;
create unique index if not exists staff_one_official_academy_per_org on chat.staff (organization_id) where is_official_academy;
