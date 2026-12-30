-- PD-98: one application form per teaching subject (quran, arabic, math, english, science), each with its own public link.
-- Additive only. A subject's form is a set of rows of chat.teacher_application_question under its own audience
-- ('teacher_quran' ... 'teacher_science'), copied once from the general teachers' form (audience 'teacher', which is unchanged).
-- Editing one subject's questions never touches another's or the general form. Existing applications, stages and tracking links
-- are not read or written. Rollback: db/rollback/20261230120000_chat_teacher_subject_forms.down.sql

alter table chat.teacher_application_question drop constraint if exists teacher_application_question_audience_check;
alter table chat.teacher_application_question add constraint teacher_application_question_audience_check
  check (audience in ('teacher', 'staff', 'marketing', 'manager',
                      'teacher_quran', 'teacher_arabic', 'teacher_math', 'teacher_english', 'teacher_science'));

-- Copies the active questions of the general form into each subject that has no rows yet (minus the ones meant for another subject). Insert-if-missing, so it is safe to
-- run twice and never overwrites what was edited.
create or replace function chat.seed_teacher_subject_forms(p_org uuid) returns void language plpgsql as $fn$
declare
  s text;
begin
  foreach s in array array['quran', 'arabic', 'math', 'english', 'science'] loop
    if not exists (select 1 from chat.teacher_application_question where organization_id = p_org and audience = 'teacher_' || s) then
      insert into chat.teacher_application_question
        (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition)
      select organization_id, 'teacher_' || s, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition
        from chat.teacher_application_question
       where organization_id = p_org and audience = 'teacher' and archived_at is null
         -- a question that is only asked for another subject (the Quran recitation) is not copied into this one
         and not (condition is not null and condition->>'key' = 'subject' and condition->>'equals' <> s)
      on conflict (organization_id, audience, key) do nothing;
    end if;
  end loop;
end
$fn$;
revoke all on function chat.seed_teacher_subject_forms(uuid) from public;

select chat.seed_teacher_subject_forms(id) from chat.organization
 where exists (select 1 from chat.teacher_application_question q where q.organization_id = organization.id and q.audience = 'teacher');
