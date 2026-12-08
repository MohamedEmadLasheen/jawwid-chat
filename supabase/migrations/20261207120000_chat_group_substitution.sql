-- PD-61: a substitute supervisor writes in a group under the covered supervisor's name.
-- chat.group_substitution (per group, per date range, admin-configured) + chat.message.display_author_id (the covered
-- supervisor, stamped at send, frozen). The substitute gets the existing 'backup' basis on THAT group only.
-- Forward-only and idempotent. Rollback: db/rollback/20261207120000_chat_group_substitution.down.sql.

create table if not exists chat.group_substitution (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references chat.organization (id),
  conversation_id      uuid not null references chat.conversation (id),
  main_staff_id        uuid not null references chat.staff (id),
  substitute_staff_id  uuid not null references chat.staff (id),
  starts_at            timestamptz not null,
  ends_at              timestamptz not null,
  reason               text not null check (length(btrim(reason)) between 1 and 500),
  created_by           uuid not null references chat.staff (id),
  created_at           timestamptz not null default now(),
  ended_at             timestamptz,
  ended_by             uuid references chat.staff (id),
  constraint group_substitution_not_self check (main_staff_id <> substitute_staff_id),
  constraint group_substitution_window_ordered check (ends_at > starts_at),
  constraint group_substitution_end_complete check ((ended_at is null) = (ended_by is null))
);
comment on table chat.group_substitution is
  'PD-61: substitute_staff_id writes in conversation_id as main_staff_id between starts_at and ends_at (unless ended). The window is enforced at send time by the live-row predicate; no sweep.';
create index if not exists group_substitution_live_by_substitute
  on chat.group_substitution (substitute_staff_id, conversation_id) where ended_at is null;
create index if not exists group_substitution_by_conversation
  on chat.group_substitution (conversation_id, starts_at);

create or replace function chat.guard_group_substitution() returns trigger
language plpgsql as $$
declare
  c record; m record; s record;
begin
  select id, type, organization_id into c from chat.conversation where id = new.conversation_id;
  if c.id is null or c.type not in ('student_group', 'family_group') then
    raise exception 'a substitution is for a student or family group' using errcode = 'check_violation';
  end if;
  select id, role, organization_id, is_active and left_at is null as live into m from chat.staff where id = new.main_staff_id;
  select id, role, organization_id, is_active and left_at is null as live into s from chat.staff where id = new.substitute_staff_id;
  if m.id is null or s.id is null or not m.live or not s.live then
    raise exception 'both people must be active staff' using errcode = 'check_violation';
  end if;
  if c.organization_id <> new.organization_id or m.organization_id <> new.organization_id or s.organization_id <> new.organization_id then
    raise exception 'a substitution stays inside one organization' using errcode = 'check_violation';
  end if;
  if s.role not in ('admin', 'coverage') then
    raise exception 'the substitute must be a supervisor-side staff member' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and chat.staff_conversation_access(new.main_staff_id, new.conversation_id, now()) not in ('responsible', 'member') then
    raise exception 'the covered person must be the one who runs this group' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
drop trigger if exists group_substitution_guard on chat.group_substitution;
create trigger group_substitution_guard before insert or update on chat.group_substitution
  for each row execute function chat.guard_group_substitution();

alter table chat.group_substitution enable row level security;
revoke all on chat.group_substitution from public, anon, authenticated, chat_app;
revoke all on function chat.guard_group_substitution() from public;

-- The covered supervisor of this group for this substitute right now, or null.
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  -- Only a supervisor-side substitute is ever masked: management (a manager, the super admin) speaks as itself even
  -- if it was a substitute when the row was made and was promoted since.
  select gs.main_staff_id from chat.group_substitution gs
    join chat.staff s on s.id = gs.substitute_staff_id and s.is_active and s.left_at is null
                     and s.role in ('admin', 'coverage')
   where gs.substitute_staff_id = p_substitute and gs.conversation_id = p_conversation
     and gs.ended_at is null and gs.starts_at <= p_at and p_at < gs.ends_at
   order by gs.starts_at desc limit 1
$$;
revoke all on function chat.active_substitution(uuid, uuid, timestamptz) from public;

-- The message: author_id stays the REAL sender; display_author_id is who the parents see.
alter table chat.message add column if not exists display_author_id uuid references chat.staff (id);
alter table chat.message drop constraint if exists message_display_author_is_staff;
alter table chat.message add constraint message_display_author_is_staff
  check (display_author_id is null or (author_type = 'staff' and display_author_id <> author_id));

