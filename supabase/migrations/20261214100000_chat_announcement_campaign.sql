-- PD-72 Notifications center phase 1: a staff-authored announcement, sent to an audience.
--   * chat.announcement_campaign: one row per send (who, the filter snapshot, the text, the counts that are stored).
--     Delivery counts (push sent / failed, read) are NOT stored: they are derived from chat.notification_item
--     (refs ->> 'campaignId') and chat.notification (item_id) so they cannot drift from what actually happened.
--   * Templates: in-app inbox.announcement_custom and push announcement_custom, ar + en, taking {title} and {body}.
--     The API fills them per recipient locale from the campaign's two-language message.
-- Row-level security: restrictive organization isolation plus a super-admin-only permissive policy to `authenticated`.
-- NOT `for all to chat_app using (true)`.
-- Forward-only. Rollback: db/rollback/20261214100000_chat_announcement_campaign.down.sql (run it only after the API of this change is rolled back).
do $pre$
begin
  if to_regclass('chat.notification_template') is null or to_regclass('chat.notification_item') is null then
    raise exception 'announcement campaign precondition failed: notification tables missing';
  end if;
  if to_regprocedure('chat.current_organization_id()') is null or to_regprocedure('chat.current_staff_role()') is null then
    raise exception 'announcement campaign precondition failed: session helper functions missing';
  end if;
end
$pre$;

create table if not exists chat.announcement_campaign (
  organization_id  uuid not null default chat.default_organization_id()
                     references chat.organization (id),
  id               uuid primary key default gen_random_uuid(),
  created_by       uuid not null references chat.staff (id),
  -- The Stories segment filter as validated: { who, planMonths, children, countries }.
  audience         jsonb not null,
  -- { title: { ar, en }, body: { ar, en }, link?: { kind } }.
  message          jsonb not null,
  -- A typed screen kind the client maps to a screen. Never a URL.
  link_kind        text not null default 'none'
                     check (link_kind in ('none', 'open_payments', 'view_lesson', 'open_stories', 'open_calls')),
  -- The client's retry key: the same key in the same organization is the same campaign.
  idempotency_key  text not null check (length(idempotency_key) between 8 and 128),
  status           text not null default 'sending' check (status in ('sending', 'sent')),
  -- Snapshot at send time.
  targeted         integer not null default 0 check (targeted >= 0),
  families         integer not null default 0 check (families >= 0),
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  constraint announcement_campaign_key_per_org unique (organization_id, idempotency_key)
);

comment on table chat.announcement_campaign is
  'PD-72: one staff announcement. Delivery counts are derived from chat.notification_item (refs->>campaignId) and chat.notification (item_id), never stored.';

create index if not exists announcement_campaign_org_created_idx
  on chat.announcement_campaign (organization_id, created_at desc, id desc);

-- The items of a campaign, for the derived counts.
create index if not exists notification_item_campaign_idx
  on chat.notification_item ((refs ->> 'campaignId'))
  where (refs ->> 'campaignId') is not null;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table chat.announcement_campaign enable row level security;

drop policy if exists announcement_campaign_organization_isolation on chat.announcement_campaign;
create policy announcement_campaign_organization_isolation on chat.announcement_campaign
  as restrictive for all
  using (organization_id = chat.current_organization_id())
  with check (organization_id = chat.current_organization_id());

drop policy if exists announcement_campaign_read_by_super_admin on chat.announcement_campaign;
create policy announcement_campaign_read_by_super_admin on chat.announcement_campaign
  for select to authenticated
  using (coalesce(chat.current_staff_role() = 'super_admin', false));

drop policy if exists announcement_campaign_written_by_super_admin on chat.announcement_campaign;
create policy announcement_campaign_written_by_super_admin on chat.announcement_campaign
  for insert to authenticated
  with check (coalesce(chat.current_staff_role() = 'super_admin', false));

drop policy if exists announcement_campaign_updated_by_super_admin on chat.announcement_campaign;
create policy announcement_campaign_updated_by_super_admin on chat.announcement_campaign
  for update to authenticated
  using (coalesce(chat.current_staff_role() = 'super_admin', false))
  with check (coalesce(chat.current_staff_role() = 'super_admin', false));

grant select, insert, update on chat.announcement_campaign to authenticated, chat_app;
grant select, insert, update, delete on chat.announcement_campaign to service_role;

-- ---------------------------------------------------------------------------
-- Templates (ar primary, en). {title} and {body} are the recipient-locale text chosen by the API.
-- ---------------------------------------------------------------------------
insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('inbox.announcement_custom', 'ar', '{title}', '{body}'),
    ('inbox.announcement_custom', 'en', '{title}', '{body}'),
    ('announcement_custom', 'ar', '{title}', '{body}'),
    ('announcement_custom', 'en', '{title}', '{body}')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

do $assert$
begin
  if to_regclass('chat.announcement_campaign') is null then
    raise exception 'chat.announcement_campaign was not created';
  end if;
  if (select count(*) from chat.notification_template where key in ('inbox.announcement_custom', 'announcement_custom')) < 4 then
    raise exception 'announcement templates were not seeded';
  end if;
end
$assert$;
