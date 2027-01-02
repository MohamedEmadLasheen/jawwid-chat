/**
 * PD-34: what each notification IS, in one typed place.
 *
 * chat.notification_rule says WHEN and HOW a delivery goes out (offset, channel,
 * quiet hours, on/off) and stays the switchboard Admin Web edits. This catalog
 * says what the Notification Center makes of it: the category it is filed under
 * (and the tab it shows in), its severity, the in-app template, the lock-screen
 * variant used for someone who turned names on, and the button it carries.
 *
 * Keyed by rule key first, then by event type for rows written without a rule
 * (payment_received, story_published...). Bump `version` when a definition's
 * meaning changes; it is stored on every item it produces.
 */
export type NotificationCategory =
  | 'lesson'
  | 'payment'
  | 'conversation'
  | 'call'
  | 'task'
  | 'announcement'
  | 'system'
  | 'marketing';

export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'lesson', 'payment', 'conversation', 'call', 'task', 'announcement', 'system', 'marketing',
];

export type NotificationSeverity = 'critical' | 'high' | 'normal' | 'low';

/** What the item's button opens. The client maps a kind to a screen; never a URL. */
export type ActionKind =
  | 'open_conversation'
  | 'view_lesson'
  | 'view_payments'
  | 'open_stories'
  | 'open_calls'
  /** PD-35 B5: an escalation case, opened in Escalations (refs.caseId). */
  | 'open_case'
  /** PD-47 PR-4: a task, opened in Tasks (refs.taskId), which re-checks who may see it. */
  | 'open_task'
  /** PD-52: a teacher's records page (refs.page: attendance | grants; refs.teacherId), which re-checks who may see it. */
  | 'open_teacher_records'
  /** PD-32 amendment: the parent's own feedback item (refs.feedbackId), read through /me/feedback. */
  | 'open_feedback'
  /** PD-57 ENG-04: a report, opened in the moderation queue (refs.reportId), which re-checks the scope. */
  | 'open_report'
  /** PD-57 ENG-04: the reporter's own My reports (refs.reportId), with the answer. */
  | 'open_my_reports'
  /** Management app: a trial lesson (the Sales trials page). */
  | 'open_trial'
  /** Management app: payroll (the Payroll tab). */
  | 'open_payroll'
  /** Management app: the payment receipts waiting for review. */
  | 'open_receipts'
  /** Management app: a teacher applicant (New teachers). */
  | 'open_applicant'
  /** Management app: a staff applicant (Hiring). */
  | 'open_hiring';

export interface CatalogEntry {
  version: number;
  category: NotificationCategory;
  /** The in-app template (chat.notification_template key). */
  inbox: string;
  /** The push template with names, for someone who turned lock-screen names on. */
  namedPush?: string;
  action?: ActionKind;
  /** Shown in the Center at all. A ringing call is over when it stops ringing. */
  listed?: boolean;
}

