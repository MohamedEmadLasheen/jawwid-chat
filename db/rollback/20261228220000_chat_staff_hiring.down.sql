-- Rollback of 20261228220000_chat_staff_hiring.sql (PD-96). Drops every staff-hiring record (applications of the
-- 'hiring' circle, their files rows, events, messages, tasks and answers) and the hiring questions and texts; export first
-- if any real ones exist. The teacher circle keeps its rows; a teacher application sitting in لقاء الإدارة goes back to training.
delete from chat.teacher_application where circle = 'hiring';
update chat.teacher_application set stage = 'training' where stage = 'management_meeting';
update chat.teacher_application set rejected_from_stage = 'training' where rejected_from_stage = 'management_meeting';
delete from chat.teacher_application_event where kind in ('task_sent', 'task_added', 'task_submitted', 'evaluation', 'meeting_assigned', 'meeting_note');
delete from chat.teacher_application_event where from_stage = 'management_meeting' or to_stage = 'management_meeting';
delete from chat.teacher_application_message where stage = 'management_meeting';
delete from chat.teacher_application_file where kind = 'audio';
delete from chat.teacher_application_question where audience <> 'teacher' or kind = 'audio';
delete from chat.teacher_application_text where key like 'hire.%' or key = 'stage.management_meeting';

drop table if exists chat.hiring_task_submission;
drop table if exists chat.hiring_application_task;

drop index if exists chat.teacher_application_open_email_uq;
create unique index if not exists teacher_application_open_email_uq
  on chat.teacher_application (organization_id, lower(email)) where stage not in ('contract', 'rejected');
drop index if exists chat.teacher_application_job_idx;
alter table chat.teacher_application drop constraint if exists teacher_application_circle_shape;
alter table chat.teacher_application drop constraint if exists teacher_application_stage_check;
alter table chat.teacher_application add constraint teacher_application_stage_check
  check (stage in ('received', 'first_interview', 'second_interview', 'training', 'probation', 'contract', 'rejected'));
alter table chat.teacher_application
  drop column if exists circle, drop column if exists job_id, drop column if exists task_due_at,
  drop column if exists dept_opinion, drop column if exists dept_opinion_by, drop column if exists dept_opinion_at,
  drop column if exists training_rating, drop column if exists training_note,
  drop column if exists meeting_assignee_id, drop column if exists meeting_assigned_at, drop column if exists meeting_note,
  drop column if exists meeting_note_by, drop column if exists meeting_note_at;
alter table chat.teacher_application alter column subject set not null;

alter table chat.teacher_application_event drop constraint if exists teacher_application_event_kind_check;
alter table chat.teacher_application_event add constraint teacher_application_event_kind_check
  check (kind in ('submitted', 'stage', 'interview', 'note', 'account_created', 'account_disabled', 'message_edited', 'message_sent'));
alter table chat.teacher_application_file drop constraint if exists teacher_application_file_kind_check;
alter table chat.teacher_application_file add constraint teacher_application_file_kind_check check (kind in ('image', 'file', 'video'));

alter table chat.teacher_application_question drop constraint if exists teacher_application_question_org_audience_key_uq;
alter table chat.teacher_application_question drop constraint if exists teacher_application_question_kind_check;
alter table chat.teacher_application_question add constraint teacher_application_question_kind_check
  check (kind in ('text', 'textarea', 'number', 'choice', 'multichoice', 'yesno', 'files', 'video'));
alter table chat.teacher_application_question add constraint teacher_application_question_organization_id_key_key unique (organization_id, key);
alter table chat.teacher_application_question drop column if exists audience, drop column if exists condition;

drop table if exists chat.hiring_task;
drop table if exists chat.hiring_job;
drop table if exists chat.hiring_department;

-- the teacher form's seed function as 20261228110000 defined it (conflict target (organization_id, key))
create or replace function chat.seed_teacher_application_defaults(p_org uuid) returns void language plpgsql as $fn$
begin
  insert into chat.teacher_application_question (organization_id, key, step, kind, label_ar, help_ar, options, required, locked, sort_order)
