-- PD-72 Notifications center phase 2: saved audience segments and message templates for announcements.
--   * chat.announcement_segment: a NAME and the audience FILTER ({ who, planMonths, children, countries, payType? }).
--     Never a recipient list and never a count: a saved segment is re-estimated and re-resolved at use time.
--   * chat.announcement_template: a NAME and the message ({ title: {ar,en}, body: {ar,en} }) and an optional typed link kind.
--     Never a recipient.
-- Visibility: scope 'org' is created by the super admin and shared with the super admins of the organization;
-- scope 'own' is created by a supervisor and is private to her (created_by). Enforced by the API (the connection role
-- is not the request actor) and mirrored in the policies below for the `authenticated` role.
-- Names are unique per owner (own) or per organization (org), case-insensitive.
-- The pay type used by the teachers filter is NOT stored here beyond the filter's own `payType` word; no pay figure
-- is read or stored by this migration.
-- Row-level security: restrictive organization isolation plus narrow permissive policies. NOT `for all to chat_app using (true)`.
-- Forward-only. Rollback: db/rollback/20261214130000_chat_announcement_segment_template.down.sql.
do $pre$
begin
  if to_regclass('chat.announcement_campaign') is null then
    raise exception 'announcement segment/template precondition failed: chat.announcement_campaign missing';
  end if;
  if to_regprocedure('chat.current_organization_id()') is null
     or to_regprocedure('chat.current_staff_role()') is null
     or to_regprocedure('chat.current_staff_id()') is null then
    raise exception 'announcement segment/template precondition failed: session helper functions missing';
  end if;
end
$pre$;

create table if not exists chat.announcement_segment (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  created_by      uuid not null references chat.staff (id),
  scope           text not null check (scope in ('org', 'own')),
  name            text not null check (length(btrim(name)) between 1 and 60),
  -- The audience filter as validated by the API. A filter only: no recipients, no counts.
  audience        jsonb not null check (jsonb_typeof(audience) = 'object'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table chat.announcement_segment is
  'PD-72 phase 2: a saved audience filter. Re-estimated and re-clamped to the caller''s scope at every use; never a recipient list.';

create unique index if not exists announcement_segment_name_org_uq
  on chat.announcement_segment (organization_id, lower(btrim(name))) where scope = 'org';
create unique index if not exists announcement_segment_name_own_uq
  on chat.announcement_segment (organization_id, created_by, lower(btrim(name))) where scope = 'own';
create index if not exists announcement_segment_org_idx on chat.announcement_segment (organization_id, scope, created_by);

create table if not exists chat.announcement_template (
  organization_id uuid not null default chat.default_organization_id() references chat.organization (id),
  id              uuid primary key default gen_random_uuid(),
  created_by      uuid not null references chat.staff (id),
  scope           text not null check (scope in ('org', 'own')),
  name            text not null check (length(btrim(name)) between 1 and 60),
  -- { title: { ar, en }, body: { ar, en } } as validated by the API (one language or both).
  message         jsonb not null check (jsonb_typeof(message) = 'object'),
  link_kind       text not null default 'none'
                    check (link_kind in ('none', 'open_payments', 'view_lesson', 'open_stories', 'open_calls')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table chat.announcement_template is
  'PD-72 phase 2: a saved announcement text (announcement category only). Never a recipient.';

create unique index if not exists announcement_template_name_org_uq
  on chat.announcement_template (organization_id, lower(btrim(name))) where scope = 'org';
create unique index if not exists announcement_template_name_own_uq
  on chat.announcement_template (organization_id, created_by, lower(btrim(name))) where scope = 'own';
create index if not exists announcement_template_org_idx on chat.announcement_template (organization_id, scope, created_by);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table chat.announcement_segment enable row level security;
alter table chat.announcement_template enable row level security;

drop policy if exists announcement_segment_organization_isolation on chat.announcement_segment;
create policy announcement_segment_organization_isolation on chat.announcement_segment
  as restrictive for all
  using (organization_id = chat.current_organization_id())
  with check (organization_id = chat.current_organization_id());

drop policy if exists announcement_template_organization_isolation on chat.announcement_template;
create policy announcement_template_organization_isolation on chat.announcement_template
  as restrictive for all
  using (organization_id = chat.current_organization_id())
  with check (organization_id = chat.current_organization_id());

-- Own rows (a supervisor's, or the super admin's own) and the org-shared rows of the super admin.
drop policy if exists announcement_segment_visible on chat.announcement_segment;
create policy announcement_segment_visible on chat.announcement_segment
  for all to authenticated
  using (
    (scope = 'own' and created_by = chat.current_staff_id())
    or (scope = 'org' and coalesce(chat.current_staff_role() = 'super_admin', false))
  )
  with check (
    (scope = 'own' and created_by = chat.current_staff_id())
    or (scope = 'org' and coalesce(chat.current_staff_role() = 'super_admin', false))
  );

drop policy if exists announcement_template_visible on chat.announcement_template;
create policy announcement_template_visible on chat.announcement_template
  for all to authenticated
  using (
    (scope = 'own' and created_by = chat.current_staff_id())
    or (scope = 'org' and coalesce(chat.current_staff_role() = 'super_admin', false))
  )
  with check (
    (scope = 'own' and created_by = chat.current_staff_id())
    or (scope = 'org' and coalesce(chat.current_staff_role() = 'super_admin', false))
  );

grant select, insert, update, delete on chat.announcement_segment, chat.announcement_template to authenticated, chat_app, service_role;

do $assert$
begin
  if to_regclass('chat.announcement_segment') is null or to_regclass('chat.announcement_template') is null then
    raise exception 'announcement segment/template tables were not created';
  end if;
end
$assert$;
