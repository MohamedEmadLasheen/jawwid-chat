-- Shift handover (owner, 2026-12-08): replaces the dated, per-group substitution (PD-61) with a handover of ALL of a primary
-- supervisor's chats to a substitute, with NO dates. Created by the operations manager or by the primary herself; ended by an
-- explicit action of either. One substitute may hold handovers from several supervisors. The primary never loses access.
--   * groups the primary runs: the substitute writes in them AS the primary (display_author_id, stamped at send);
--   * the primary's private chats with parents: the substitute writes under her OWN name;
--   * her basis is 'handover': read + write, never moderation, membership or approvals.
-- Forward-only. Live rows of the old table (none in production) are carried over as handovers. Rollback:
-- db/rollback/20261208150000_chat_shift_handover.down.sql.

create table if not exists chat.shift_handover (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references chat.organization (id),
  primary_staff_id     uuid not null references chat.staff (id),
  substitute_staff_id  uuid not null references chat.staff (id),
  created_by           uuid not null references chat.staff (id),
  created_at           timestamptz not null default now(),
  ended_at             timestamptz,
  ended_by             uuid references chat.staff (id),
  constraint shift_handover_not_self check (primary_staff_id <> substitute_staff_id),
  constraint shift_handover_end_complete check ((ended_at is null) = (ended_by is null))
);
comment on table chat.shift_handover is
  'Shift handover: while ended_at is null, substitute_staff_id holds primary_staff_id''s groups and parent chats. No dates: it ends when the primary takes her chats back or the manager ends it.';
create unique index if not exists shift_handover_one_live on chat.shift_handover (primary_staff_id, substitute_staff_id) where ended_at is null;
create index if not exists shift_handover_live_by_substitute on chat.shift_handover (substitute_staff_id) where ended_at is null;
create index if not exists shift_handover_live_by_primary on chat.shift_handover (primary_staff_id) where ended_at is null;

create or replace function chat.guard_shift_handover() returns trigger
language plpgsql as $$
declare
  p record; s record;
begin
  select id, role, organization_id, is_active and left_at is null as live into p from chat.staff where id = new.primary_staff_id;
  select id, role, organization_id, is_active and left_at is null as live into s from chat.staff where id = new.substitute_staff_id;
  if p.id is null or s.id is null or not p.live or not s.live then
    raise exception 'both people must be active staff' using errcode = 'check_violation';
  end if;
  if p.organization_id <> new.organization_id or s.organization_id <> new.organization_id then
    raise exception 'a handover stays inside one organization' using errcode = 'check_violation';
  end if;
  if p.role not in ('admin', 'coverage') then
    raise exception 'only a supervisor hands over her chats' using errcode = 'check_violation';
  end if;
  if s.role not in ('admin', 'coverage') then
    raise exception 'the substitute must be a supervisor-side staff member' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
drop trigger if exists shift_handover_guard on chat.shift_handover;
create trigger shift_handover_guard before insert on chat.shift_handover
  for each row execute function chat.guard_shift_handover();

alter table chat.shift_handover enable row level security;
revoke all on chat.shift_handover from public, anon, authenticated, chat_app;
revoke all on function chat.guard_shift_handover() from public;

-- Carry over what is live in the old table (one handover per pair), then drop it.
do $$
begin
  if to_regclass('chat.group_substitution') is not null then
    insert into chat.shift_handover (organization_id, primary_staff_id, substitute_staff_id, created_by, created_at)
    select distinct on (gs.main_staff_id, gs.substitute_staff_id)
           gs.organization_id, gs.main_staff_id, gs.substitute_staff_id, gs.created_by, gs.created_at
      from chat.group_substitution gs
     where gs.ended_at is null and gs.ends_at > now()
     order by gs.main_staff_id, gs.substitute_staff_id, gs.created_at
    on conflict do nothing;
  end if;
end $$;

-- Functions that read the old table are replaced BEFORE it is dropped.
-- 1. The primary a substitute holds for a conversation: groups the primary runs, and her private chats with parents.
create or replace function chat.handover_primary(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select h.primary_staff_id
    from chat.shift_handover h
    join chat.staff s on s.id = h.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
    join chat.staff p on p.id = h.primary_staff_id and p.is_active and p.left_at is null
    join chat.conversation c on c.id = p_conversation
   where h.substitute_staff_id = p_substitute and h.ended_at is null and h.created_at <= p_at
     and ((c.type in ('student_group', 'family_group') and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id)
          or (c.type = 'direct' and c.family_id is not null and exists (
                select 1 from chat.conversation_member cm
                 where cm.conversation_id = c.id and cm.actor_id = h.primary_staff_id
                   and cm.actor_kind = 'staff' and cm.left_at is null)))
   order by h.created_at limit 1
$$;
revoke all on function chat.handover_primary(uuid, uuid, timestamptz) from public;

-- 2. The primary a substitute is SHOWN AS: in a group only. In a private chat with a parent she writes as herself.
create or replace function chat.active_substitution(p_substitute uuid, p_conversation uuid, p_at timestamptz default now())
returns uuid language sql stable as $$
  select h.primary_staff_id
    from chat.shift_handover h
    join chat.staff s on s.id = h.substitute_staff_id and s.is_active and s.left_at is null and s.role in ('admin', 'coverage')
    join chat.staff p on p.id = h.primary_staff_id and p.is_active and p.left_at is null
    join chat.conversation c on c.id = p_conversation and c.type in ('student_group', 'family_group')
   where h.substitute_staff_id = p_substitute and h.ended_at is null and h.created_at <= p_at
     and chat.conversation_responsible_supervisor(c.id) = h.primary_staff_id
   order by h.created_at limit 1
$$;
revoke all on function chat.active_substitution(uuid, uuid, timestamptz) from public;

-- Access: a substitute holding a handover reads and writes the primary's chats with the 'handover' basis -- a basis that
-- is NOT in charge: no moderation of others, no membership changes, no approvals (see AuthorizationService).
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

  -- Shift handover: the substitute holds the primary supervisor's groups and parent chats.
  if chat.handover_primary(p_staff, p_conversation, p_at) is not null then
    return 'handover';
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
           -- Shift handover: every group the primary runs ...
           select c.id from chat.conversation c
            where c.type = 'student_group' and c.learner_id in (
              select ls.learner_id from chat.learner_supervision ls
                join chat.shift_handover h on h.primary_staff_id = ls.supervisor_id
               where h.substitute_staff_id = p_staff and h.ended_at is null)
           union
           select cl.conversation_id from chat.conversation_learner cl
            where cl.learner_id in (
              select ls.learner_id from chat.learner_supervision ls
                join chat.shift_handover h on h.primary_staff_id = ls.supervisor_id
               where h.substitute_staff_id = p_staff and h.ended_at is null)
           union
           -- ... and the primary's own private conversations with parents.
           select cm.conversation_id from chat.shift_handover h
             join chat.conversation_member cm on cm.actor_id = h.primary_staff_id and cm.actor_kind = 'staff' and cm.left_at is null
             join chat.conversation c on c.id = cm.conversation_id and c.type = 'direct' and c.family_id is not null
            where h.substitute_staff_id = p_staff and h.ended_at is null)
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;
revoke all on function chat.staff_visible_conversation_ids(uuid, timestamptz) from public;

drop trigger if exists group_substitution_guard on chat.group_substitution;
drop table if exists chat.group_substitution;
drop function if exists chat.guard_group_substitution();
