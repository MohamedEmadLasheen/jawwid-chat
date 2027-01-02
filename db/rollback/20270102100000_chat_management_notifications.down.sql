-- Rolls back the management notification texts and settings (20270102100000). Rows already delivered stay as history.
delete from chat.notification_template where key in (
  'family_waiting_supervisor', 'inbox.family_waiting_supervisor', 'family_waiting_manager', 'inbox.family_waiting_manager',
  'payroll_submitted', 'inbox.payroll_submitted', 'payroll_approved', 'inbox.payroll_approved', 'payroll_returned', 'inbox.payroll_returned',
  'receipt_arrived', 'inbox.receipt_arrived', 'applicant_staff', 'inbox.applicant_staff', 'applicant_teacher', 'inbox.applicant_teacher',
  'applicant_final', 'inbox.applicant_final');
delete from chat.config where key in (
  'notification.family_waiting.supervisor_minutes', 'notification.family_waiting.manager_minutes', 'notification.family_waiting.max_age_hours');
