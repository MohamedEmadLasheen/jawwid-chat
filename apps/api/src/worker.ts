import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { OutboxWorker } from './communication/outbox/outbox.worker';
import { ReportDigestService } from './lessons/report-digest.service';
import { OccasionGreetingService } from './occasions/occasion-greeting.service';
import { FinanceService } from './finance/finance.service';
import { MoneyOutService } from './money-out/money-out.service';
import { StorySweeper } from './communication/stories/story-sweeper.service';
import { StoryService } from './communication/stories/story.service';
import { AnnouncementService } from './communication/announcements/announcement.service';
import { CallService } from './communication/calls/call.service';
import { SchedulingService } from './lessons/scheduling.service';
import { LifecycleService } from './lessons/lifecycle.service';
import { AvatarSyncService } from './avatars/avatar-sync.service';
import { ScheduledCallService } from './scheduled-calls/scheduled-call.service';
import { ScheduledMessageService } from './scheduled-messages/scheduled-message.service';
import { MessageDraftService } from './communication/drafts/message-draft.service';
import { NotificationService } from './communication/notifications/notification.service';
import { NotificationPipeline } from './communication/notifications/notification-pipeline.service';
import { readBuildInfo } from './infra/build-info';
import { listenForOutboxWake, OutboxPacer } from './communication/outbox/outbox-wake';
import { PaymentReminders } from './billing/payment-reminders.service';
import { StripeReconciler } from './billing/stripe-reconciler.service';
import { SupervisorCoverService } from './org/supervisor-cover.service';
import { FamilyAccessService } from './account-admin/family-access.service';
import { MentionService } from './communication/mentions/mention.service';
import { SubscriptionEffects } from './subscriptions/subscription-effects.service';
import { subscriptionLockEnforced } from './platform/subscription-lock';
import { ConversationSeatService } from './communication/seats/conversation-seat.service';
import { SupervisionCaseService } from './cases/supervision-case.service';
import { TaskService } from './tasks/task.service';
import { DepartmentRoomService } from './org/department-room.service';
import { WhiteboardService } from './whiteboards/whiteboard.service';
import { SalesLeadRetentionService } from './sales-pipeline/lead-retention.service';
import { ReportEscalationService } from './moderation/report-escalation.service';
import { ShieldService } from './contact-shield/shield.service';
import { TeacherDeletionRequestService } from './account-deletion/teacher-deletion-request.service';
import { ManagementNoticesService } from './communication/notifications/management-notices.service';
import { PrismaService } from './platform/prisma.service';
import { JsonLogger } from './infra/observability/json-logger';
import { createErrorTracker, setProcessErrorTracker, type ErrorTracker } from './infra/observability/error-tracker';
import { flushErrorTracker, installProcessErrorHandlers } from './infra/observability/process-errors';
import { safeErrorMessage } from './infra/observability/redact';
import { LessonEvents } from './lessons/lesson-events';
import { setDatabasePoolRole } from './platform/database-pool';
import { assertProductionStripeConfig } from './billing/stripe-config';

/**
 * Background worker entrypoint. Same image as the API, different command
 * (docs/infrastructure/decisions.md ADR-004), so the worker can never be
 * running a different commit than the API.
 *
 * It adds no queue of its own. AI #2's OutboxWorker already implements the
 * transactional outbox -- claiming rows with a conditional update so two
 * workers never publish the same event twice. This process only gives that
 * code a runtime: an application context, a polling loop, and a clean exit.
 *
 * Polling rather than a Redis queue is deliberate at this stage: the outbox is
 * written in the same transaction as the domain change, so the database is
 * already the source of truth for what needs publishing. Introducing BullMQ
 * here would add a second, weaker record of the same facts.
 */
const POLL_MS = Number(process.env.OUTBOX_POLL_MS ?? 1000);
const BATCH = Number(process.env.OUTBOX_BATCH_SIZE ?? 100);
const IDLE_BACKOFF_MS = Number(process.env.OUTBOX_IDLE_BACKOFF_MS ?? 5000);

/**
 * How often the story sweep runs.
 *
 * Deliberately NOT once per outbox poll: the outbox loop ticks every second and
 * the sweep is a scan over two indexed predicates that nothing is waiting on.
 * A minute is far tighter than it needs to be, because the sweep does not gate
 * access -- a story stops being readable at its expires_at whatever this value
 * is (see StorySweeper). Raising it delays bookkeeping and media purging, never
 * a revocation.
 */
const STORY_SWEEP_MS = Number(process.env.STORY_SWEEP_MS ?? 60_000);

/**
 * How often the ring-timeout sweep runs. NOT the ring timeout itself -- that is
 * `call.ring_timeout_seconds` in chat.config and has exactly one home.
 *
 * This is only how often we ask, so it bounds how LATE an expiry can be: a call
 * is expired somewhere between its deadline and its deadline plus this
 * interval. At 5 seconds against a 45-second timeout that is under 12% of
 * lateness on a state the user already experiences as "it is still ringing".
 *
 * Running it on every outbox poll instead would mean a query per second per
 * replica for a table that is almost always empty of ringing calls.
 */
const CALL_SWEEP_MS = Number(process.env.CALL_SWEEP_INTERVAL_MS ?? 5000);