const BY_RULE: Readonly<Record<string, CatalogEntry>> = {
  lesson_parent_t24h: { version: 1, category: 'lesson', inbox: 'inbox.lesson_reminder_tomorrow', namedPush: 'lesson_reminder_tomorrow_named', action: 'view_lesson' },
  lesson_parent_t30m: { version: 1, category: 'lesson', inbox: 'inbox.lesson_reminder_soon', namedPush: 'lesson_reminder_soon_named', action: 'view_lesson' },
  lesson_teacher_t15m: { version: 1, category: 'lesson', inbox: 'inbox.lesson_reminder_teacher', namedPush: 'lesson_reminder_teacher_named', action: 'view_lesson' },
  lesson_clock_shift_parent: { version: 1, category: 'lesson', inbox: 'inbox.lesson_clock_shift', action: 'view_lesson' },
  payment_d7: { version: 1, category: 'payment', inbox: 'inbox.payment_reminder', namedPush: 'payment_reminder_named', action: 'view_payments' },
  payment_d3: { version: 1, category: 'payment', inbox: 'inbox.payment_reminder', namedPush: 'payment_reminder_named', action: 'view_payments' },
  payment_d0: { version: 1, category: 'payment', inbox: 'inbox.payment_reminder', namedPush: 'payment_reminder_named', action: 'view_payments' },
  payment_p3: { version: 1, category: 'payment', inbox: 'inbox.payment_reminder', namedPush: 'payment_reminder_named', action: 'view_payments' },
  payment_p7: { version: 1, category: 'payment', inbox: 'inbox.payment_reminder', namedPush: 'payment_reminder_named', action: 'view_payments' },
  new_message: { version: 1, category: 'conversation', inbox: 'inbox.new_messages', action: 'open_conversation' },
  missed_call: { version: 1, category: 'call', inbox: 'inbox.missed_call', action: 'open_calls' },
  // CHATSCHED-013: a 1:1 call ended because the connection was lost.
  // PD-72 phase 5: a trial lesson, 30 minutes before, to the salesperson who owns it (else the Sales manager). Staff, never the parent.
  trial_owner_t30m: { version: 1, category: 'lesson', inbox: 'inbox.trial_reminder_owner', namedPush: 'trial_reminder_owner_named', action: 'open_trial' },
  call_connection_lost: { version: 1, category: 'call', inbox: 'inbox.call_connection_lost', action: 'open_calls' },
  incoming_call: { version: 1, category: 'call', inbox: 'inbox.generic', listed: false },
  group_call_started: { version: 1, category: 'call', inbox: 'inbox.generic', listed: false },
  story_published: { version: 1, category: 'announcement', inbox: 'inbox.story_published', action: 'open_stories' },
  // PD-36 mentions: their own Center entry, under Conversations (PD-34 QA 2026-10-27).
  mention: { version: 1, category: 'conversation', inbox: 'inbox.mention', action: 'open_conversation' },
  mention_group: { version: 1, category: 'conversation', inbox: 'inbox.mention_group', action: 'open_conversation' },
  // PD-57 ENG-04: a report's SLA, to staff (filed under Tasks; locked: no
  // opt-out) and its answer, to the reporter. Fixed texts: never a reporter,
  // a reviewer, a subject or the report's words; ids, reason, priority, dueAt.
  report_received_staff: { version: 1, category: 'task', inbox: 'inbox.report_received_staff', action: 'open_report' },
  report_child_safety: { version: 1, category: 'task', inbox: 'inbox.report_child_safety', action: 'open_report' },
  report_due_soon: { version: 1, category: 'task', inbox: 'inbox.report_due_soon', action: 'open_report' },
  report_overdue: { version: 1, category: 'task', inbox: 'inbox.report_overdue', action: 'open_report' },
  report_answered: { version: 1, category: 'system', inbox: 'inbox.report_answered', action: 'open_my_reports' },
  // PD-56 O-3: a teacher's deletion request still open at day 21 and day 28 of
  // its 30. To staff; fixed texts that name no teacher; opens the task.
  // PD-81: the author's own scheduled message was not sent. System category (no opt-out of the reason it matters), opens the chat.
  scheduled_message_failed: { version: 1, category: 'system', inbox: 'inbox.scheduled_message_failed', action: 'open_conversation' },
  teacher_deletion_day21: { version: 1, category: 'task', inbox: 'inbox.teacher_deletion_day21', action: 'open_task' },
  teacher_deletion_day28: { version: 1, category: 'task', inbox: 'inbox.teacher_deletion_day28', action: 'open_task' },
};

