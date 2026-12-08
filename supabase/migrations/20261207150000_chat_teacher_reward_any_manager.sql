-- A reward for a teacher may be entered by any department manager (owner decision 2026-12-08).
-- The database backstop: the supervision-entry guard learns one branch. Nothing else changes.

create function chat.is_department_manager(p_staff uuid, p_org uuid)
returns boolean
language sql
stable
set search_path = chat, pg_temp
as $$
  select p_staff is not null and exists (
    select 1
      from chat.staff s
      join chat.department d on d.manager_id = s.id and d.organization_id = s.organization_id
     where s.id = p_staff and s.role = 'manager' and s.is_active and s.left_at is null
       and s.organization_id = p_org);
$$;

comment on function chat.is_department_manager(uuid, uuid) is
  'Is this an active staff member with the manager role who manages a department of the organization? Any department: a reward for a teacher may come from any of them.';

CREATE OR REPLACE FUNCTION chat.guard_teacher_supervision_entry()
 RETURNS trigger
 LANGUAGE plpgsql
AS $$
declare
  v_target chat.teacher_supervision_entry%rowtype;
begin
  if not exists (select 1 from chat.teacher t where t.id = new.teacher_id and t.organization_id = new.organization_id) then
    raise exception 'a supervision entry is written by the teacher''s own Teachers department'
      using errcode = 'insufficient_privilege';
  end if;
  if new.parent_feedback_id is not null then
    -- PD-32: the app writes the complaint a parent filed, about that feedback's teacher.
    if new.kind <> 'complaint' or new.handled_by is not null
       or not exists (select 1 from chat.parent_feedback f
                       where f.id = new.parent_feedback_id and f.category = 'complaint'
                         and f.teacher_id = new.teacher_id and f.organization_id = new.organization_id
                         and f.body = new.body) then
      raise exception 'an app complaint is the parent''s own complaint about that teacher'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;
  if new.created_by is null then
    raise exception 'a supervision entry is written by the teacher''s own Teachers department'
      using errcode = 'insufficient_privilege';
  end if;
  if chat.may_supervise_teacher(new.created_by, new.teacher_id, new.organization_id) then
    return new;
  end if;
  -- A reward for a teacher is entered by any department manager (follow-up,
  -- Operations, Sales, Teachers): about the teacher alone, never an amount (that is
  -- payroll's), never a correction of another entry.
  if new.kind = 'bonus' and new.refers_to is null
     and chat.is_department_manager(new.created_by, new.organization_id) then
    return new;
  end if;
  -- PD-52: Sales writes a complaint, a follow-up, a testimonial or a grant, and
  -- corrects a testimonial -- each about a child of a family it owns or a
  -- trial it reads (chat.may_record_teacher_row). Never a resolution, a
  -- correction of a complaint, or anything about the teacher alone.
  if chat.sales_basis(new.created_by) is not null and new.kind in ('complaint', 'complaint_followup', 'testimonial', 'bonus', 'entry_void') then
    if new.refers_to is not null then
      -- Locked, as the follow-up guard locks it (20261031180000): a void, a
      -- follow-up and a resolution of one entry serialize (review of #383).
      select * into v_target from chat.teacher_supervision_entry where id = new.refers_to for update;
      if v_target.id is not null and (new.kind <> 'entry_void' or v_target.kind = 'testimonial')
         and (v_target.learner_id is not null or v_target.trial_prospect_id is not null)
         -- A testimonial is corrected only by the department that recorded it,
         -- the Operations Manager or the super admin -- Sales included (owner
         -- decision on #374; the follow-up guard checks every author too).
         and (new.kind <> 'entry_void' or chat.may_void_testimonial(new.created_by, v_target.created_by, new.organization_id))
         and chat.may_record_teacher_row(new.created_by, new.teacher_id, v_target.learner_id, v_target.trial_prospect_id, new.organization_id) then
        return new;
      end if;
    elsif new.kind <> 'entry_void' and (new.learner_id is not null or new.trial_prospect_id is not null)
          and chat.may_record_teacher_row(new.created_by, new.teacher_id, new.learner_id, new.trial_prospect_id, new.organization_id) then
      return new;
    end if;
  end if;
  raise exception 'a supervision entry is written by the teacher''s own Teachers department'
    using errcode = 'insufficient_privilege';
end;
$$;
