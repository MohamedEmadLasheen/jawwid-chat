-- =============================================================================
-- Staff hiring "وظائف جَوِّد" (PD-96)
-- =============================================================================
-- Built ON the teacher application circle (PD-92): the same applications, questions, saved texts, files, events and
-- messages tables, the same tracking page. Nothing is copied into a second system. What is added:
--   * jobs (chat.hiring_job) and the departments they belong to (chat.hiring_department); the super admin opens and closes a job;
--   * the practical tasks of a job (chat.hiring_task), what one applicant was sent (chat.hiring_application_task) and what they
--     answered (chat.hiring_task_submission);
--   * on chat.teacher_application: `circle` ('teacher' | 'hiring'), `job_id`, the department manager's opinion, the training
--     rating and the management meeting (holder + note); the new stage `management_meeting` (لقاء الإدارة), used by both circles;
--   * on chat.teacher_application_question: `audience` (teacher | staff | marketing | manager) and `condition` (ask only when
--     another answer equals a value); the kind `audio` (a recorded or uploaded voice); the file kind `audio`.
-- The teacher circle keeps its rows, its form (audience 'teacher') and its behaviour.
-- Access stays the API's owner connection only (RLS on, no policy, no grant). Forward migration; rollback:
-- db/rollback/20261228220000_chat_staff_hiring.down.sql (drops every hiring record: export first if any real ones exist).

-- ---- departments and jobs ---------------------------------------------------------------------------------------------
create table if not exists chat.hiring_department (
  organization_id uuid not null references chat.organization (id),
  key             text not null check (key ~ '^[a-z0-9-]{2,40}$'),
  label_ar        text not null,
  -- A core department is found by its kind (operations, teachers, sales). The others (marketing, accounts, programming)
  -- are the super admin's own departments, linked by `department_id`; until linked, nobody but the super admin handles them.
  department_kind text check (department_kind in ('operations', 'teachers', 'sales')),
  department_id   uuid references chat.department (id) on delete set null,
  sort_order      integer not null default 0,
  primary key (organization_id, key)
);

create table if not exists chat.hiring_job (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  slug            text not null check (slug ~ '^[a-z0-9-]{2,60}$'),
  department_key  text not null,
  level           text not null check (level in ('employee', 'manager')),
  title_ar        text not null check (length(btrim(title_ar)) between 1 and 120),
  is_open         boolean not null default false,
  sort_order      integer not null default 0,
  updated_by      uuid,
  updated_at      timestamptz not null default clock_timestamp(),
  unique (organization_id, slug),
  foreign key (organization_id, department_key) references chat.hiring_department (organization_id, key)
);
create index if not exists hiring_job_open_idx on chat.hiring_job (organization_id, is_open, sort_order);

-- The practical task of a job. `seed_key` is set on the texts the system seeds (once: an edit or an archive is never undone).
create table if not exists chat.hiring_task (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  job_id          uuid not null references chat.hiring_job (id) on delete cascade,
  seed_key        text,
  title_ar        text check (title_ar is null or length(title_ar) <= 120),
  body_ar         text not null check (length(btrim(body_ar)) between 1 and 6000),
  sort_order      integer not null default 0,
  archived_at     timestamptz,
  updated_by      uuid,
  updated_at      timestamptz not null default clock_timestamp(),
  unique (organization_id, seed_key)
);
create index if not exists hiring_task_job_idx on chat.hiring_task (job_id, sort_order) where archived_at is null;

-- ---- the circle's shared tables, extended -----------------------------------------------------------------------------
alter table chat.teacher_application
  add column if not exists circle text not null default 'teacher' check (circle in ('teacher', 'hiring')),
  add column if not exists job_id uuid references chat.hiring_job (id),
  add column if not exists task_due_at timestamptz,
  -- the department manager's opinion and the training rating: what the owner reads before the management meeting
  add column if not exists dept_opinion text check (dept_opinion is null or length(dept_opinion) <= 4000),
  add column if not exists dept_opinion_by uuid,
  add column if not exists dept_opinion_at timestamptz,
  add column if not exists training_rating smallint check (training_rating between 1 and 5),
  add column if not exists training_note text check (training_note is null or length(training_note) <= 2000),
  -- the management meeting (لقاء الإدارة): held by the owner, or by someone the owner assigns
  add column if not exists meeting_assignee_id uuid,
  add column if not exists meeting_assigned_at timestamptz,
  add column if not exists meeting_note text check (meeting_note is null or length(meeting_note) <= 4000),
  add column if not exists meeting_note_by uuid,
  add column if not exists meeting_note_at timestamptz;
alter table chat.teacher_application alter column subject drop not null;
alter table chat.teacher_application drop constraint if exists teacher_application_circle_shape;
alter table chat.teacher_application add constraint teacher_application_circle_shape
  check ((circle = 'teacher' and subject is not null and job_id is null) or (circle = 'hiring' and job_id is not null));