create or replace function chat.forbid_message_rewrite()
returns trigger
language plpgsql
as $$
begin
  if new.body is distinct from old.body
     and old.deleted_for_all = false and new.deleted_for_all = false then
    if not (
      new.edited_at is not null
      and new.edited_at is distinct from old.edited_at
      and old.moderation = 'published'
      and new.moderation = 'published'
      and new.body is not null
      and (old.type = 'text'
           or (old.type = 'card' and exists (
                 select 1 from chat.message_card c
                  where c.message_id = old.id and c.kind = 'lesson_report'
                    and c.lesson_id is not null and chat.report_revised_now(c.lesson_id))))
      and exists (
        select 1 from chat.message_revision r
         where r.message_id = old.id
           and r.edited_at = new.edited_at
           and r.previous_body is not distinct from old.body
      )
    ) then
      raise exception 'chat.message.body is immutable once sent'
        using errcode = 'restrict_violation';
    end if;
  end if;
  if new.author_id is distinct from old.author_id
     or new.author_type is distinct from old.author_type
     or new.conversation_id is distinct from old.conversation_id
     or new.seq is distinct from old.seq
     or new.display_author_id is distinct from old.display_author_id then
    raise exception 'chat.message identity columns are immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

-- Access: the substitute holds the existing 'backup' basis on THIS group only, while the window runs.
create or replace function chat.staff_conversation_access(
  p_staff        uuid,
  p_conversation uuid,
  p_at           timestamptz default now()
) returns text
language plpgsql
stable
as $$
declare
  v text;
begin
  v := chat.staff_conversation_standing(p_staff, p_conversation, p_at);
  if v is not null then return v; end if;

  if exists (
    select 1
      from chat.conversation_seat st
      join chat.seat_reason sr on sr.reason = st.reason and sr.grants_access
      join chat.staff s on s.id = st.staff_id
      join chat.conversation c on c.id = st.conversation_id
     where st.staff_id = p_staff and st.conversation_id = p_conversation and st.left_at is null
       and s.is_active and s.left_at is null and s.role in ('admin', 'coverage', 'manager')
       and c.organization_id = s.organization_id
       and chat.seat_eligible(st.id, p_at)
  ) then
    return 'seated';
  end if;

  -- PD-61
  if chat.active_substitution(p_staff, p_conversation, p_at) is not null
     and exists (select 1 from chat.staff s where s.id = p_staff and s.is_active and s.left_at is null
                    and s.role in ('admin', 'coverage')) then
    return 'backup';
  end if;
  return null;
end;
$$;

create or replace function chat.staff_visible_conversation_ids(p_staff uuid, p_at timestamptz default now())
returns setof uuid
language plpgsql
stable
as $$
declare
  s record;
begin
  select id, role, organization_id, (is_active and left_at is null) as live into s
    from chat.staff where id = p_staff;
  if s.id is null or not s.live then return; end if;
  if s.role = 'super_admin' then
    return query select c.id from chat.conversation c where c.organization_id = s.organization_id;
    return;
  end if;
  return query
    with principals as (select chat.staff_principals(p_staff, p_at) as id),
         learners as (
           select ls.learner_id from chat.learner_supervision ls
            where ls.supervisor_id in (select id from principals)),
         candidates as (
           select c.id from chat.conversation c
            where c.type = 'student_group' and c.learner_id in (select learner_id from learners)
           union
           select cl.conversation_id from chat.conversation_learner cl
            where cl.learner_id in (select learner_id from learners)
           union
           select cm.conversation_id from chat.conversation_member cm
            where cm.left_at is null and cm.actor_kind = 'staff'
              and cm.actor_id in (select id from principals)
              and not exists (select 1 from chat.conversation_seat st
                               where st.member_id = cm.id and st.left_at is null)
           union
           select c.id from chat.conversation c
            where c.type = 'teacher_supervision' and c.organization_id = s.organization_id
              and chat.teachers_department_role(p_staff) is not null
           union
           select c.id from chat.conversation c
            where c.type = 'trial_group' and c.organization_id = s.organization_id
              and (chat.trial_desk_role(p_staff) is not null
                   or chat.teachers_department_role(p_staff) is not null)
           union
           select c.id from chat.conversation c
            where c.type = 'department_room' and c.organization_id = s.organization_id
              and chat.department_room_party(p_staff, c.department_id)
           union
           select st.conversation_id from chat.conversation_seat st
            where st.staff_id = p_staff and st.left_at is null
           union
           -- PD-61: a group this person is substituting in, while the window runs.
           select gs.conversation_id from chat.group_substitution gs
            where gs.substitute_staff_id = p_staff and gs.ended_at is null
              and gs.starts_at <= p_at and p_at < gs.ends_at)
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;

revoke all on function chat.staff_visible_conversation_ids(uuid, timestamptz) from public;
revoke all on function chat.staff_conversation_access(uuid, uuid, timestamptz) from public;
