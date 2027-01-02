-- PD-38 (2027-01-02) -- Saved schedule filters ("saved views") kept on the SERVER, per person, so the Admin Web and the
-- management app show the same list. Until now they lived in each browser's localStorage. Additive only.
--
--   * A view is a name, the view kind (day / week / month) and the filters. Never a date: a saved view opens on today.
--   * One person's views are that person's alone. The API checks the owner on every read and write (this table is reached
--     only through the API's owner connection); RLS is on with no policy and no grant to any request role, as chat.hiring_*.
--   * client_key makes the move-up of a browser's old views idempotent: the same browser view sent twice is one row
--     (unique per person). It is null for a view made on the server.
--   * At most 50 views per person, enforced here (one trigger function for this table) and again, with a clear answer, by the API.
--
-- Forward only. Rollback: db/rollback/20270102110000_chat_schedule_saved_views.down.sql (never applied to production by an agent).

create table chat.schedule_saved_view (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references chat.staff (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 40),
  view        text not null check (view in ('day', 'week', 'month')),
  lists       jsonb not null default '{}'::jsonb check (jsonb_typeof(lists) = 'object' and length(lists::text) <= 20000),
  scalars     jsonb not null default '{}'::jsonb check (jsonb_typeof(scalars) = 'object' and length(scalars::text) <= 2000),
  client_key  text check (client_key is null or length(client_key) between 1 and 64),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table chat.schedule_saved_view is
  'PD-38: a person''s saved schedule filter. Owner-only, checked by the API where it is read; never shared, never a grant.';

create unique index schedule_saved_view_client_key_uq on chat.schedule_saved_view (staff_id, client_key) where client_key is not null;
create index schedule_saved_view_owner_idx on chat.schedule_saved_view (staff_id, created_at, id);

create or replace function chat.guard_schedule_saved_view()
returns trigger
language plpgsql
set search_path = chat, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    -- Serialise one person's inserts so the cap cannot be beaten by two requests at once.
    perform pg_advisory_xact_lock(hashtextextended('schedule_saved_view:' || new.staff_id::text, 0));
    if (select count(*) from chat.schedule_saved_view v where v.staff_id = new.staff_id) >= 50 then
      raise exception 'at most 50 saved views per person' using errcode = 'check_violation';
    end if;
    -- clock_timestamp, not now(): views moved up in one request keep the order they had.
    new.created_at := clock_timestamp();
    new.updated_at := new.created_at;
    return new;
  end if;
  -- UPDATE: whose it is never moves.
  if (new.id, new.staff_id, new.client_key, new.created_at) is distinct from (old.id, old.staff_id, old.client_key, old.created_at) then
    raise exception 'a saved view''s owner never changes' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger schedule_saved_view_is_coherent
  before insert or update on chat.schedule_saved_view
  for each row execute function chat.guard_schedule_saved_view();

alter table chat.schedule_saved_view enable row level security;
revoke all on chat.schedule_saved_view from public, anon, authenticated, chat_app;