alter table chat.teacher_application drop constraint if exists teacher_application_stage_check;
alter table chat.teacher_application add constraint teacher_application_stage_check
  check (stage in ('received', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected'));
create index if not exists teacher_application_job_idx on chat.teacher_application (organization_id, job_id, stage) where job_id is not null;

-- One open application per e-mail per job (a teacher application is "no job").
drop index if exists chat.teacher_application_open_email_uq;
create unique index if not exists teacher_application_open_email_uq
  on chat.teacher_application (organization_id, lower(email), coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where stage not in ('contract', 'rejected');

alter table chat.teacher_application_event drop constraint if exists teacher_application_event_kind_check;
alter table chat.teacher_application_event add constraint teacher_application_event_kind_check
  check (kind in ('submitted', 'stage', 'interview', 'note', 'account_created', 'account_disabled', 'message_edited', 'message_sent',
                  'task_sent', 'task_added', 'task_submitted', 'evaluation', 'meeting_assigned', 'meeting_note'));
alter table chat.teacher_application_file drop constraint if exists teacher_application_file_kind_check;
alter table chat.teacher_application_file add constraint teacher_application_file_kind_check check (kind in ('image', 'file', 'video', 'audio'));

alter table chat.teacher_application_question
  add column if not exists audience  text not null default 'teacher' check (audience in ('teacher', 'staff', 'marketing', 'manager')),
  -- {"key": "<another question's key>", "equals": <value>}: asked (and required, if required) only when that answer equals the value
  add column if not exists condition jsonb;
alter table chat.teacher_application_question drop constraint if exists teacher_application_question_kind_check;
alter table chat.teacher_application_question add constraint teacher_application_question_kind_check
  check (kind in ('text', 'textarea', 'number', 'choice', 'multichoice', 'yesno', 'files', 'video', 'audio'));
alter table chat.teacher_application_question drop constraint if exists teacher_application_question_organization_id_key_key;
alter table chat.teacher_application_question drop constraint if exists teacher_application_question_org_audience_key_uq;
alter table chat.teacher_application_question add constraint teacher_application_question_org_audience_key_uq unique (organization_id, audience, key);

-- What one applicant was sent: a copy of the job's task at the moment of the first interview (so editing the saved task later,
-- or this applicant's own wording, never changes what others were sent), with its due date.
create table if not exists chat.hiring_application_task (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references chat.teacher_application (id) on delete cascade,
  task_id        uuid references chat.hiring_task (id) on delete set null,
  body           text not null check (length(btrim(body)) >= 1),
  edited         boolean not null default false,
  due_at         timestamptz not null,
  sent_by        uuid,
  created_at     timestamptz not null default clock_timestamp()
);
create index if not exists hiring_application_task_app_idx on chat.hiring_application_task (application_id, created_at);

-- What the applicant answered on their tracking page: text, links and uploaded files (voice, documents, images).
create table if not exists chat.hiring_task_submission (
  id                   uuid primary key default gen_random_uuid(),
  application_id       uuid not null references chat.teacher_application (id) on delete cascade,
  application_task_id  uuid not null references chat.hiring_application_task (id) on delete cascade,
  body                 text check (body is null or length(body) <= 8000),
  links                jsonb not null default '[]'::jsonb,
  file_ids             jsonb not null default '[]'::jsonb,
  late                 boolean not null default false,
  created_at           timestamptz not null default clock_timestamp()
);
create index if not exists hiring_task_submission_app_idx on chat.hiring_task_submission (application_id, created_at);

alter table chat.hiring_department       enable row level security;
alter table chat.hiring_job              enable row level security;
alter table chat.hiring_task             enable row level security;
alter table chat.hiring_application_task enable row level security;
alter table chat.hiring_task_submission  enable row level security;

drop trigger if exists hiring_job_set_updated_at on chat.hiring_job;
create trigger hiring_job_set_updated_at before update on chat.hiring_job for each row execute function chat.set_updated_at();
drop trigger if exists hiring_task_set_updated_at on chat.hiring_task;
create trigger hiring_task_set_updated_at before update on chat.hiring_task for each row execute function chat.set_updated_at();

-- ---- the teacher form's start, with the new unique key ----------------------------------------------------------------
-- Same rows and wording as 20261228110000; only the conflict target changed (audience is part of the key now).
create or replace function chat.seed_teacher_application_defaults(p_org uuid) returns void language plpgsql as $fn$
begin
  insert into chat.teacher_application_question (organization_id, audience, key, step, kind, label_ar, help_ar, options, required, locked, sort_order)
select p_org, 'teacher', q.key, q.step, q.kind, q.label_ar, q.help_ar, q.options::jsonb, q.required, q.locked, q.sort_order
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
revoke all on function chat.seed_teacher_application_defaults(uuid) from public;

-- PD-73 (account purge) must know every uuid column without a foreign key. This is the list as of 20261228200000 (PD-94)
-- plus the columns of PD-96 that name a staff member (who changed, who sent, who holds the meeting): history of the
-- application, not personal data of an account, so a purge never follows them.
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
    -- PD-96: the same for the department manager's opinion, the note and the holder of the management meeting, who
    -- changed a job or a task, and who sent a task.
    ('teacher_application', 'dept_opinion_by'), ('teacher_application', 'meeting_assignee_id'),
    ('teacher_application', 'meeting_note_by'), ('hiring_job', 'updated_by'), ('hiring_task', 'updated_by'),
    ('hiring_application_task', 'sent_by'),
    -- PD-95 (message drafts): who last edited a draft.
    ('message_draft', 'updated_by'),
    -- PD-79: a batch groups the rows of one length change; it names no account or person.
    -- PD-94: who recorded or noted an attendance line, and which payment request paid a group credit, are history of that
    -- group lesson, not personal data of an account: a purge never follows them.
    ('lesson_attendance', 'recorded_by'), ('lesson_attendance', 'noted_by'), ('lesson_group_credit', 'request_id'),
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;
