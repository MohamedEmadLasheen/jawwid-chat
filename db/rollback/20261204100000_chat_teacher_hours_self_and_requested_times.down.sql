-- Rollback of 20261204100000_chat_teacher_hours_self_and_requested_times.sql.
-- REFUSES while a window written by a teacher exists (created_by would be null): ask the Teachers department to
-- re-enter those hours first.
do $$
begin
  if exists (select 1 from chat.teacher_availability where created_by is null) then
    raise exception 'windows written by teachers exist; re-enter them as staff first';
  end if;
end $$;

drop table if exists chat.learner_requested_time;
alter table chat.teacher_availability drop constraint if exists teacher_availability_has_one_writer;
alter table chat.teacher_availability drop column if exists created_by_teacher;
alter table chat.teacher_availability alter column created_by set not null;

create or replace function chat.guard_teacher_availability()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'an availability window is replaced, never edited' using errcode = 'check_violation';
  end if;
  if not chat.is_time_zone(new.timezone) then
    raise exception 'unknown time zone %', new.timezone using errcode = 'check_violation';
  end if;
  if not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id)
     or not exists (select 1 from chat.staff s where s.id = new.created_by and s.organization_id = new.organization_id) then
    raise exception 'availability belongs to the teacher''s organization' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from chat.teacher_availability a
              where a.teacher_id = new.teacher_id and a.timezone <> new.timezone) then
    raise exception 'one teacher keeps one time zone' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
