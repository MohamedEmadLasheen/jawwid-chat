-- PD-100: the Surat Hud recitation (question quran_voice) is required of EVERY Quran teacher: Arabs, non-Arabs and "both".
-- PD-99 had narrowed it to Arabs and "both". Its wording is unchanged (it already asks for the passage from
-- "وقال اركبوا فيها بسم الله مجريها ومرساها" to the end of the page). Non-Arabs now record the recitation and the English introduction.
--
-- Additive and idempotent. Only a question that still has the exact condition PD-99 gave it is changed, so a form edited by staff stays
-- as they left it; no application or answer is touched (an application saved without it still opens).
-- The form seeder is replaced by the same function without its "widen quran_voice" step, otherwise it would narrow it again.
-- Rollback: db/rollback/20261230150000_chat_teacher_quran_voice_all.down.sql
update chat.teacher_application_question
   set condition = '{"key":"subject","equals":"quran"}'::jsonb
 where audience in ('teacher', 'teacher_quran') and key = 'quran_voice'
   and condition = '{"all":[{"key":"subject","equals":"quran"},{"key":"audience_pref","in":["arabs","both"]}]}'::jsonb;

create or replace function chat.seed_teacher_subject_forms(p_org uuid) returns void language plpgsql as $fn$
declare
  s record;
  q_in text := '["quran","arabic","islamic_studies"]';
begin
  perform chat.seed_teacher_subjects(p_org);
  -- no general form yet (a brand-new organization): the API seeds it first, then calls this again
  if not exists (select 1 from chat.teacher_application_question where organization_id = p_org and audience = 'teacher') then return; end if;

  -- the general form lists every subject (its options are fixed by the subjects, so they are rebuilt when one is missing)
  update chat.teacher_application_question q
     set options = (select jsonb_agg(jsonb_build_object('value', t.key, 'label', t.name_ar) order by t.sort_order, t.key)
                      from chat.teacher_subject t where t.organization_id = q.organization_id)
   where q.organization_id = p_org and q.audience = 'teacher' and q.key = 'subject'
     and (select count(*) from jsonb_array_elements(q.options)) <> (select count(*) from chat.teacher_subject t where t.organization_id = q.organization_id);

  -- "who do you prefer to teach?" and the recordings that go with the answer
  insert into chat.teacher_application_question
    (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition)
  values
    (p_org, 'teacher', 'audience_pref', 2, 'choice', 'لمن تفضّل أن تدرّس؟', null, 'Who do you prefer to teach?', null,
     '[{"value":"arabs","label":"عرب"},{"value":"non_arabs","label":"أعاجم (غير العرب)"},{"value":"both","label":"الاثنان"}]'::jsonb,
     true, false, 15, ('{"key":"subject","in":' || q_in || '}')::jsonb),
    (p_org, 'teacher', 'intro_voice_ar', 3, 'audio', 'تسجيل صوتي بالعربية', 'سجّل صوتك بالعربية: عرّف بنفسك واشرح لطفل فكرة بسيطة من مادتك (نحو دقيقة).',
     'Voice recording in Arabic', 'Record your voice in Arabic: introduce yourself and explain a simple idea from your subject to a child (about a minute).',
     '[]'::jsonb, true, false, 6,
     '{"all":[{"key":"subject","in":["arabic","islamic_studies"]},{"key":"audience_pref","in":["arabs","both"]}]}'::jsonb),
    (p_org, 'teacher', 'intro_voice_en', 3, 'audio', 'تسجيل صوتي بالإنجليزية', 'سجّل صوتك بالإنجليزية: عرّف بنفسك واشرح لطفل فكرة بسيطة من مادتك (نحو دقيقة).',
     'Voice recording in English', 'Record your voice in English: introduce yourself and explain a simple idea from your subject to a child (about a minute).',
     '[]'::jsonb, true, false, 7,
     ('{"all":[{"key":"subject","in":' || q_in || '},{"key":"audience_pref","in":["non_arabs","both"]}]}')::jsonb)
  on conflict (organization_id, audience, key) do nothing;

  -- the Arabic recording is for Arabs and for "both" (it was for "both" only in an earlier draft); only an untouched condition is widened
  update chat.teacher_application_question
     set condition = '{"all":[{"key":"subject","in":["arabic","islamic_studies"]},{"key":"audience_pref","in":["arabs","both"]}]}'::jsonb
   where organization_id = p_org and audience like 'teacher%' and key = 'intro_voice_ar'
     and condition = '{"all":[{"key":"subject","in":["arabic","islamic_studies"]},{"key":"audience_pref","equals":"both"}]}'::jsonb;

  for s in select key from chat.teacher_subject where organization_id = p_org order by sort_order, key loop
    -- a subject's form starts as a copy of the general form (minus what is meant for other subjects)
    if not exists (select 1 from chat.teacher_application_question where organization_id = p_org and audience = 'teacher_' || s.key) then
      insert into chat.teacher_application_question
        (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition)
      select organization_id, 'teacher_' || s.key, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition
        from chat.teacher_application_question
       where organization_id = p_org and audience = 'teacher' and archived_at is null and chat.teacher_condition_allows_subject(condition, s.key)
      on conflict (organization_id, audience, key) do nothing;
    else
      -- a form that already exists gets only the questions this feature adds
      insert into chat.teacher_application_question
        (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition)
      select organization_id, 'teacher_' || s.key, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order, condition
        from chat.teacher_application_question
       where organization_id = p_org and audience = 'teacher' and archived_at is null
         and key in ('audience_pref', 'intro_voice_ar', 'intro_voice_en') and chat.teacher_condition_allows_subject(condition, s.key)
      on conflict (organization_id, audience, key) do nothing;
    end if;
  end loop;

  -- Quran teachers who also teach Arabic / Islamic Studies: two yes/no questions, each with an optional note (Quran form only)
  insert into chat.teacher_application_question
    (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order)
  select p_org, 'teacher_quran', v.key, 2, v.kind, v.label_ar, v.help_ar, v.label_en, v.help_en, '[]'::jsonb, v.required, false, v.sort_order
    from (values
      ('also_arabic',       'yesno', 'هل تدرّس اللغة العربية أيضًا؟',    null, 'Do you also teach Arabic Language?', null, true, 62),
      ('also_arabic_note',  'text',  'ملاحظة عن تدريس اللغة العربية (اختياري)', 'مثال: مع الأطفال الصغار فقط',
       'Note about teaching Arabic Language (optional)', 'Example: young children only', false, 63),
      ('also_islamic',      'yesno', 'هل تدرّس التربية الإسلامية أيضًا؟', null, 'Do you also teach Islamic Studies?', null, true, 64),
      ('also_islamic_note', 'text',  'ملاحظة عن تدريس التربية الإسلامية (اختياري)', 'مثال: مع الأطفال الصغار فقط',
       'Note about teaching Islamic Studies (optional)', 'Example: young children only', false, 65)
    ) as v(key, kind, label_ar, help_ar, label_en, help_en, required, sort_order)
   where exists (select 1 from chat.teacher_subject t where t.organization_id = p_org and t.key = 'quran')
  on conflict (organization_id, audience, key) do nothing;

  -- the trial lesson instructions for Arabs / non-Arabs (the department edits them in the saved texts)
  insert into chat.teacher_application_text (organization_id, key, body_ar) values
    (p_org, 'trial.non_arabs', 'يكون الشرح في الحصة بالإنجليزية. / The lesson is given in English.'),
    (p_org, 'trial.both', 'يكون جزء من الحصة بالإنجليزية. / Part of the lesson is given in English.')
  on conflict (organization_id, key) do nothing;
end
$fn$;
