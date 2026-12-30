-- PD-99: seven more teaching subjects, "Arabs or non-Arabs" for Quran / Arabic / Islamic Studies, the Quran teachers' two
-- "do you also teach ..." questions, and subjects that staff can add.  Continues PD-98 (one link and one form per subject).
--
-- Additive only. Nothing an applicant, an answer, a stage, a tracking link or an edited form row holds is changed:
--   * chat.teacher_subject: the subjects of an organization (the twelve built in, plus whatever staff add). A subject's form is
--     the set of question rows under the audience `teacher_<key>`, as in PD-98.
--   * chat.teacher_application.subject no longer has a fixed list of five (a format check instead); a new nullable column
--     `teaching_audience` (arabs | non_arabs | both) holds the answer to "who do you prefer to teach?".
--   * chat.teacher_application_question.audience accepts `teacher_<any key>`.
--   * New questions are inserted only when missing (on conflict do nothing), into the general form and into the forms of the
--     subjects they belong to. The Quran recitation keeps its row and its wording; only its condition is widened, and only
--     where it still has the exact condition it was seeded with.
-- Rollback: db/rollback/20261230130000_chat_teacher_more_subjects.down.sql

-- ---- the subjects --------------------------------------------------------------------------------------------------
create table if not exists chat.teacher_subject (
  organization_id uuid not null references chat.organization (id) on delete cascade,
  key             text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name_ar         text not null check (length(btrim(name_ar)) between 1 and 80),
  name_en         text not null check (length(btrim(name_en)) between 1 and 80),
  sort_order      integer not null default 0,
  builtin         boolean not null default false,
  created_at      timestamptz not null default clock_timestamp(),
  primary key (organization_id, key)
);
-- Same access as the other teacher-application tables: the API's owner connection only (RLS on, no policy, no grant).
alter table chat.teacher_subject enable row level security;

create or replace function chat.seed_teacher_subjects(p_org uuid) returns void language sql as $fn$
  insert into chat.teacher_subject (organization_id, key, name_ar, name_en, sort_order, builtin)
  select p_org, s.key, s.name_ar, s.name_en, s.sort_order, true
    from (values
      ('quran',            'القرآن الكريم',     'Holy Quran',       10),
      ('arabic',           'اللغة العربية',     'Arabic Language',  20),
      ('islamic_studies',  'التربية الإسلامية', 'Islamic Studies',  30),
      ('math',             'الرياضيات',         'Mathematics',      40),
      ('english',          'اللغة الإنجليزية',  'English Language', 50),
      ('science',          'العلوم',            'Science',          60),
      ('biology',          'الأحياء',           'Biology',          70),
      ('chemistry',        'الكيمياء',          'Chemistry',        80),
      ('physics',          'الفيزياء',          'Physics',          90),
      ('geography',        'الجغرافيا',         'Geography',       100),
      ('history',          'التاريخ',           'History',         110),
      ('national_education', 'التربية الوطنية', 'National Education', 120)
    ) as s(key, name_ar, name_en, sort_order)
  on conflict (organization_id, key) do nothing
$fn$;
revoke all on function chat.seed_teacher_subjects(uuid) from public;

-- ---- applications: any subject key, and who the teacher prefers to teach -------------------------------------------
alter table chat.teacher_application drop constraint if exists teacher_application_subject_check;
alter table chat.teacher_application add constraint teacher_application_subject_check check (subject ~ '^[a-z][a-z0-9_]{1,39}$');
alter table chat.teacher_application add column if not exists teaching_audience text
  check (teaching_audience is null or teaching_audience in ('arabs', 'non_arabs', 'both'));

alter table chat.teacher_application_question drop constraint if exists teacher_application_question_audience_check;
alter table chat.teacher_application_question add constraint teacher_application_question_audience_check
  check (audience in ('teacher', 'staff', 'marketing', 'manager') or audience ~ '^teacher_[a-z][a-z0-9_]{1,39}$');

-- ---- conditions --------------------------------------------------------------------------------------------------
-- A question's condition is `{key, equals}`, `{key, in: [...]}` or `{all: [<condition>, ...]}`. A question that is only asked
-- for some subjects is not copied into the form of another subject.
create or replace function chat.teacher_condition_allows_subject(p_cond jsonb, p_subject text) returns boolean language plpgsql immutable as $fn$
declare
  c jsonb;
begin
  if p_cond is null then return true; end if;
  if p_cond ? 'all' then
    for c in select * from jsonb_array_elements(p_cond->'all') loop
      if not chat.teacher_condition_allows_subject(c, p_subject) then return false; end if;
    end loop;
    return true;
  end if;
  if p_cond->>'key' = 'subject' then
    if p_cond ? 'in' then return coalesce(p_cond->'in' ? p_subject, false); end if;
    return coalesce(p_cond->>'equals' = p_subject, false);
  end if;
  return true;
end
$fn$;
revoke all on function chat.teacher_condition_allows_subject(jsonb, text) from public;

-- ---- the forms ---------------------------------------------------------------------------------------------------
-- Insert-if-missing, so it is safe to run twice and never overwrites what the department edited. Called by the API before a
-- form is read, and below for every organization.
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

  -- the Quran recitation is for Arabs and for "both" only (still only when the subject is the Quran); only an untouched condition is widened
  update chat.teacher_application_question
     set condition = '{"all":[{"key":"subject","equals":"quran"},{"key":"audience_pref","in":["arabs","both"]}]}'::jsonb
   where organization_id = p_org and audience in ('teacher', 'teacher_quran') and key = 'quran_voice'
     and condition = '{"key":"subject","equals":"quran"}'::jsonb;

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
revoke all on function chat.seed_teacher_subject_forms(uuid) from public;

select chat.seed_teacher_subject_forms(id) from chat.organization
 where exists (select 1 from chat.teacher_application_question q where q.organization_id = organization.id and q.audience = 'teacher');