const BY_EVENT: Readonly<Record<string, CatalogEntry>> = {
  message_published: BY_RULE.new_message,
  call_missed: BY_RULE.missed_call,
  call_connection_lost: BY_RULE.call_connection_lost,
  call_started: BY_RULE.incoming_call,
  group_call_started: BY_RULE.group_call_started,
  story_published: BY_RULE.story_published,
  // PD-72: a staff announcement. ALWAYS category announcement (never marketing: offers are phase 3 and need an opt-in).
  // The button is chosen per campaign (message.link.kind -> ActionKind, see announcement.service.ts); none by default.
  announcement_custom: { version: 1, category: 'announcement', inbox: 'inbox.announcement_custom' },
  // PD-74: a birthday or join-anniversary greeting from the academy (or, to staff, from its management). The recipient's own
  // 'announcement' push switch applies; no button.
  occasion_birthday: { version: 1, category: 'announcement', inbox: 'inbox.occasion_birthday' },
  occasion_anniversary: { version: 1, category: 'announcement', inbox: 'inbox.occasion_anniversary' },
  // PD-72 phase 5: what staff do with a lesson tells its family. Lock screen generic; names (and the day and time) behind sign-in
  // and for someone who turned lock-screen names on. The button opens the lesson where there is one.
  lesson_cancelled_parent: { version: 1, category: 'lesson', inbox: 'inbox.lesson_cancelled_parent', namedPush: 'lesson_cancelled_parent_named', action: 'view_lesson' },
  lesson_cancelled_teacher: { version: 1, category: 'lesson', inbox: 'inbox.lesson_cancelled_teacher', namedPush: 'lesson_cancelled_teacher_named', action: 'view_lesson' },
  teacher_leave_parent: { version: 1, category: 'lesson', inbox: 'inbox.teacher_leave_parent', namedPush: 'teacher_leave_parent_named' },
  lesson_absent_parent: { version: 1, category: 'lesson', inbox: 'inbox.lesson_absent_parent', namedPush: 'lesson_absent_parent_named', action: 'view_lesson' },
  // PD-72: one renewal reminder to the parents when a child's package has exactly 2 lessons left (renewal_low: the one-off
  // catch-up for a package already at 1 or 0). The lock screen is generic; someone who turned names on gets the named text.
  renewal_two_left: { version: 1, category: 'payment', inbox: 'inbox.renewal_two_left', namedPush: 'renewal_two_left_named' },
  renewal_low: { version: 1, category: 'payment', inbox: 'inbox.renewal_low', namedPush: 'renewal_low_named' },
  payment_received: { version: 1, category: 'payment', inbox: 'inbox.payment_received', action: 'view_payments' },
  payment_receipt_rejected: { version: 1, category: 'payment', inbox: 'inbox.payment_receipt_rejected', action: 'view_payments' },
  // PD-30 (#126) writes these without a rule; filed under payments until it moves onto the pipeline.
  subscription_grace: { version: 1, category: 'payment', inbox: 'inbox.generic', action: 'view_payments' },
  subscription_locked: { version: 1, category: 'payment', inbox: 'inbox.generic', action: 'view_payments' },
  subscription_unlocked: { version: 1, category: 'payment', inbox: 'inbox.generic', action: 'view_payments' },
  subscription_renewal_requested: { version: 1, category: 'task', inbox: 'inbox.generic' },
  // PD-63 stage 4: one lesson left; once per package.
  package_last_lesson: { version: 1, category: 'payment', inbox: 'inbox.generic', action: 'view_payments' },
  // PD-67: a teacher's end-of-day list of reports she has not sent. A count; children only on a lock screen that shows names.
  report_digest: { version: 1, category: 'task', inbox: 'inbox.generic', namedPush: 'report_digest_named' },
  // PD-35 B5: escalation cases, to their owner and the target department's manager.
  case_opened: { version: 1, category: 'task', inbox: 'inbox.case_opened', action: 'open_case' },
  case_assigned: { version: 1, category: 'task', inbox: 'inbox.case_assigned', action: 'open_case' },
  case_due_soon: { version: 1, category: 'task', inbox: 'inbox.case_due_soon', action: 'open_case' },
  // PD-57 WP-2 (roadmap §6.3): a block, to each responsible manager. Names behind
  // sign-in only (the push names nobody); refs.reportId is the case, opened with
  // the permissions the manager already has.
  block_created_manager: { version: 1, category: 'task', inbox: 'inbox.block_created_manager' },
  // PD-47 PR-4: a task, to the person who must act on it. Generic texts: never
  // the task's title, an amount, a card or a family (a lock screen is not
  // behind sign-in); the task is read in Tasks, which re-checks who may see it.
  task_assigned: { version: 1, category: 'task', inbox: 'inbox.task_assigned', action: 'open_task' },
  // PD-52 (plan §7): a complaint about a teacher, a parent's praise. Generic
  // texts: no teacher, child, family or words; the page re-checks who may see it.
  teacher_complaint_received: { version: 1, category: 'task', inbox: 'inbox.teacher_complaint_received', action: 'open_teacher_records' },
  teacher_praise_received: { version: 1, category: 'task', inbox: 'inbox.teacher_praise_received', action: 'open_teacher_records' },
  // PD-32 amendment: to the parent who filed the feedback. Under 'conversation' --
  // the academy answering them -- so the parent's own push switch for it applies.
  // Generic texts: never the teacher, the child, the parent's words or the reply.
  feedback_replied: { version: 1, category: 'conversation', inbox: 'inbox.feedback_replied', action: 'open_feedback' },
  feedback_complaint_in_review: { version: 1, category: 'conversation', inbox: 'inbox.feedback_complaint_in_review', action: 'open_feedback' },
  feedback_complaint_resolved: { version: 1, category: 'conversation', inbox: 'inbox.feedback_complaint_resolved', action: 'open_feedback' },
  feedback_complaint_closed: { version: 1, category: 'conversation', inbox: 'inbox.feedback_complaint_closed', action: 'open_feedback' },
  task_returned: { version: 1, category: 'task', inbox: 'inbox.task_returned', action: 'open_task' },
  task_out_of_scope: { version: 1, category: 'task', inbox: 'inbox.task_out_of_scope', action: 'open_task' },
  task_overdue: { version: 1, category: 'task', inbox: 'inbox.task_overdue', action: 'open_task' },
  task_overdue_decision: { version: 1, category: 'task', inbox: 'inbox.task_overdue_decision', action: 'open_task' },
  // PD-43 §3.4, §3.7: for the Teachers manager (the super admin when there is none).
  teacher_added_unsupervised: { version: 1, category: 'task', inbox: 'inbox.teacher_added_unsupervised' },
  // PD-39 §10 4c: a departed teacher's boards end their 12 months in 30 days.
  whiteboard_retention_expiring: { version: 1, category: 'task', inbox: 'inbox.whiteboard_retention_expiring' },
  teacher_duplicate_hidden: { version: 1, category: 'task', inbox: 'inbox.teacher_duplicate_hidden' },
  teacher_supervisor_left: { version: 1, category: 'task', inbox: 'inbox.teacher_supervisor_left' },
  // PD-41: the Certificates page's work items.
  certificate_requested: { version: 1, category: 'task', inbox: 'inbox.generic' },
  certificate_returned: { version: 1, category: 'task', inbox: 'inbox.generic' },
  certificate_uploaded: { version: 1, category: 'task', inbox: 'inbox.generic' },
  certificate_suggestion_decided: { version: 1, category: 'task', inbox: 'inbox.generic' },
  // PD-80: the contact shield. Fixed texts; none says what was detected.
  shield_hold_staff: { version: 1, category: 'task', inbox: 'inbox.shield_hold_staff', action: 'open_conversation' },
  shield_repeat_staff: { version: 1, category: 'task', inbox: 'inbox.shield_repeat_staff', action: 'open_conversation' },
  shield_warning: { version: 1, category: 'system', inbox: 'inbox.shield_warning' },
  shield_rejected: { version: 1, category: 'conversation', inbox: 'inbox.shield_rejected', action: 'open_conversation' },
  shield_rejected_warned: { version: 1, category: 'conversation', inbox: 'inbox.shield_rejected_warned', action: 'open_conversation' },
  // PD-57 closure plan §4: a report resolved as `warned`. A fixed Code of
  // Conduct reminder, no button: never a report, a reporter or a message.
  conduct_warning: { version: 1, category: 'system', inbox: 'inbox.conduct_warning' },
  // Management app (owner, 2027-01-02): staff notices with FIXED generic texts -- never a salary amount, a family or an applicant
  // on a lock screen (no namedPush on purpose: there is no named variant to turn on). Each opens its own place.
  family_waiting_supervisor: { version: 1, category: 'conversation', inbox: 'inbox.family_waiting_supervisor', action: 'open_conversation' },
  family_waiting_manager: { version: 1, category: 'conversation', inbox: 'inbox.family_waiting_manager', action: 'open_conversation' },
  payroll_submitted: { version: 1, category: 'task', inbox: 'inbox.payroll_submitted', action: 'open_payroll' },
  payroll_approved: { version: 1, category: 'task', inbox: 'inbox.payroll_approved', action: 'open_payroll' },
  payroll_returned: { version: 1, category: 'task', inbox: 'inbox.payroll_returned', action: 'open_payroll' },
  receipt_arrived: { version: 1, category: 'payment', inbox: 'inbox.receipt_arrived', action: 'open_receipts' },
  applicant_staff: { version: 1, category: 'task', inbox: 'inbox.applicant_staff', action: 'open_hiring' },
  applicant_teacher: { version: 1, category: 'task', inbox: 'inbox.applicant_teacher', action: 'open_applicant' },
  applicant_final: { version: 1, category: 'task', inbox: 'inbox.applicant_final', action: 'open_hiring' },
};

