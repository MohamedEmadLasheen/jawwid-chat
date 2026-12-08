-- Rollback of 20261207120000_chat_group_substitution.sql.
-- REFUSES while a substituted message exists: dropping display_author_id would show the substitute's name to parents.
do $$
begin
  if exists (select 1 from chat.message where display_author_id is not null) then
    raise exception 'substituted messages exist; keep the migration';
  end if;
end $$;

-- The previous bodies first (they must stop reading the table before it goes).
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
  -- Any PD-8 basis wins: a manager or a supervisor who also holds a seat stays
  -- a manager or a supervisor.
  v := chat.staff_conversation_standing(p_staff, p_conversation, p_at);
  if v is not null then return v; end if;

  -- PD-35: an open seat whose reason grants access, while it still holds.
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
            where st.staff_id = p_staff and st.left_at is null)
    select k.id from candidates k
     where chat.staff_conversation_access(p_staff, k.id, p_at) is not null;
end;
$$;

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
     or new.seq is distinct from old.seq then
    raise exception 'chat.message identity columns are immutable'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists group_substitution_guard on chat.group_substitution;
drop table if exists chat.group_substitution;
drop function if exists chat.guard_group_substitution();
drop function if exists chat.active_substitution(uuid, uuid, timestamptz);
alter table chat.message drop constraint if exists message_display_author_is_staff;
alter table chat.message drop column if exists display_author_id;