/**
 * PD-11 T2: how often lessons are materialized from regular times and their
 * reminders scheduled. Both are idempotent (one lesson per slot and start, one
 * notification per rule, lesson and recipient), so every replica may run it.
 */
const LESSON_SWEEP_MS = Number(process.env.LESSON_SWEEP_MS ?? 300_000);

/**
 * PD-27: how often open instalments schedule their payment reminders. Idempotent
 * (one notification per rule, instalment and parent), so every replica may run
 * it; hourly is enough for reminders measured in days.
 */
const PAYMENT_REMINDER_SWEEP_MS = 60 * 60_000;
/** PD-67: how often the end-of-day report digest is looked at. The hour is each teacher's own; the day is once (a row). */
const REPORT_DIGEST_SWEEP_MS = Number(process.env.REPORT_DIGEST_SWEEP_MS ?? 600_000);
/**
 * PD-74: how often birthday and join-anniversary greetings are looked at. Does nothing at all while the super admin's switch
 * (chat.config occasions.greetings_enabled) is off, which is how it ships. Each greeting is once (the notification's dedupe key),
 * so every replica may run it; this bounds only how late a person's morning greeting can be.
 */
const OCCASION_SWEEP_MS = Number(process.env.OCCASION_SWEEP_MS ?? 600_000);
// PD-75: today's EGP rate. The job stores one automatic rate a day, so a check every 30 minutes retries a failed fetch without hammering.
const FX_RATE_SWEEP_MS = Number(process.env.FX_RATE_SWEEP_MS ?? 1_800_000);
// PD-75 phase 4: this month's drafts of the recurring expenses, and expenses waiting for the books. Idempotent (one draft per month).
const MONEY_OUT_SWEEP_MS = Number(process.env.MONEY_OUT_SWEEP_MS ?? 3_600_000);
/**
 * PD-27 completion: how often card attempts are reconciled with Stripe (a paid
 * checkout whose webhook never came is recorded; refunds that arrived before
 * their payment are synced). Its own loop: it waits on Stripe's network, which
 * must never delay a message. Idempotent (CheckoutService's unique keys), so
 * every replica may run it. 0 turns it off.
 */
const STRIPE_RECONCILE_MS = Number(process.env.STRIPE_RECONCILE_MS ?? 300_000);
/** PD-34: adopt legacy deliveries into the Notification Center; purge once a day. */
const NOTIFICATION_ADOPT_MS = Number(process.env.NOTIFICATION_ADOPT_MS ?? 10_000);
const NOTIFICATION_PURGE_MS = 24 * 60 * 60_000;

/**
 * PD-33: how often supervisor covers are announced (a future-dated start) and
 * returned (the window is over). NOT what ends access -- the backup link's
 * active_until does that to the second -- only how late the return line and
 * the "welcome back" push can be. Idempotent claims, so every replica may run it.
 */
/**
 * PD-72 phase 4: how often scheduled announcements that are due are fired. Exactly-once per campaign (one conditional
 * UPDATE ... FOR UPDATE SKIP LOCKED claims it; items carry dedupe keys), so every replica may run it. It bounds only how
 * late a scheduled announcement can fire; each recipient's push still goes at its own planned instant.
 */
const ANNOUNCEMENT_SCHEDULE_MS = Number(process.env.ANNOUNCEMENT_SCHEDULE_MS ?? 30_000);
const COVER_SWEEP_MS = Number(process.env.COVER_SWEEP_MS ?? 60_000);

/**
 * ADMIN-002: how often grants of family access that ran out are logged
 * ('family_access.expired'). Access already ended at ends_at -- this is the
 * record of it, so a minute is plenty.
 */
const FAMILY_ACCESS_SWEEP_MS = Number(process.env.FAMILY_ACCESS_SWEEP_MS ?? 60_000);

/**
 * PD-36: how often summonses a seat answered are closed and unanswered ones
 * expire. Nothing waits on it for access -- a summons grants none -- so a
 * minute is plenty.
 */
const MENTION_SWEEP_MS = Number(process.env.MENTION_SWEEP_MS ?? 60_000);

/**
 * PD-30: how often every child's subscription state is recomputed (an
 * instalment becomes overdue by the calendar, not by a write), its changes
 * announced and the lesson holds made to follow. The state a write changes is
 * already current -- the database recomputes it in the writer's transaction --
 * so this bounds only how late an overdue lock, a card or a hold can be.
 * Exactly-once per event (SubscriptionEffects), so every replica may run it.
 * It runs on its OWN loop, beside the outbox loop rather than inside it: a
 * sweep over every child never delays a message's delivery.
 */
const SUBSCRIPTION_SWEEP_MS = Number(process.env.SUBSCRIPTION_SWEEP_MS ?? 60_000);

/**
 * PD-32: how often wrong parent sign-up codes older than a week are purged
 * (chat.purge_parent_signup_failures). Unauthenticated requests insert them, so
 * they must not pile up; one delete statement, safe on every replica. The same
 * pass forgets a booking's location 90 days after a trial that led to no
 * subscription (PD-45, chat.purge_trial_prospect_locations).
 */
const SIGNUP_FAILURE_PURGE_MS = 6 * 60 * 60_000;

/**
 * PD-35: how often seats that no longer hold, or went idle, are ended. Access
 * never waits for it -- a seat's eligibility is re-checked on every access --
 * so this only tidies the member list and posts the line.
 */
