-- =============================================================================
-- Stickers (PD-90): a server library in ordered sections, stickers people create or save, favourites, most used.
-- =============================================================================
-- Additive only. A sticker sent into a chat is a normal `image` message with one WebP attachment (in that chat's own
-- namespace) and chat.message.sticker_id set, so an older app shows it as a picture and nothing else changes for it.
--
-- chat.sticker holds BOTH kinds:
--   library : owned by nobody, in a section, ordered; imported by the library script (updates by library_key).
--   user    : a person's own (created in a chat, or saved from one), owned by owner_id. `root_id` is the sticker this one
--             was first made from, so a moderation delete of one sent copy can stop every saved copy of the lineage.
-- Bytes: library `stickers/library/<uuid>`, user `stickers/user/<owner>/<uuid>`; served only by the access-checked media
-- route. Access is the API's owner connection only: RLS on, no policy (like chat.message_star).
-- Forward-only. Rollback: db/rollback/20261227100000_chat_stickers.down.sql.

create table if not exists chat.sticker_section (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique,
  name_ar    text not null,
  sort_order integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists chat.sticker (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('library', 'user')),
  library_key    text unique,
  section_id     uuid references chat.sticker_section (id),
  sort_order     integer not null default 0,
  text           text,
  version        text check (version in ('boy', 'girl', 'both')),
  audience       text,
  style          text,
  owner_id       uuid,
  root_id        uuid references chat.sticker (id) on delete set null,
  object_key     text not null unique,
  thumb_object_key text,
  mime_type      text not null default 'image/webp',
  byte_size      integer not null check (byte_size > 0),
  width          integer,
  height         integer,
  active         boolean not null default true,
  removed_at     timestamptz,
  revoked_at     timestamptz,
  created_at     timestamptz not null default clock_timestamp(),
  updated_at     timestamptz not null default clock_timestamp(),
  constraint sticker_kind_shape check (
    (kind = 'library' and library_key is not null and owner_id is null)
    or (kind = 'user' and owner_id is not null and library_key is null)
  )
);
create index if not exists sticker_section_order_idx on chat.sticker (section_id, sort_order) where kind = 'library';
create index if not exists sticker_owner_idx on chat.sticker (owner_id, created_at desc) where kind = 'user';
create index if not exists sticker_root_idx on chat.sticker (root_id) where root_id is not null;

-- A ready shape for words-only stickers (comes with the artwork, imported with the library): an empty picture and the
-- rectangle (fractions of the picture, 0..1) the words are written in, with the text colour.
create table if not exists chat.sticker_shape (
  id         uuid primary key default gen_random_uuid(),
  shape_key  text not null unique,
  name_ar    text,
  object_key text not null unique,
  text_x     numeric not null check (text_x >= 0 and text_x <= 1),
  text_y     numeric not null check (text_y >= 0 and text_y <= 1),
  text_w     numeric not null check (text_w > 0 and text_w <= 1),
  text_h     numeric not null check (text_h > 0 and text_h <= 1),
  text_color text not null default '#000000' check (text_color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists chat.sticker_favourite (
  actor_id   uuid not null,
  sticker_id uuid not null references chat.sticker (id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, sticker_id)
);
create index if not exists sticker_favourite_actor_idx on chat.sticker_favourite (actor_id, created_at desc);

create table if not exists chat.sticker_usage (
  actor_id     uuid not null,
  sticker_id   uuid not null references chat.sticker (id) on delete cascade,
  use_count    integer not null default 0,
  last_used_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, sticker_id)
);
create index if not exists sticker_usage_actor_idx on chat.sticker_usage (actor_id, use_count desc, last_used_at desc);

alter table chat.message add column if not exists sticker_id uuid references chat.sticker (id) on delete set null;

alter table chat.sticker_shape    enable row level security;
alter table chat.sticker_section  enable row level security;
alter table chat.sticker          enable row level security;
alter table chat.sticker_favourite enable row level security;
alter table chat.sticker_usage    enable row level security;
grant select, insert, update, delete on chat.sticker_section, chat.sticker_shape, chat.sticker, chat.sticker_favourite, chat.sticker_usage to service_role;

-- PD-73: an erased account takes its own stickers, favourites and usage with it (the full list, as the contact shield migration left it).
create or replace function chat._purge_polymorphic_personal()
returns table (child regclass, col name)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select ('chat.' || t)::regclass, c::name from (values
    ('actor_time_zone', 'actor_id'), ('call_participant', 'actor_id'), ('call_ring_report', 'actor_id'),
    ('conversation_member', 'actor_id'), ('conversation_participant_state', 'actor_id'),
    ('device_token', 'actor_id'), ('message_hidden_for', 'actor_id'), ('message_reaction', 'actor_id'),
    ('message_receipt', 'actor_id'), ('message_star', 'actor_id'), ('notification', 'recipient_id'),
    ('notification_item', 'recipient_id'), ('notification_preference', 'actor_id'),
    ('notification_settings', 'actor_id'), ('quiet_hours', 'actor_id'), ('story_cta_click', 'actor_id'),
    ('story_recipient', 'actor_id'), ('story_view', 'actor_id'), ('actor_block', 'blocked_id'),
    ('actor_block', 'blocker_id'), ('content_report', 'reporter_id'), ('message', 'author_id'),
    ('message_mention', 'target_actor_id'),
    ('scheduled_message', 'author_id'),
    ('shield_hold', 'sender_id'), ('shield_detection', 'sender_id'),
    ('sticker', 'owner_id'), ('sticker_favourite', 'actor_id'), ('sticker_usage', 'actor_id')
  ) v (t, c)
$$;

-- The feature is behind chat.config 'feature.stickers' = {"actors": [ids]} (any kind of person): seeded with the super admin
-- named "Jawwid Management" alone, so the owner tries it first.
insert into chat.config (key, value, scope, description)
select 'feature.stickers',
       jsonb_build_object('actors', coalesce((select jsonb_agg(s.id::text) from chat.staff s where s.role = 'super_admin' and s.name = 'Jawwid Management'), '[]'::jsonb)),
       'global',
       'PD-90 stickers. actors: the ids (staff, teacher or contact) who may open the sticker picker, send and create stickers. Everyone still sees stickers others send.'
on conflict (key) do nothing;
