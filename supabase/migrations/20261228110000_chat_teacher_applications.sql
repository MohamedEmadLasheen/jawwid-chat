-- =============================================================================
-- Teacher applications (PD-92)
-- =============================================================================
-- A new teacher applies on a public page (no account) and follows a private tracking page; the Teachers department
-- reviews, interviews and moves the application through the stages. Additive only; nothing existing changes.
--
-- Access is the API's owner connection only (RLS on, no policy, no grant), like chat.sticker: every read and write goes
-- through the Nest service, which decides who may. Applicant files live in the private object store under
-- `teacher-applications/<application or draft>/<uuid>`; a key is a name, never a capability.
--
-- The questions are a form the department edits. An application stores the question's label and kind next to each
-- answer (chat.teacher_application.answers), so editing or removing a question never changes an old application.
-- Forward-only. Rollback: db/rollback/20261228110000_chat_teacher_applications.down.sql.

create table if not exists chat.teacher_application_question (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  key             text not null,
  step            smallint not null check (step between 1 and 4),
  kind            text not null check (kind in ('text', 'textarea', 'number', 'choice', 'multichoice', 'yesno', 'files', 'video')),
  label_ar        text not null check (length(btrim(label_ar)) between 1 and 300),
  help_ar         text,
  options         jsonb not null default '[]'::jsonb,
  required        boolean not null default false,
  -- name, whatsapp, email and subject: always asked and always required; their kind and key never change.
  locked          boolean not null default false,
  sort_order      integer not null default 0,
  archived_at     timestamptz,
  created_at      timestamptz not null default clock_timestamp(),
  updated_at      timestamptz not null default clock_timestamp(),
  unique (organization_id, key),
  constraint teacher_application_question_locked_required check (not locked or (required and archived_at is null))
);
create index if not exists teacher_application_question_order_idx
  on chat.teacher_application_question (organization_id, step, sort_order) where archived_at is null;

-- The saved texts: one per stage, the extra paragraphs and the trial lesson instructions. Staff edit the saved text; an
-- applicant's own wording is kept on that applicant's message row and never changes this table.
create table if not exists chat.teacher_application_text (
  organization_id uuid not null references chat.organization (id),
  key             text not null,
  body_ar         text not null check (length(btrim(body_ar)) between 1 and 4000),
  updated_by      uuid,
  updated_at      timestamptz not null default clock_timestamp(),
  primary key (organization_id, key)
);

create table if not exists chat.teacher_application (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references chat.organization (id),
  -- The private tracking link's secret: 24 random bytes (192 bits), unguessable. Kept so staff can send the same link on
  -- WhatsApp; it opens only this applicant's own page.
  token               text not null unique check (length(token) >= 30),
  name                text not null,
  email               text not null,
  whatsapp            text not null,
  subject             text not null check (subject in ('quran', 'arabic', 'math', 'english', 'science')),
  country             text,
  experience_years    numeric,
  has_video           boolean not null default false,
  answers             jsonb not null default '[]'::jsonb,
  stage               text not null default 'received'
                        check (stage in ('received', 'first_interview', 'second_interview', 'training', 'probation', 'contract', 'rejected')),
  stage_entered_at    timestamptz not null default clock_timestamp(),
  interview_at        timestamptz,
  interview_time_zone text,
  meeting_link        text,
  -- the account created from the application (the planned id is fixed at submit, so a retry never makes a second teacher)
  planned_teacher_id  uuid not null default gen_random_uuid(),
  teacher_id          uuid references chat.teacher (id),
  probation_started_at timestamptz,
  contract_at         timestamptz,
  rejected_from_stage text,
  rejected_at         timestamptz,
  visible_reason      text,
  internal_reason     text,
  -- a rejection after the account existed, waiting for the manager's confirmation to switch it off
  disable_pending     boolean not null default false,
  submit_ip_hash      text,
  created_at          timestamptz not null default clock_timestamp(),
  updated_at          timestamptz not null default clock_timestamp()
);
create index if not exists teacher_application_stage_idx on chat.teacher_application (organization_id, stage, created_at desc);
create index if not exists teacher_application_email_idx on chat.teacher_application (organization_id, lower(email));
-- one open application per e-mail
create unique index if not exists teacher_application_open_email_uq
  on chat.teacher_application (organization_id, lower(email)) where stage not in ('contract', 'rejected');