const SEAT_SWEEP_MS = 60_000;

/** PD-35 B5: how often cases due tomorrow are announced (case.due_soon, once per due date). */
const CASE_DUE_SWEEP_MS = 10 * 60_000;

/**
 * PD-57 ENG-04: how often unresolved reports are checked against their 24 h
 * SLA (report_due_soon at 18 h, report_overdue at 24 h). Each stage is marked
 * once per report (chat.content_report_alert, rows taken FOR UPDATE SKIP
 * LOCKED), so every replica may run it; this bounds only how late an alert is.
 */
const REPORT_ESCALATION_SWEEP_MS = Number(process.env.REPORT_ESCALATION_SWEEP_MS ?? 5 * 60_000);

/**
 * PD-56 O-3: how often teachers' deletion requests are checked: the day-21 and
 * day-28 reminders (once per request and day, chat.account_deletion_reminder,
 * and once per recipient by the dedupe key), and, past the 30-day deadline,
 * the erasure. Bounds only how late either is.
 */
/**
 * Management app: how often waiting families are looked for. The thresholds (30 minutes, 2 hours) are chat.config
 * `notification.family_waiting.*`; this is only how soon after a threshold the notice goes out. Idempotent: a wait is announced once.
 */
const FAMILY_WAITING_SWEEP_MS = Number(process.env.FAMILY_WAITING_SWEEP_MS ?? 60_000);
const DELETION_REQUEST_SWEEP_MS = Number(process.env.DELETION_REQUEST_SWEEP_MS ?? 10 * 60_000);

/**
 * PD-47: how often the task sources are swept -- missing tasks raised, done
 * ones completed on re-read evidence (chat.work_task_sweep). The source
 * triggers already do both in the source's own transaction; this is the
 * guarantee, and what raises lesson reports when a lesson ends.
 */
const TASK_SWEEP_MS = 60_000;

/**
 * PD-46 §3.2: how often lesson changes made outside the lesson writer
 * (chat.lesson_change_unannounced -- weekly materialization, a raw SQL update)
 * are announced. A missed writer shows up this late, never silently.
 */
const LESSON_ANNOUNCE_SWEEP_MS = Number(process.env.LESSON_ANNOUNCE_SWEEP_MS ?? 60_000);

/**
 * PD-35 B6: how often the department rooms are healed against the structure
 * (a member deactivated, anything changed outside OrgStructureService). Access
 * never waits for it: chat.department_room_party is read live.
 */
const DEPARTMENT_ROOM_SWEEP_MS = 5 * 60_000;

/**
 * Generated avatars: how often every picture is compared with the facts it is drawn from and redrawn when they differ. The
 * hooks after a name, colour or supervisor change do this at once; this catches every writer that never heard of avatars.
 */
const AVATAR_SYNC_MS = Number(process.env.AVATAR_SYNC_MS ?? 60_000);

/**
 * PD-39 §10 4c, 4d: purge the boards past their 30 days in trash or 12 months
 * kept, and tell the Teachers Manager and the super admin 30 days before a
 * departed teacher's boards go. Days-long deadlines: hourly is plenty.
 */
const WHITEBOARD_SWEEP_MS = 60 * 60_000;
/** A scheduled call rings within this of its start time. */
const SCHEDULED_CALL_RING_MS = 15_000;
/** PD-81: a scheduled message is sent within this of its time. */
const SCHEDULED_MESSAGE_SWEEP_MS = 15_000;
/** PD-95: unsent media of deleted drafts is removed from storage this often. */
const DRAFT_MEDIA_SWEEP_MS = 60_000;

/**
 * PD-59: the Sales lead retention purge (12 months after the last meaningful activity). OFF unless
 * SALES_LEAD_RETENTION_ENABLED=true, and a dry run unless SALES_LEAD_RETENTION_DRY_RUN=false
 * (lead-retention.service.ts). Daily is plenty for a 12-month deadline.
 */
const LEAD_RETENTION_SWEEP_MS = 24 * 60 * 60_000;

/**
 * After a wake hint (outbox-wake.ts), how long to keep polling at
 * WAKE_POLL_MS before falling back to the idle backoff. The hint can arrive
 * before the enqueuing transaction commits, so one read is not enough; a short
 * window of fast reads is, and costs nothing while the system is quiet.
 */
const WAKE_WINDOW_MS = 2000;
const WAKE_POLL_MS = 50;

const build = readBuildInfo();

// The same JSON lines as the API (docs/infrastructure/monitoring.md §3), with
// service "worker", so one log pipeline parses both processes.
const logger = new JsonLogger('worker', build);

// The worker needs error tracking MORE than the API does, not less. An API
// fault surfaces as a 500 somebody sees; a worker fault is a notification that
// silently never went out, and the loop below deliberately swallows every
// subsystem error to keep the others running. Without a tracker those are a
// log line on a machine nobody is watching. Inert without SENTRY_DSN.
const errors: ErrorTracker = createErrorTracker('worker', build);
// The same tracker for the code Nest instantiates itself (the realtime gateway's filter).
setProcessErrorTracker(errors);
installProcessErrorHandlers(errors, logger);

