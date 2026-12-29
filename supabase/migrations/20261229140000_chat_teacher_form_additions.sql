-- PD-96 (2026-12-29): the teachers' application form gets four questions and three required answers; times in the forms are Cairo time.
--   New (insert-if-missing, so management's own edits stay): laptop (yes/no), gulf_experience_years, interactive_tools, and the
--   Quran recitation (voice, required, asked only for the Quran subject).
--   Required from now on: age, years of experience, the teaching video. Only a question still optional is switched, and only
--   in the teachers' own form. An application already submitted keeps opening without these answers (answers are read per
--   application, never re-validated). The experience field has NO minimum for now (the owner has not given a number).
--   The availability help line says "بتوقيت القاهرة" (only where it still has the old line).
-- Additive/forward only; no row of an application is touched.
create or replace function chat.seed_teacher_application_defaults(p_org uuid) returns void language plpgsql as $fn$
begin
  insert into chat.teacher_application_question (organization_id, audience, key, step, kind, label_ar, help_ar, options, required, locked, sort_order)
select p_org, 'teacher', q.key, q.step, q.kind, q.label_ar, q.help_ar, q.options::jsonb, q.required, q.locked, q.sort_order
  from (values
  ('name',          1, 'text',        'الاسم الكامل',                     null,                                       '[]',                                                       true,  true,  10),
  ('whatsapp',      1, 'text',        'رقم الواتساب',                     'مع رمز الدولة، مثال: 20100…',               '[]',                                                       true,  true,  20),
  ('email',         1, 'text',        'البريد الإلكتروني',                 'سنرسل إليه رابط متابعة طلبك',              '[]',                                                       true,  true,  30),
  ('country',       1, 'text',        'الدولة التي تقيم فيها',             null,                                       '[]',                                                       false, false, 40),
  ('age',           1, 'number',      'العمر',                            null,                                       '[]',                                                       true,  false, 50),
  ('subject',       2, 'choice',      'المادة التي تريد تدريسها',          null,                                       '[{"value":"quran","label":"القرآن الكريم"},{"value":"arabic","label":"اللغة العربية"},{"value":"math","label":"الرياضيات"},{"value":"english","label":"اللغة الإنجليزية"},{"value":"science","label":"العلوم"}]', true, true, 10),
  ('qualification', 2, 'text',        'المؤهل الدراسي',                    'مثال: بكالوريوس تربية، أزهر…',             '[]',                                                       false, false, 20),
  ('ijazas',        2, 'files',       'الإجازات والشهادات',                'صور أو ملفات PDF، ويمكنك إضافة روابط',      '[]',                                                       false, false, 30),
  ('experience_years', 2, 'number',   'سنوات الخبرة في التدريس',           null,                                       '[]',                                                       true,  false, 40),
  ('gulf_experience_years', 2, 'number', 'سنوات الخبرة في تدريس الطلاب الخليجيين', 'اكتب صفرًا إن لم يكن لديك خبرة',             '[]',                                                       true,  false, 45),
  ('taught_children', 2, 'yesno',     'هل سبق أن درّست الأطفال؟',          null,                                       '[]',                                                       false, false, 50),
  ('taught_online', 2, 'yesno',       'هل سبق أن درّست أونلاين؟',          null,                                       '[]',                                                       false, false, 60),
  ('dialect',       3, 'choice',      'بأي أسلوب تشرح للطلاب؟',            null,                                       '[{"value":"khaliji","label":"اللهجة الخليجية"},{"value":"fusha","label":"الفصحى"}]', false, false, 10),
  ('video',         3, 'video',       'فيديو قصير وأنت تدرّس',             'من دقيقة إلى خمس دقائق. ارفع الفيديو أو ضع رابطه', '[]',                                                    true,  false, 20),
  ('interactive_tools', 3, 'textarea', 'الأدوات التفاعلية الحديثة التي يستخدمها المعلم في السيشن أو في الحصة', 'اذكر الأدوات وكيف تستخدمها مع الطفل', '[]',                      true,  false, 30),
  ('work_type',     4, 'choice',      'نوع العمل الذي تناسبك',             null,                                       '[{"value":"full_time","label":"دوام كامل"},{"value":"part_time","label":"دوام جزئي"},{"value":"hourly","label":"بالساعة"}]', false, false, 10),
  ('availability',  4, 'textarea',    'الأوقات المتاحة لك',                'اذكر الأيام والساعات بتوقيت القاهرة',        '[]',                                                       false, false, 20),
  ('laptop',        4, 'yesno',       'هل يتوفر لديك لابتوب؟',            null,                                       '[]',                                                       true,  false, 30)
 ) as q(key, step, kind, label_ar, help_ar, options, required, locked, sort_order)
