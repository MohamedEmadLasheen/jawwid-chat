-- Management app, notifications: the texts and the two settings of the new staff notices (ManagementNotices).
--
--   * a family has waited for a reply: to the family's supervisor (and backup) after 30 minutes, to the manager after 2 hours;
--   * payroll sent -> the super admin; payroll approved or returned -> the manager of that department;
--   * a payment receipt arrived -> the family's supervisor (and backup);
--   * a staff applicant -> that department's manager; a teacher applicant -> the teachers' supervisors and manager;
--     a staff applicant ready for final acceptance -> the super admin.
--
-- Additive only: rows in chat.config and chat.notification_template, each `on conflict do nothing` / `where not exists`. No table,
-- column or function changes. The push (lock-screen) texts are fixed and generic: no salary amount, no family, no applicant name,
-- no detail of any kind (a lock screen is not behind sign-in); the Notification Center texts (behind sign-in) add only a count.
-- The sender rules (who, when, once) live in the API, not here. NEVER applied to production by an agent: the owner deploys.

insert into chat.config (key, value, scope, description) values
  ('notification.family_waiting.supervisor_minutes', '30'::jsonb, 'notification',
   'Minutes a family may wait for a reply before its supervisor (and backup) is told once. Same waiting rule as the chat list (last family message newer than the last staff message). 0 switches this stage off.'),
  ('notification.family_waiting.manager_minutes', '120'::jsonb, 'notification',
   'Minutes a family may wait for a reply before the supervisor''s department manager is told once. 0 switches this stage off.'),
  ('notification.family_waiting.max_age_hours', '24'::jsonb, 'notification',
   'A family that has waited longer than this is not announced any more (so switching the feature on does not announce every old chat at once).')
on conflict (key) do nothing;