/**
 * A subsystem failure the loop survived: logged and reported, never rethrown.
 * The log carries the error's redacted message -- a Prisma error only as its
 * class and code, because Prisma prints the arguments of the failed call --
 * and never its stack. `route` names the subsystem, a fixed label.
 */
function report(log: Logger, what: string, route: string, e: unknown): void {
  log.error(`${what} failed: ${safeErrorMessage(e)}`);
  errors.captureException(e, { component: 'worker', route });
}

async function bootstrap(): Promise<void> {
  const log = new Logger('Worker');

  // PD-56: the same production Stripe guard as the API (the worker records payments too).
  assertProductionStripeConfig();
  // Its own, smaller pool (DATABASE_WORKER_POOL_MAX): set before Nest builds PrismaService.
  setDatabasePoolRole('worker');
  // No HTTP server: this process serves no traffic and must not hold a port.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger,
  });
  const outbox = app.get(OutboxWorker);
  const stories = app.get(StorySweeper);
  const storyAudiences = app.get(StoryService);
  const announcements = app.get(AnnouncementService);
  const calls = app.get(CallService);
  const notifications = app.get(NotificationService);
  const scheduling = app.get(SchedulingService);
  const lifecycle = app.get(LifecycleService);
  const paymentReminders = app.get(PaymentReminders);
  const reportDigest = app.get(ReportDigestService);
  const occasionGreetings = app.get(OccasionGreetingService);
  const finance = app.get(FinanceService);
  const moneyOut = app.get(MoneyOutService);
  const stripeReconciler = app.get(StripeReconciler);
  const pipeline = app.get(NotificationPipeline);
  const covers = app.get(SupervisorCoverService);
  const familyAccess = app.get(FamilyAccessService);
  const mentions = app.get(MentionService);
  const scheduledCalls = app.get(ScheduledCallService);
  const scheduledMessages = app.get(ScheduledMessageService);
  const messageDrafts = app.get(MessageDraftService);
  const subscriptions = app.get(SubscriptionEffects);
  const seats = app.get(ConversationSeatService);
  const cases = app.get(SupervisionCaseService);
  const tasks = app.get(TaskService);
  const lessonEvents = app.get(LessonEvents);
  const departmentRooms = app.get(DepartmentRoomService);
  const whiteboards = app.get(WhiteboardService);
  const leadRetention = app.get(SalesLeadRetentionService);
  const reportEscalation = app.get(ReportEscalationService);
  const shield = app.get(ShieldService);
  const deletionRequests = app.get(TeacherDeletionRequestService);
  const managementNotices = app.get(ManagementNoticesService);
  const prisma = app.get(PrismaService);
  const avatars = app.get(AvatarSyncService);

  let running = true;
  let draining = false;
  let subscriptionBusy = false;
  let reconcileBusy = false;

  const stop = (signal: string) => {
    if (!running) return;
    running = false;
    log.log(`${signal} received; finishing the current batch`);
    // Deliberately does NOT kill an in-flight drain. A batch interrupted
    // mid-publish would leave rows claimed but unpublished, and at-least-once
    // delivery only holds if a claimed row is either published or released.
    const wait = setInterval(() => {
      if (!draining && !subscriptionBusy && !reconcileBusy) {
        clearInterval(wait);
        void flushErrorTracker(errors)
          .then(() => app.close())
          .then(() => process.exit(0));
      }
    }, 100);
    // Backstop, so a wedged batch cannot block the deployment forever.
    setTimeout(() => {
      log.error('grace period expired; forcing exit');
      process.exit(1);
    }, Number(process.env.SHUTDOWN_GRACE_MS ?? 15000)).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));

  log.log(
    `Jawwid Chat worker started ` +
      `[env=${build.environment} commit=${build.commit} poll=${POLL_MS}ms batch=${BATCH} ` +
      `callSweep=${CALL_SWEEP_MS}ms]`,
  );

  let nextStorySweep = 0;
  let lastSweepAt = 0;
  let nextLessonSweep = 0;
  let nextPaymentReminderSweep = 0;
  let nextReportDigestSweep = 0;
  let nextOccasionSweep = 0;
  let nextFxRateSweep = 0;
  let nextMoneyOutSweep = 0;
  let nextCoverSweep = 0;
  let nextAnnouncementSchedule = 0;
  let nextFamilyAccessSweep = 0;
  let nextMentionSweep = 0;
  let nextSignupFailurePurge = 0;
  let nextNotificationAdopt = 0;
  let nextNotificationPurge = 0;
  let nextHeldReevaluation = 0;
  let nextSeatSweep = 0;
  let nextCaseDueSweep = 0;
  let nextReportEscalationSweep = 0;
  let nextShieldRedaction = 0;
  let nextDeletionRequestSweep = 0;
  let nextFamilyWaitingSweep = 0;
  let nextTaskSweep = 0;
  let nextLessonAnnounceSweep = 0;
  let lastTaskIssues = 0;
  let nextRoomSweep = 0;
  let nextAvatarSync = 0;
  let nextWhiteboardSweep = 0;
  let nextScheduledCallRing = 0;
  let nextScheduledMessageSweep = 0;
  let nextDraftMediaSweep = 0;
  let nextLeadRetention = 0;

  // PD-30: the subscription sweep's own loop (see SUBSCRIPTION_SWEEP_MS).
  log.log(`payment lock (SUBSCRIPTION_LOCK_ENFORCED): ${subscriptionLockEnforced() ? 'ENFORCED' : 'off'}`);
  const subscriptionLoop = (async () => {
    while (running) {
      subscriptionBusy = true;
      try {
        await subscriptions.sweep();
      } catch (e) {
        report(log, 'subscription sweep', 'subscriptions.sweep', e);
      } finally {
        subscriptionBusy = false;
      }
      for (let waited = 0; running && waited < SUBSCRIPTION_SWEEP_MS; waited += 500) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  })();

  // PD-27 completion: reconciliation with Stripe, in its own loop (see STRIPE_RECONCILE_MS).
  const reconcileLoop = (async () => {
    if (!(STRIPE_RECONCILE_MS > 0)) return;
    while (running) {
      reconcileBusy = true;
      try {
        await stripeReconciler.sweep();
      } catch (e) {
        report(log, 'stripe reconcile', 'billing.stripe_reconcile', e);
      } finally {
        reconcileBusy = false;
      }
      for (let waited = 0; running && waited < STRIPE_RECONCILE_MS; waited += 500) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  })();

  // Realtime latency: a hint that a row was enqueued cuts the current sleep
  // short (OutboxPacer). Without Redis there are no hints and the loop simply
  // polls -- correctness never depends on one.
  const pacer = new OutboxPacer({
    pollMs: POLL_MS,
    idleMs: IDLE_BACKOFF_MS,
    wakePollMs: WAKE_POLL_MS,
    wakeWindowMs: WAKE_WINDOW_MS,
  });
  const closeWake = await listenForOutboxWake(() => pacer.wake()).catch((e) => {
    log.warn(`outbox wake hints unavailable, polling only: ${e instanceof Error ? e.message : 'unknown'}`);
    return null;
  });

  while (running) {
    let published = 0;
    draining = true;
    try {
      published = await outbox.drain(BATCH);
    } catch (e) {
      // Never exit on a drain failure: the row stays pending and is retried.
      // A worker that dies on one bad event stops delivering every other event.
      report(log, 'drain', 'outbox.drain', e);
    } finally {
      draining = false;
    }

    // Retire expired stories and purge media past its retention window. Inside
    // the same `draining` guard as the outbox so a shutdown finishes it, and
    // wrapped in its own try so a sweep failure can never stop event delivery --
    // the two have separate failure domains on purpose.
    if (Date.now() >= nextStorySweep) {
      draining = true;
      try {
        await stories.sweep();
        // A story's audience is resolved once, at publish; accounts created since (and any that missed one) are added here.
        await storyAudiences.topUpAllOrganizations();
      } catch (e) {
        report(log, 'story sweep', 'stories.sweep', e);
      } finally {
        draining = false;
        // Scheduled from completion rather than from the previous start, so a
        // slow sweep cannot queue up behind itself.
        nextStorySweep = Date.now() + STORY_SWEEP_MS;
      }
    }

    // Ring timeout. In the same loop rather than a timer of its own: a
    // setInterval would keep firing during a shutdown drain, and would run
    // whether or not this process still held its database connection.
    //
    // Safe on every replica at once -- the sweep claims each call with a single
    // conditional UPDATE, so concurrent workers cannot expire the same call
    // twice (CallService.expireRingingCalls). No leader election, no lock
    // service, nothing new to operate.
    if (Date.now() - lastSweepAt >= CALL_SWEEP_MS) {
      lastSweepAt = Date.now();
      try {
        await calls.expireRingingCalls();
      } catch (e) {
        // Same rule as the drain: a failed sweep is retried on the next pass.
        // The calls it did not expire are still ringing and still match.
        report(log, 'call sweep', 'calls.expireRinging', e);
      }
      // CHATSCHED-013: a call that dropped and was not rejoined within the
      // grace ends as connection_lost. Same single-statement claim, so it is
      // safe on every replica and against a rejoin racing it.
      try {
        await calls.endInterruptedCalls();
      } catch (e) {
        report(log, 'call sweep', 'calls.endInterrupted', e);
      }
      // OA-12: a call already live when a lesson window opens keeps one
      // learner -- another family's guardian is taken out of the room and off
      // the call. Removals that fail stay unwritten and are retried next pass.
      try {
        await calls.separateLessonLearners();
      } catch (e) {
        report(log, 'call sweep', 'calls.separateLessonLearners', e);
      }
    }

    // Lessons from regular times, their reminders and (hourly, inside the
    // sweep) the PD-22 daylight-saving warnings -- before dispatch, so a
    // reminder scheduled now and already due goes out on this pass.
    if (Date.now() >= nextLessonSweep) {
      draining = true;
      try {
        // Resume pauses that reached their return date first, so the materializer
        // that follows already creates their lessons.
        await lifecycle.sweep();
        await scheduling.sweep();
      } catch (e) {
        report(log, 'lesson sweep', 'lessons.sweep', e);
      } finally {
        draining = false;
        nextLessonSweep = Date.now() + LESSON_SWEEP_MS;
      }
    }

    // PD-72 phase 4: scheduled announcements that are due. Its own try: a failure never stops event delivery.
    if (Date.now() >= nextAnnouncementSchedule) {
      draining = true;
      try {
        await announcements.runDueScheduled();
      } catch (e) {
        report(log, 'announcement schedule', 'announcements.runDueScheduled', e);
      } finally {
        draining = false;
        nextAnnouncementSchedule = Date.now() + ANNOUNCEMENT_SCHEDULE_MS;
      }
    }

    // PD-33: covers that began or ended -- their lines and pushes. Before
    // dispatch, so a "welcome back" push queued now goes out on this pass.
    if (Date.now() >= nextCoverSweep) {
      draining = true;
      try {
        await covers.sweep();
      } catch (e) {
        report(log, 'cover sweep', 'org.covers', e);
      } finally {
        draining = false;
        nextCoverSweep = Date.now() + COVER_SWEEP_MS;
      }
    }

    // ADMIN-002: grants of family access that ran out -- the 'expired' log row, once each.
    if (Date.now() >= nextFamilyAccessSweep) {
      draining = true;
      try {
        await familyAccess.sweepExpired();
      } catch (e) {
        report(log, 'family access sweep', 'accounts.family_access', e);
      } finally {
        draining = false;
        nextFamilyAccessSweep = Date.now() + FAMILY_ACCESS_SWEEP_MS;
      }
    }

    // PD-36: summonses a seat answered, and those past their window. Safe on
    // every replica: each row moves by a conditional update.
    if (Date.now() >= nextMentionSweep) {
      draining = true;
      try {
        await mentions.sweep();
      } catch (e) {
        report(log, 'mention sweep', 'communication.mentions', e);
      } finally {
        draining = false;
        nextMentionSweep = Date.now() + MENTION_SWEEP_MS;
      }
    }

    // PD-27: payment reminders for open instalments (a parent added since the
    // instalment was created is reached here). Before dispatch, like lessons.
    if (Date.now() >= nextPaymentReminderSweep) {
      draining = true;
      try {
        await paymentReminders.sweep();
      } catch (e) {
        report(log, 'payment reminder sweep', 'billing.reminders', e);
      } finally {
        draining = false;
        nextPaymentReminderSweep = Date.now() + PAYMENT_REMINDER_SWEEP_MS;
      }
    }

    // PD-74: birthday and join-anniversary greetings (a no-op while the super admin's switch is off).
    if (Date.now() >= nextOccasionSweep) {
      draining = true;
      try {
        await occasionGreetings.sweep();
      } catch (e) {
        report(log, 'occasion greeting sweep', 'occasions.greeting', e);
      } finally {
        draining = false;
        nextOccasionSweep = Date.now() + OCCASION_SWEEP_MS;
      }
    }

    // PD-75: today's EGP rate, once a day, history kept (a no-op once today's automatic rate is stored).
    if (Date.now() >= nextFxRateSweep) {
      draining = true;
      try {
        const r = await finance.refreshRates();
        if (r.failures.length) log.warn(`fx rates: ${r.failures.join('; ')}`);
      } catch (e) {
        report(log, 'fx rate sweep', 'finance.fx_rates', e);
      } finally {
        draining = false;
        nextFxRateSweep = Date.now() + FX_RATE_SWEEP_MS;
      }
    }

    // PD-75 phase 4: the month's recurring-expense drafts and any expense waiting for the books.
    if (Date.now() >= nextMoneyOutSweep) {
      draining = true;
      try {
        await moneyOut.sweep();
      } catch (e) {
        report(log, 'money out sweep', 'finance.money_out', e);
      } finally {
        draining = false;
        nextMoneyOutSweep = Date.now() + MONEY_OUT_SWEEP_MS;
      }
    }

    // PD-67: each teacher's end-of-day list of unsent reports. Before dispatch, so it goes out on this pass.
    if (Date.now() >= nextReportDigestSweep) {
      draining = true;
      try {
        await reportDigest.sweep();
      } catch (e) {
        report(log, 'report digest sweep', 'lessons.report_digest', e);
      } finally {
        draining = false;
        nextReportDigestSweep = Date.now() + REPORT_DIGEST_SWEEP_MS;
      }
    }

    // PD-32: the week-old wrong sign-up codes go. PD-45: so does a booking's
    // location, 90 days after a trial that did not lead to a subscription.
    if (Date.now() >= nextSignupFailurePurge) {
      draining = true;
      try {
        await prisma.$queryRaw`SELECT chat.purge_parent_signup_failures()`;
      } catch (e) {
        report(log, 'sign-up failure purge', 'signup.purge', e);
      }
      try {
        await prisma.$queryRaw`SELECT chat.purge_trial_prospect_locations()`;
      } catch (e) {
        report(log, 'booking location purge', 'trials.location_purge', e);
      } finally {
        draining = false;
        nextSignupFailurePurge = Date.now() + SIGNUP_FAILURE_PURGE_MS;
      }
    }

    // PD-35: seats that no longer hold, or went idle, end with a visible line.
    if (Date.now() >= nextSeatSweep) {
      draining = true;
      try {
        await seats.sweep();
      } catch (e) {
        report(log, 'seat sweep', 'seats.sweep', e);
      } finally {
        draining = false;
        nextSeatSweep = Date.now() + SEAT_SWEEP_MS;
      }
    }

    // PD-35 B6: every department's room follows its department (at start, then every few minutes).
    if (Date.now() >= nextRoomSweep) {
      draining = true;
      try {
        await departmentRooms.syncAll();
      } catch (e) {
        report(log, 'department room sweep', 'rooms.sync', e);
      } finally {
        draining = false;
        nextRoomSweep = Date.now() + DEPARTMENT_ROOM_SWEEP_MS;
      }
    }

    // Generated avatars follow name, role, colour and primary supervisor.
    if (Date.now() >= nextAvatarSync) {
      draining = true;
      try {
        const r = await avatars.sync({}, true);
        if (r.written || r.failed) log.log(`avatars: ${r.written} written, ${r.failed} failed of ${r.scanned}`);
      } catch (e) {
        report(log, 'avatar sync', 'avatars.sync', e);
      } finally {
        draining = false;
        nextAvatarSync = Date.now() + AVATAR_SYNC_MS;
      }
    }

    // PD-35 B5: cases due tomorrow go to the outbox for PD-34 to deliver.
    if (Date.now() >= nextCaseDueSweep) {
      draining = true;
      try {
        await cases.sweepDueSoon();
      } catch (e) {
        report(log, 'case due-soon sweep', 'cases.due_soon', e);
      } finally {
        draining = false;
        nextCaseDueSweep = Date.now() + CASE_DUE_SWEEP_MS;
      }
    }

    // PD-57 ENG-04: reports at 18 h and 24 h unanswered, alerted once per stage.
    if (Date.now() >= nextReportEscalationSweep) {
      draining = true;
      try {
        await reportEscalation.sweep();
      } catch (e) {
        report(log, 'report escalation sweep', 'moderation.escalation', e);
      } finally {
        draining = false;
        nextReportEscalationSweep = Date.now() + REPORT_ESCALATION_SWEEP_MS;
      }
    }

    // PD-80: a rejected held message has its detected spans blanked after 90 days (once an hour is plenty).
    if (Date.now() >= nextShieldRedaction) {
      draining = true;
      try {
        await shield.redactRejected();
      } catch (e) {
        report(log, 'contact shield redaction', 'shield.redact', e);
      } finally {
        draining = false;
        nextShieldRedaction = Date.now() + 3_600_000;
      }
    }

    // Management app: a family that has waited for a reply -- its supervisor after 30 minutes, the manager after 2 hours.
    if (Date.now() >= nextFamilyWaitingSweep) {
      draining = true;
      try {
        await managementNotices.sweepFamilyWaiting();
      } catch (e) {
        report(log, 'family waiting sweep', 'notifications.family_waiting', e);
      } finally {
        draining = false;
        nextFamilyWaitingSweep = Date.now() + FAMILY_WAITING_SWEEP_MS;
      }
    }

    // PD-56 O-3: deletion requests -- reminded at days 21 and 28, erased at the deadline.
    if (Date.now() >= nextDeletionRequestSweep) {
      draining = true;
      try {
        await deletionRequests.sweep();
      } catch (e) {
        report(log, 'deletion request sweep', 'account.deletion_request', e);
      } finally {
        draining = false;
        nextDeletionRequestSweep = Date.now() + DELETION_REQUEST_SWEEP_MS;
      }
    }

    // PD-46: announce the lesson changes nobody announced (the safety net).
    if (Date.now() >= nextLessonAnnounceSweep) {
      draining = true;
      try {
        const announced = await lessonEvents.announceUnannounced();
        if (announced.lessons > 0) log.log(`lesson changes announced late (outside the writer): ${announced.lessons}`);
      } catch (e) {
        report(log, 'lesson announce sweep', 'lessons.announce', e);
      } finally {
        draining = false;
        nextLessonAnnounceSweep = Date.now() + LESSON_ANNOUNCE_SWEEP_MS;
      }
    }

    // PD-47: raise and reconcile the tasks of their sources.
    if (Date.now() >= nextTaskSweep) {
      draining = true;
      try {
        const swept = await tasks.sweep();
        if (!swept.skipped && (swept.failed > 0 || swept.issues !== lastTaskIssues)) {
          log.warn(
            `task sweep: ${swept.failed} failed, ${swept.declined} declined, ${swept.orphaned} orphaned this run; ` +
              `source issues ${lastTaskIssues} -> ${swept.issues} (chat.work_task_source_issue)`,
          );
        }
        if (!swept.skipped) lastTaskIssues = swept.issues;
      } catch (e) {
        report(log, 'task source sweep', 'tasks.sweep', e);
      }
      // PR-4: what passed its due date, announced once per due date -- even
      // when the source sweep above failed.
      try {
        await tasks.sweepOverdue();
      } catch (e) {
        report(log, 'task overdue sweep', 'tasks.overdue', e);
      } finally {
        draining = false;
        nextTaskSweep = Date.now() + TASK_SWEEP_MS;
      }
    }

    // PD-59: expired, unconverted leads lose their personal data (off unless switched on; a dry run unless told otherwise).
    if (Date.now() >= nextLeadRetention) {
      draining = true;
      try {
        const swept = await leadRetention.sweep();
        if (swept) log.log(`sales lead retention: ${swept.leadIds.length} lead(s) ${swept.dryRun ? 'would be purged (dry run)' : 'purged'}`);
      } catch (e) {
        report(log, 'sales lead retention', 'sales.lead_retention', e);
      } finally {
        draining = false;
        nextLeadRetention = Date.now() + LEAD_RETENTION_SWEEP_MS;
      }
    }

    // PD-39: boards past their trash or retention time, uploads never confirmed, and the retention notice.
    if (Date.now() >= nextWhiteboardSweep) {
      draining = true;
      try {
        const swept = await whiteboards.purgeDue();
        if (swept.failed > 0) log.warn(`whiteboard purge: ${swept.purged} purged, ${swept.failed} left for the next sweep`);
      } catch (e) {
        report(log, 'whiteboard purge', 'whiteboards.purge', e);
      }
      try {
        await whiteboards.sweepAbandonedAssets();
      } catch (e) {
        report(log, 'whiteboard upload sweep', 'whiteboards.uploads', e);
      }
      try {
        await whiteboards.retentionNotices();
      } catch (e) {
        report(log, 'whiteboard retention notice', 'whiteboards.retention', e);
      } finally {
        draining = false;
        nextWhiteboardSweep = Date.now() + WHITEBOARD_SWEEP_MS;
      }
    }

    // A scheduled call rings at its start time (it is not only a card in the chat).
    if (Date.now() >= nextScheduledCallRing) {
      try {
        await scheduledCalls.ringDue();
      } catch (e) {
        report(log, 'scheduled call ring', 'scheduledCalls.ringDue', e);
      } finally {
        nextScheduledCallRing = Date.now() + SCHEDULED_CALL_RING_MS;
      }
    }

    // PD-81: a scheduled message is sent at its time, through the ordinary send path, as its author.
    if (Date.now() >= nextScheduledMessageSweep) {
      try {
        await scheduledMessages.sendDue();
      } catch (e) {
        report(log, 'scheduled message send', 'scheduledMessages.sendDue', e);
      } finally {
        nextScheduledMessageSweep = Date.now() + SCHEDULED_MESSAGE_SWEEP_MS;
      }
    }

    // PD-95: the stored media of drafts that were deleted unsent.
    if (Date.now() >= nextDraftMediaSweep) {
      try {
        await messageDrafts.sweepMedia();
      } catch (e) {
        report(log, 'draft media sweep', 'messageDrafts.sweepMedia', e);
      } finally {
        nextDraftMediaSweep = Date.now() + DRAFT_MEDIA_SWEEP_MS;
      }
    }

    // Deliver the notifications the outbox scheduled.
    //
    // Nothing called this before, so a notification could be scheduled by the
    // engine and then sit in chat.notification forever -- the pipeline was
    // complete at both ends and disconnected in the middle. dispatchDue()
    // claims each row with a conditional update, so running it on every replica
    // at once cannot double-send.
    // PD-34 amendment: a held push follows the person's settings and zone as
    // they are now (every minute; at once when they change their settings).
    if (Date.now() >= nextHeldReevaluation) {
      try {
        await pipeline.reevaluateHeld();
      } catch (e) {
        report(log, 'held push re-evaluation', 'notifications.reevaluate', e);
      } finally {
        nextHeldReevaluation = Date.now() + 60_000;
      }
    }
    // PD-34: a deferred chat push is re-authorized against the conversation's
    // audience right before it can be sent (the dispatcher is unchanged).
    try {
      await pipeline.guardDueMessages();
    } catch (e) {
      report(log, 'notification audience guard', 'notifications.guard', e);
    }
    try {
      await notifications.dispatchDue();
    } catch (e) {
      // A row that failed to dispatch is rescheduled with backoff by the
      // service itself; a throw here must not stop the drain loop.
      report(log, 'notification dispatch', 'notifications.dispatchDue', e);
    }
    // PD-34: the Notification Center. Adopt sent legacy deliveries (calls,
    // stories, payment receipts) into entries, tell each person whose Center
    // gained a visible entry, and purge past retention. Each in its own try:
    // none of them may stop delivery.
    if (Date.now() >= nextNotificationAdopt) {
      try {
        await pipeline.adoptLegacy();
      } catch (e) {
        report(log, 'notification adoption', 'notifications.adopt', e);
      } finally {
        nextNotificationAdopt = Date.now() + NOTIFICATION_ADOPT_MS;
      }
    }
    try {
      await pipeline.announceDue();
    } catch (e) {
      report(log, 'notification announce', 'notifications.announce', e);
    }
    if (Date.now() >= nextNotificationPurge) {
      try {
        await pipeline.purge();
      } catch (e) {
        report(log, 'notification purge', 'notifications.purge', e);
      } finally {
        nextNotificationPurge = Date.now() + NOTIFICATION_PURGE_MS;
      }
    }

    if (!running) break;
    // Back off when there is nothing to do, so an idle deployment is not
    // hammering the database once a second for no reason -- unless a wake hint
    // just said a row is on its way, in which case poll fast for a moment.
    // Either sleep is cut short by the next hint.
    await pacer.pause(pacer.delayAfter(published));
  }
  await subscriptionLoop;
  await reconcileLoop;
  await closeWake?.();
}

void bootstrap().catch(async (error: unknown) => {
  // Logged through the JSON logger (message only, redacted), reported, and
  // flushed before the non-zero exit the platform needs to see.
  logger.fatal(`worker failed: ${safeErrorMessage(error)}`, 'Worker');
  errors.captureException(error, { route: 'bootstrap', component: 'worker' });
  await flushErrorTracker(errors);
  process.exit(1);
});