create table if not exists chat.teacher_application_file (
  id             uuid primary key default gen_random_uuid(),
  organization_id uuid not null references chat.organization (id),
  -- null until the application is submitted (a draft upload)
  application_id uuid references chat.teacher_application (id) on delete cascade,
  question_key   text not null,
  kind           text not null check (kind in ('image', 'file', 'video')),
  object_key     text not null unique,
  mime_type      text not null,
  byte_size      bigint not null check (byte_size > 0),
  original_name  text,
  status         text not null default 'pending' check (status in ('pending', 'ready')),
  upload_expires_at timestamptz not null,
  created_at     timestamptz not null default clock_timestamp()
);
create index if not exists teacher_application_file_app_idx on chat.teacher_application_file (application_id);

-- Stage history, notes and edits: who and when.
create table if not exists chat.teacher_application_event (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references chat.teacher_application (id) on delete cascade,
  kind           text not null check (kind in ('submitted', 'stage', 'interview', 'note', 'account_created', 'account_disabled', 'message_edited', 'message_sent')),
  from_stage     text,
  to_stage       text,
  actor_id       uuid,
  body           text,
  created_at     timestamptz not null default clock_timestamp()
);
create index if not exists teacher_application_event_app_idx on chat.teacher_application_event (application_id, created_at);

-- The message of a stage as sent: the applicant's page shows the newest row of the current stage.
create table if not exists chat.teacher_application_message (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references chat.teacher_application (id) on delete cascade,
  stage          text not null,
  body           text not null,
  edited         boolean not null default false,
  created_by     uuid,
  emailed_at     timestamptz,
  email_failed   boolean not null default false,
  created_at     timestamptz not null default clock_timestamp()
);
create index if not exists teacher_application_message_app_idx on chat.teacher_application_message (application_id, created_at desc);

alter table chat.teacher_application_question enable row level security;
alter table chat.teacher_application_text     enable row level security;
alter table chat.teacher_application          enable row level security;
alter table chat.teacher_application_file     enable row level security;
alter table chat.teacher_application_event    enable row level security;
alter table chat.teacher_application_message  enable row level security;

drop trigger if exists teacher_application_set_updated_at on chat.teacher_application;
create trigger teacher_application_set_updated_at before update on chat.teacher_application
  for each row execute function chat.set_updated_at();
drop trigger if exists teacher_application_question_set_updated_at on chat.teacher_application_question;
create trigger teacher_application_question_set_updated_at before update on chat.teacher_application_question
  for each row execute function chat.set_updated_at();

-- The answers and stage history of a submitted application never change: the stage columns and the history rows do.
create or replace function chat.teacher_application_freeze() returns trigger language plpgsql as $$
begin
  if new.answers is distinct from old.answers or new.name is distinct from old.name
     or new.email is distinct from old.email or new.whatsapp is distinct from old.whatsapp
     or new.subject is distinct from old.subject or new.token is distinct from old.token then
    raise exception 'a submitted application''s answers do not change' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists teacher_application_freeze on chat.teacher_application;
create trigger teacher_application_freeze before update on chat.teacher_application
  for each row execute function chat.teacher_application_freeze();

-- ---- the form and the saved texts, as first shipped (the department edits them afterwards) -------------------------
-- A function so that an organization created later (a test, a new tenant) gets the same start; the API calls it when
-- an organization has no questions yet. Never overwrites: existing rows stay as the department left them.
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
select chat.seed_teacher_application_defaults(id) from chat.organization;

-- The push a new teacher's app shows when the stage changes (the text itself is on the tracking page).
insert into chat.notification_template (key, locale, version, title, body)
select v.key, v.locale, 1, v.title, v.body
  from (values
    ('teacher_application_stage', 'ar', 'جَوِّد', '{message}'),
    ('teacher_application_stage', 'en', 'Jawwid', '{message}')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

-- PD-73 (account purge) must know every uuid column without a foreign key: these four are deliberately not followed.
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
    ('lesson_length_change', 'batch_id'), ('lesson_length_rule', 'batch_id'), ('org_setting', 'updated_by')
  ) v (child, col)
$$;
