-- PD-101: a staff account made for someone who applied through the hiring form is linked to that application, exactly as a teacher's
-- account is (teacher_application.teacher_id). The app uses the link to show the new employee their hiring stage; an employee with no
-- application, or an account made without choosing one, has no link and sees nothing.
--
-- Additive and idempotent. Deliberately no foreign key: like planned_teacher_id this is history of the application, and a purge or an
-- anonymising of the staff account must never be blocked by, or cascade into, a hiring record. At most one application per account.
-- Rollback: db/rollback/20261231100000_chat_hiring_application_staff_link.down.sql
alter table chat.teacher_application add column if not exists staff_id uuid;
create unique index if not exists teacher_application_staff_uq on chat.teacher_application (staff_id) where staff_id is not null;
alter table chat.teacher_application drop constraint if exists teacher_application_staff_circle;
alter table chat.teacher_application add constraint teacher_application_staff_circle check (staff_id is null or circle = 'hiring');

-- Account purge (PD-73): staff_id is history of the application and has no foreign key on purpose, so the purge function lists it as
-- deliberately ignored (the account purge guard fails on any uuid column that is neither followed nor ignored). Idempotent.
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_from text, p_to text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_sig);
begin
  if position('(''teacher_application'', ''staff_id'')' in v_def) > 0 then
    return;
  end if;
  if position(p_from in v_def) = 0 then
    raise exception 'PD-101: expected text not found in %: %', p_sig, p_from;
  end if;
  execute replace(v_def, p_from, p_to);
end;
$$;
select pg_temp.patch_fn('chat._purge_polymorphic_ignored()'::regprocedure,
  '(''learner_access'', ''overdue_instalment_id''),',
  '(''learner_access'', ''overdue_instalment_id''), (''teacher_application'', ''staff_id''),');