select p_org, q.key, q.step, q.kind, q.label_ar, q.help_ar, q.options::jsonb, q.required, q.locked, q.sort_order
  from (values
  ('name',          1, 'text',        'الاسم الكامل',                     null,                                       '[]',                                                       true,  true,  10),
  ('whatsapp',      1, 'text',        'رقم الواتساب',                     'مع رمز الدولة، مثال: 20100…',               '[]',                                                       true,  true,  20),
  ('email',         1, 'text',        'البريد الإلكتروني',                 'سنرسل إليه رابط متابعة طلبك',              '[]',                                                       true,  true,  30),
  ('country',       1, 'text',        'الدولة التي تقيم فيها',             null,                                       '[]',                                                       false, false, 40),
  ('age',           1, 'number',      'العمر',                            null,                                       '[]',                                                       false, false, 50),
  ('subject',       2, 'choice',      'المادة التي تريد تدريسها',          null,                                       '[{"value":"quran","label":"القرآن الكريم"},{"value":"arabic","label":"اللغة العربية"},{"value":"math","label":"الرياضيات"},{"value":"english","label":"اللغة الإنجليزية"},{"value":"science","label":"العلوم"}]', true, true, 10),
  ('qualification', 2, 'text',        'المؤهل الدراسي',                    'مثال: بكالوريوس تربية، أزهر…',             '[]',                                                       false, false, 20),
  ('ijazas',        2, 'files',       'الإجازات والشهادات',                'صور أو ملفات PDF، ويمكنك إضافة روابط',      '[]',                                                       false, false, 30),
  ('experience_years', 2, 'number',   'سنوات الخبرة في التدريس',           null,                                       '[]',                                                       false, false, 40),
  ('taught_children', 2, 'yesno',     'هل سبق أن درّست الأطفال؟',          null,                                       '[]',                                                       false, false, 50),
  ('taught_online', 2, 'yesno',       'هل سبق أن درّست أونلاين؟',          null,                                       '[]',                                                       false, false, 60),
  ('dialect',       3, 'choice',      'بأي أسلوب تشرح للطلاب؟',            null,                                       '[{"value":"khaliji","label":"اللهجة الخليجية"},{"value":"fusha","label":"الفصحى"}]', false, false, 10),
  ('video',         3, 'video',       'فيديو قصير وأنت تدرّس',             'من دقيقة إلى خمس دقائق. ارفع الفيديو أو ضع رابطه', '[]',                                                    false, false, 20),
  ('work_type',     4, 'choice',      'نوع العمل الذي تناسبك',             null,                                       '[{"value":"full_time","label":"دوام كامل"},{"value":"part_time","label":"دوام جزئي"},{"value":"hourly","label":"بالساعة"}]', false, false, 10),
  ('availability',  4, 'textarea',    'الأوقات المتاحة لك',                'اذكر الأيام والساعات، وبتوقيت أي دولة',     '[]',                                                       false, false, 20)
 ) as q(key, step, kind, label_ar, help_ar, options, required, locked, sort_order)
on conflict (organization_id, key) do nothing;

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
revoke all on function chat.seed_teacher_application_defaults(uuid) from public;

-- the purge list as 20261228210000 (PD-95 message drafts) left it
create or replace function chat._purge_polymorphic_ignored()
returns table (child text, col text)
language sql immutable set search_path = pg_catalog, pg_temp
as $$
  select * from (values
    ('appreciation_certificate', 'request_key'), ('audit_log', 'actor_id'), ('audit_log', 'entity_id'),
    ('audit_log', 'impersonation_id'), ('call', 'initiator_id'), ('config', 'updated_by'),
    ('content_report', 'subject_id'), ('conversation_seat', 'source_id'), ('event_log', 'actor_id'),
    ('family_instalment', 'plan_id'),
    ('learner_access', 'overdue_instalment_id'), ('learner_access_event', 'overdue_instalment_id'),
    ('learner_reward_event', 'client_event_id'), ('learner_subscription', 'payment_id'),
    ('learner_subscription', 'plan_ref'), ('learner_subscription', 'request_id'),
    ('legal_document_version', 'created_by'), ('lesson', 'created_by'), ('lesson', 'outcome_by'),
    ('lesson_report', 'entered_by'), ('lesson_report_revision', 'by_id'), ('lesson_ruling', 'opened_by'),
    ('material_open', 'opened_by'), ('memorization_mark', 'by_id'), ('message', 'deleted_by'),
    ('message_approval', 'requested_by'), ('message_mention', 'mentioned_by'),
    ('message_mention', 'resolved_by'), ('message_pin', 'pinned_by'), ('message_revision', 'edited_by'),
    ('notification_item', 'owner_id'), ('package_event', 'subscription_id'),
    ('principal_revocation', 'account_id'), ('principal_revocation', 'principal_id'),
    ('principal_revocation', 'requested_by'), ('push_attempt', 'call_id'), ('quick_reply', 'created_by'),
    ('quick_reply', 'updated_by'), ('report_correction_request', 'resolved_by'),
    ('schedule_change_request', 'requested_by'), ('scheduled_call', 'cancelled_by'),
    ('scheduled_call', 'created_by'), ('story_audience', 'ref_id'), ('supervision_case', 'subject_id'),
    ('supervisor_cover_line', 'message_id'), ('teacher_leave_request', 'ended_by'),
    ('apology_request', 'requested_by'), ('whiteboard_access_log', 'viewer_id'),
    ('whiteboard_asset', 'claim_token'), ('work_task', 'closed_by'), ('work_task', 'source_id'),
    ('work_task_event', 'actor_id'), ('work_task_event', 'from_assignee'), ('work_task_event', 'to_assignee'),
    ('work_task_package_episode', 'subscription_id'),
    ('money_in_posting', 'ref_id'),
    -- PD-92: a teacher application is a hiring record. Who acted on it, who wrote a saved text and the planned teacher id
    -- are history of the application, not personal data of an account: a purge of that account never follows them.
    ('teacher_application', 'planned_teacher_id'), ('teacher_application_event', 'actor_id'),
    ('teacher_application_message', 'created_by'), ('teacher_application_text', 'updated_by'),
    -- PD-79: a batch groups the rows of one length change; it names no account or person.
    -- PD-94: who recorded or noted an attendance line, and which payment request paid a group credit, are history of that
    -- group lesson, not personal data of an account: a purge never follows them.
    ('message_draft', 'updated_by'),
    ('lesson_attendance', 'recorded_by'), ('lesson_attendance', 'noted_by'), ('lesson_group_credit', 'request_id'),
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;