insert into chat.notification_template (key, locale, title, body)
select v.key, v.locale, v.title, v.body
  from (values
    -- A family waits: the lock screen says only that someone waits.
    ('family_waiting_supervisor', 'ar', 'جَوِّد', 'عائلة تنتظر ردّك.'),
    ('family_waiting_supervisor', 'en', 'Jawwid', 'A family is waiting for your reply.'),
    ('inbox.family_waiting_supervisor', 'ar', 'عائلة تنتظر ردّك', 'لم يُرَدّ على إحدى عائلاتك منذ أكثر من {minutes} دقيقة. افتح المحادثة.'),
    ('inbox.family_waiting_supervisor', 'en', 'A family is waiting', 'One of your families has waited more than {minutes} minutes for a reply. Open the chat.'),
    ('family_waiting_manager', 'ar', 'جَوِّد', 'عائلة ما زالت تنتظر الرد.'),
    ('family_waiting_manager', 'en', 'Jawwid', 'A family is still waiting for a reply.'),
    ('inbox.family_waiting_manager', 'ar', 'عائلة تنتظر الرد', 'عائلة لدى أحد مشرفيك تنتظر الرد منذ أكثر من {minutes} دقيقة. افتح المحادثة.'),
    ('inbox.family_waiting_manager', 'en', 'A family is waiting', 'A family of one of your supervisors has waited more than {minutes} minutes for a reply. Open the chat.'),
    -- Payroll.
    ('payroll_submitted', 'ar', 'جَوِّد', 'مرتبات قسم بانتظار اعتمادك.'),
    ('payroll_submitted', 'en', 'Jawwid', 'A department''s payroll is waiting for your approval.'),
    ('inbox.payroll_submitted', 'ar', 'مرتبات بانتظار اعتمادك', 'أرسل مدير قسم مرتبات الشهر إليك. افتح المرتبات للمراجعة والاعتماد.'),
    ('inbox.payroll_submitted', 'en', 'Payroll waiting for you', 'A department manager sent the month''s payroll to you. Open Payroll to review and approve.'),
    ('payroll_approved', 'ar', 'جَوِّد', 'اعتُمدت مرتبات قسمك.'),
    ('payroll_approved', 'en', 'Jawwid', 'Your department''s payroll was approved.'),
    ('inbox.payroll_approved', 'ar', 'اعتُمدت المرتبات', 'اعتمد المالك مرتبات قسمك لهذا الشهر. افتح المرتبات.'),
    ('inbox.payroll_approved', 'en', 'Payroll approved', 'The owner approved your department''s payroll for the month. Open Payroll.'),
    ('payroll_returned', 'ar', 'جَوِّد', 'أُعيدت مرتبات إليك للمراجعة.'),
    ('payroll_returned', 'en', 'Jawwid', 'Payroll was returned to you for review.'),
    ('inbox.payroll_returned', 'ar', 'مرتبات أُعيدت إليك', 'أعاد المالك مرتبات إليك مع ملاحظة. افتح المرتبات وعدّل ثم أرسلها من جديد.'),
    ('inbox.payroll_returned', 'en', 'Payroll returned', 'The owner returned payroll to you with a note. Open Payroll, fix it and send it again.'),
    -- A receipt.
    ('receipt_arrived', 'ar', 'جَوِّد', 'وصل إيصال دفع من إحدى عائلاتك.'),
    ('receipt_arrived', 'en', 'Jawwid', 'A payment receipt arrived from one of your families.'),
    ('inbox.receipt_arrived', 'ar', 'إيصال دفع جديد', 'أرسلت إحدى عائلاتك إيصال تحويل. افتح المدفوعات لمراجعته.'),
    ('inbox.receipt_arrived', 'en', 'New payment receipt', 'One of your families sent a transfer receipt. Open Payments to review it.'),
    -- Applicants.
    ('applicant_staff', 'ar', 'جَوِّد', 'وصل طلب توظيف جديد لقسمك.'),
    ('applicant_staff', 'en', 'Jawwid', 'A new job application arrived for your department.'),
    ('inbox.applicant_staff', 'ar', 'طلب توظيف جديد', 'وصل طلب توظيف إلى قسمك. افتح الوظائف للمراجعة.'),
    ('inbox.applicant_staff', 'en', 'New job application', 'A job application arrived for your department. Open Hiring to review it.'),
    ('applicant_teacher', 'ar', 'جَوِّد', 'وصل طلب معلم جديد.'),
    ('applicant_teacher', 'en', 'Jawwid', 'A new teacher application arrived.'),
    ('inbox.applicant_teacher', 'ar', 'طلب معلم جديد', 'وصل طلب انضمام معلم جديد. افتح المعلمين الجدد للمراجعة.'),
    ('inbox.applicant_teacher', 'en', 'New teacher application', 'A new teacher application arrived. Open New teachers to review it.'),
    ('applicant_final', 'ar', 'جَوِّد', 'طلب موظف جاهز لقرارك النهائي.'),
    ('applicant_final', 'en', 'Jawwid', 'A job application is ready for your final decision.'),
    ('inbox.applicant_final', 'ar', 'قرار نهائي بانتظارك', 'وصل طلب توظيف إلى مرحلة القبول النهائي. افتح الوظائف للقرار.'),
    ('inbox.applicant_final', 'en', 'Final decision waiting', 'A job application reached final acceptance. Open Hiring to decide.')
  ) as v(key, locale, title, body)
 where not exists (select 1 from chat.notification_template t where t.key = v.key and t.locale = v.locale);

do $assert$
begin
  if (select count(*) from chat.notification_template where key in (
        'family_waiting_supervisor', 'inbox.family_waiting_supervisor', 'family_waiting_manager', 'inbox.family_waiting_manager',
        'payroll_submitted', 'inbox.payroll_submitted', 'payroll_approved', 'inbox.payroll_approved', 'payroll_returned', 'inbox.payroll_returned',
        'receipt_arrived', 'inbox.receipt_arrived', 'applicant_staff', 'inbox.applicant_staff', 'applicant_teacher', 'inbox.applicant_teacher',
        'applicant_final', 'inbox.applicant_final')) < 36 then
    raise exception 'management notification templates were not seeded';
  end if;
  -- A push (lock-screen) text has no placeholder: nothing variable can reach a lock screen.
  if exists (select 1 from chat.notification_template
              where key in ('family_waiting_supervisor', 'family_waiting_manager', 'payroll_submitted', 'payroll_approved', 'payroll_returned',
                            'receipt_arrived', 'applicant_staff', 'applicant_teacher', 'applicant_final')
                and (body like '%{%' or title like '%{%')) then
    raise exception 'a management push text carries a placeholder';
  end if;
end
$assert$;
