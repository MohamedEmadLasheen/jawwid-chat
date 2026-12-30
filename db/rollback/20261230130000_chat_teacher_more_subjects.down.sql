-- Rolls back PD-99 only (PD-98's five subject forms stay). No application, answer or stage is deleted.
-- Applications saved under a new subject or with a teaching audience keep their values: the old five-subject check is
-- re-added NOT VALID (it guards new rows, and does not re-check old ones), the audience column is kept out of the way by dropping it
-- only after its data is no longer needed by any code (this file is run together with the code rollback).
delete from chat.teacher_application_question
 where audience in ('teacher_islamic_studies', 'teacher_biology', 'teacher_chemistry', 'teacher_physics', 'teacher_geography', 'teacher_history', 'teacher_national_education')
    or (audience ~ '^teacher_' and audience not in ('teacher_quran', 'teacher_arabic', 'teacher_math', 'teacher_english', 'teacher_science'));
delete from chat.teacher_application_question
 where key in ('audience_pref', 'intro_voice_ar', 'intro_voice_en') and audience in ('teacher', 'teacher_quran', 'teacher_arabic', 'teacher_math', 'teacher_english', 'teacher_science');
delete from chat.teacher_application_question where key in ('also_arabic', 'also_arabic_note', 'also_islamic', 'also_islamic_note') and audience = 'teacher_quran';
update chat.teacher_application_question set condition = '{"key":"subject","equals":"quran"}'::jsonb
 where audience in ('teacher', 'teacher_quran') and key = 'quran_voice'
   and condition = '{"all":[{"key":"subject","equals":"quran"},{"key":"audience_pref","in":["arabs","both"]}]}'::jsonb;
update chat.teacher_application_question
   set options = '[{"value":"quran","label":"القرآن الكريم"},{"value":"arabic","label":"اللغة العربية"},{"value":"math","label":"الرياضيات"},{"value":"english","label":"اللغة الإنجليزية"},{"value":"science","label":"العلوم"}]'::jsonb
 where audience = 'teacher' and key = 'subject';
delete from chat.teacher_application_text where key in ('trial.non_arabs', 'trial.both');

alter table chat.teacher_application_question drop constraint if exists teacher_application_question_audience_check;
alter table chat.teacher_application_question add constraint teacher_application_question_audience_check
  check (audience in ('teacher', 'staff', 'marketing', 'manager', 'teacher_quran', 'teacher_arabic', 'teacher_math', 'teacher_english', 'teacher_science')) not valid;
alter table chat.teacher_application drop constraint if exists teacher_application_subject_check;
alter table chat.teacher_application add constraint teacher_application_subject_check check (subject in ('quran', 'arabic', 'math', 'english', 'science')) not valid;
alter table chat.teacher_application drop column if exists teaching_audience;

drop function if exists chat.teacher_condition_allows_subject(jsonb, text);
drop function if exists chat.seed_teacher_subjects(uuid);
drop table if exists chat.teacher_subject;

-- the PD-98 version of the form seeder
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
         and not (condition is not null and condition->>'key' = 'subject' and condition->>'equals' <> s)
      on conflict (organization_id, audience, key) do nothing;
    end if;
  end loop;
end
$fn$;
revoke all on function chat.seed_teacher_subject_forms(uuid) from public;