const FALLBACK: CatalogEntry = { version: 1, category: 'system', inbox: 'inbox.generic' };

export function catalogEntry(ruleKey: string | null | undefined, eventType: string): CatalogEntry {
  return (ruleKey ? BY_RULE[ruleKey] : undefined) ?? BY_EVENT[eventType] ?? FALLBACK;
}

/** The severity a rule's delivery priority means in the Center. */
export function severityOf(priority: string | null | undefined): NotificationSeverity {
  return priority === 'critical' || priority === 'high' || priority === 'low' ? priority : 'normal';
}

/** The Center's tabs, and which categories each one shows. */
export const INBOX_TABS = ['all', 'unread', 'action', 'lessons', 'payments', 'conversations', 'announcements'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

export const TAB_CATEGORIES: Readonly<Partial<Record<InboxTab, readonly NotificationCategory[]>>> = {
  lessons: ['lesson'],
  payments: ['payment'],
  conversations: ['conversation', 'call'],
  announcements: ['announcement', 'system', 'marketing'],
};

/**
 * PD-57 (closure plan 2026-11-06 §5, D-6 exception 3): the Notification Center
 * kinds a block NEVER suppresses, by category -- an explicit allowlist:
 *
 *   lesson   lesson reminders, schedule changes, clock shifts, cancellations
 *   payment  invoices, reminders, receipts (administrative)
 *   task     work for staff: cases, tasks, reports, block notices (administrative)
 *   system   the academy's own notices (conduct reminders, the fallback kind)
 *
 * Everything else (conversation, call, announcement, marketing) authored by a
 * person the recipient blocked is skipped. Changing this list changes what a
 * block lets through: it is tested (block-allowlist.spec.ts).
 */
export const BLOCK_EXEMPT_CATEGORIES: ReadonlySet<NotificationCategory> = new Set<NotificationCategory>(['lesson', 'payment', 'task', 'system']);

/** Would a block suppress this kind of entry (when its author is blocked)? */
export function suppressedByBlock(ruleKey: string | null | undefined, eventType: string): boolean {
  return !BLOCK_EXEMPT_CATEGORIES.has(catalogEntry(ruleKey, eventType).category);
}