on conflict (organization_id, audience, key) do nothing;

  -- Quran teachers record a short recitation (required, asked only when the subject is Quran).
  insert into chat.teacher_application_question (organization_id, audience, key, step, kind, label_ar, help_ar, options, required, locked, sort_order, condition)
  values (p_org, 'teacher', 'quran_voice', 3, 'audio', 'تسجيل صوتي لسورة هود',
          'تسجيل صوتي لسورة هود من بداية قوله تعالى وقال اركبوا فيها بسم الله مجريها ومرساها إلى نهاية الوجه',
          '[]'::jsonb, true, false, 5, '{"key":"subject","equals":"quran"}'::jsonb)
  on conflict (organization_id, audience, key) do nothing;

  insert into chat.teacher_application_text (organization_id, key, body_ar)
select p_org, t.key, t.body_ar
  from (values
  ('stage.received',         'أهلًا بك يا أ. {الاسم}، وصلنا طلبك وسعدنا برغبتك في الانضمام إلى جَوِّد. نراجعه الآن بعناية، وسنخبرك بكل خطوة.'),
  ('stage.first_interview',  'يسعدنا يا أ. {الاسم} أن نلتقي بك يوم {الموعد}. تجد هنا تفاصيل الحصة التجريبية، ونسأل الله لك التوفيق.'),
  ('stage.second_interview', 'شكرًا على وقتك وجهدك في اللقاء الأول يا أ. {الاسم}. يسعدنا أن نلتقي بك مرة ثانية يوم {الموعد}.'),
  ('stage.training',         'مبارك يا أ. {الاسم}، وصلت إلى مرحلة التدريب. سنكون معك خطوة بخطوة، وأي سؤال مرحب به.'),
  ('stage.probation',        'بداية موفقة يا أ. {الاسم}. هذه فترة نتعرف فيها على بعضنا أكثر قبل التعاقد، وفريق الإشراف معك دائمًا.'),
  ('stage.contract',         'مبارك يا أ. {الاسم}، أصبحت رسميًا من أسرة جَوِّد. جعل الله عملك في ميزان حسناتك.'),
  ('stage.rejected',         'جزاك الله خيرًا يا أ. {الاسم} على وقتك وجهدك. لم يكتب لنا التعاون هذه المرة، وهذا لا يقلل من قدرك ولا من علمك. {الملاحظة}نسأل الله أن يفتح لك أبواب الخير.'),
  ('stage.rejected.note',    'ولأن مستواك يستحق، نحب أن نشاركك ملاحظة قد تفيدك: {السبب}. ويسعدنا أن تتقدم إلينا مرة أخرى بعد العمل عليها. '),
  ('trial.quran',            'يتم تجهيز سيشن فعلية تتكون من شرح درس نور بيان وتفسير سورة قصيرة بما يتناسب مع طفل عمره 5 سنوات.'),
  ('trial.arabic',           'تجهيز سيشن فعلية من شرح حرف بأصواته وحركاته، مع قراءة كلمات بسيطة عليه، بما يناسب طفلًا عمره 5 سنوات.'),
  ('trial.math',             'تجهيز سيشن فعلية من شرح الجمع حتى رقم 10 بأشياء يراها الطفل ويعدّها، بما يناسب طفلًا عمره 6 سنوات.'),
  ('trial.english',          'تجهيز سيشن فعلية من شرح صوت حرف و5 كلمات جديدة مع محادثة قصيرة، بما يناسب طفلًا عمره 6 سنوات. الشرح بالإنجليزية.'),
  ('trial.science',          'تجهيز سيشن فعلية من شرح فكرة بسيطة مثل دورة حياة النبات، مع تجربة أو نشاط، بما يناسب طفلًا عمره 7 سنوات.'),
  ('trial.all',              'مع مراعاة استخدام الأساليب التفاعلية الحديثة في الشرح وتجهيز لعبة تفاعلية لعرضها في آخر السيشن.'),
  ('trial.dialect',          'الشرح يكون باللهجة الخليجية فقط أو الفصحى تمامًا. غير مسموح باستخدام اللهجة العامية.')
 ) as t(key, body_ar)
on conflict (organization_id, key) do nothing;

end $fn$;

-- Existing organizations get the new questions and the three switches.
select chat.seed_teacher_application_defaults(id) from chat.organization;
update chat.teacher_application_question set required = true
 where audience = 'teacher' and key in ('age', 'experience_years', 'video') and required = false;
update chat.teacher_application_question set help_ar = 'اذكر الأيام والساعات بتوقيت القاهرة'
 where audience = 'teacher' and key = 'availability' and help_ar = 'اذكر الأيام والساعات، وبتوقيت أي دولة';
