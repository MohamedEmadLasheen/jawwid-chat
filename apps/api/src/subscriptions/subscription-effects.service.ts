import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Conversation, Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, SUBSCRIPTION_LOCK } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { SubscriptionLockReader } from '../platform/subscription-lock';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { NotificationService } from '../communication/notifications/notification.service';
import { LessonWriter } from '../lessons/lesson-writer';
import { ReminderService } from '../communication/notifications/reminder.service';
import { NotificationPipeline } from '../communication/notifications/notification-pipeline.service';
import { stoppedPushLearner } from '../platform/package-lock-notice';
import { lockScreenTemplate } from '../billing/lock-screen-push';
import { CardKind } from '../communication/contracts/vocab';
import { LessonService } from '../lessons/lesson.service';
import { SchedulingService } from '../lessons/scheduling.service';
import { BillingService } from '../billing/billing.service';
import { inReviewMode, reviewModeRefusal } from '../billing/review-mode';
import type { CardLanguage } from '../lessons/lesson-card';

type Tx = Prisma.TransactionClient;

/**
 * PD-30: what follows a change of a child's subscription state.
 *
 * The database records the change (chat.learner_access_event, written by
 * chat.refresh_learner_access in the writer's own transaction). This service
 * turns each event into what people see, EXACTLY ONCE: the event row is
 * claimed FOR UPDATE SKIP LOCKED, its cards are posted in the same
 * transaction, and applied_at is set there -- so two workers, or a worker and
 * the API, never announce one change twice, and a crash announces it on the
 * next pass. Events of one child are applied in order.
 *
 *   grace     the family's direct chat with its supervisor (chosen by who is
 *             in it, never a teacher): "N grace lessons left". Never the
 *             group: the teacher sees nothing financial.
 *   locked    the group: "new lessons are paused; booked lessons go ahead; the
 *             chat stays open" (no reason); the direct chat: why, and where to
 *             pay (D-3 wording, docs/product/pd030-d3-wording.md).
 *   unlocked  the group: "new lessons are back on the schedule".
 *   Each also pushes to every active parent and to the child's supervisor.
 *
 * With SUBSCRIPTION_LOCK_ENFORCED off nothing is announced (the events are
 * marked applied): the academy checks balances before any lock bites. The
 * first pass that sees it on announces the children already in grace or
 * locked (startEnforcementIfFirst).
 *
 * HOLDS. Only new lesson bookings pause (owner, 2026-11-06, D-1 of
 * docs/product/pd030-chat-stays-open-plan.md): a locked child's lessons
 * already on the calendar go ahead, and chat.learner_access.held stops the
 * materializer, so no further regular lessons appear. Unlocking clears held
 * and materializes again; a slot's existing lessons are never doubled.
 * Lessons suspended for payment before 2026-11-06 (outcome `suspended`, note
 * 'subscription') stay history: they do not hold their slot either.
 * reconcileHolds() makes held follow (locked AND enforced) -- after each
 * batch of events and on every sweep, so flipping the switch either way takes
 * effect on the next pass.
 */
@Injectable()
export class SubscriptionEffects {
  private readonly log = new Logger(SubscriptionEffects.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly lessons: LessonService,
    private readonly scheduling: SchedulingService,
    private readonly notifications: NotificationService,
    private readonly billing: BillingService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(SUBSCRIPTION_LOCK) private readonly locks: SubscriptionLockReader,
    // Lock-screen names (billing/lock-screen-push.ts). Without it every push is the generic one.
    @Optional() private readonly pipeline?: NotificationPipeline,
    // Group package lock: the reminders of a stopped child's lessons are cancelled, and made again when the group reopens.
    @Optional() private readonly reminders?: ReminderService,
  ) {}

  /** The worker's pass: recompute every child, announce what changed, make the holds follow. */
  async sweep(): Promise<{ refreshed: number; applied: number; held: number; released: number }> {
    const refreshed = await this.refreshAll();
    // The first pass that sees enforcement on announces every child already
    // in grace or locked -- and holds nothing: holds start on the next pass.
    if (await this.startEnforcementIfFirst()) return { refreshed, applied: 0, held: 0, released: 0 };
    const applied = (await this.applyEvents()) + (await this.applyPackageEvents());
    const { held, released } = await this.reconcileHolds();
    return { refreshed, applied, held, released };
  }

  /**
   * SWITCH-ON (department head, 2026-10-26). The first time any process sees
   * SUBSCRIPTION_LOCK_ENFORCED on, it records -- once, whoever wins the insert
   * -- `subscription.enforced_since` and go-live (`subscription.overdue_from`
   * = that academy day: only instalments due from then lock), marks the
   * changes recorded while it was off as applied (they are superseded), and
   * tells every family whose child is ALREADY in grace or locked: the same
   * cards and pushes a change would have sent. `subscription.announced_at`
   * then lets holds begin, from the next pass. True when this call did it.
   */
  async startEnforcementIfFirst(): Promise<boolean> {
    if (!this.locks.enforced) return false;
    const won = await this.prisma.$queryRaw<Array<{ key: string }>>`
      INSERT INTO chat.config (key, value, description)
      VALUES ('subscription.enforced_since', to_jsonb(now()::text), 'PD-30: when the payment lock was first enforced.')
      ON CONFLICT (key) DO NOTHING
      RETURNING key`;
    if (won.length === 0) return false;
    await this.prisma.$executeRaw`
      INSERT INTO chat.config (key, value, description)
      VALUES ('subscription.overdue_from', to_jsonb(chat.pd030_today()::text),
              'PD-30: instalments due on or after this day lock a group when overdue (go-live = first enforced day).')
      ON CONFLICT (key) DO NOTHING`;
    const goLive = (await this.prisma.$queryRaw<Array<{ d: string | null }>>`SELECT chat.pd030_overdue_from()::text AS d`)[0]?.d;
    this.log.warn(`PD-30 payment lock enforced for the first time; go-live for overdue instalments = ${goLive}`);
    await this.prisma.learnerAccessEvent.updateMany({ where: { appliedAt: null }, data: { appliedAt: new Date() } });
    // PD-63 stage 4: package notices recorded while it was off are superseded the same way.
    await this.prisma.$executeRaw`UPDATE chat.package_event SET applied_at = now() WHERE applied_at IS NULL AND kind <> 'two_left'`;
    await this.refreshAll();
    const current = await this.prisma.learnerAccess.findMany({
      where: { state: { in: ['grace', 'locked'] } },
      orderBy: { learnerId: 'asc' },
    });
    const pushes: Array<() => Promise<void>> = [];
    for (const a of current) {
      pushes.push(...(await this.prisma.$transaction((tx) =>
        this.announceChange(tx, `start:${a.learnerId}`, {
          learnerId: a.learnerId,
          fromState: 'open',
          toState: a.state,
          reasons: a.reasons,
          graceLeft: a.graceLeft,
          overdueInstalmentId: a.overdueInstalmentId,
          overdueDueOn: a.overdueDueOn,
        }),
      )));
    }
    await this.prisma.$executeRaw`
      INSERT INTO chat.config (key, value, description)
      VALUES ('subscription.announced_at', to_jsonb(now()::text), 'PD-30: switch-on announcements done; holds may begin.')
      ON CONFLICT (key) DO NOTHING`;
    for (const push of pushes) await push().catch((e) => this.log.error(`subscription push failed: ${(e as Error).name}`));
    return true;
  }

  /** chat.refresh_learner_access for every child, one short transaction each. */
  async refreshAll(): Promise<number> {
    const ids = await this.prisma.learner.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
    for (const { id } of ids) {
      await this.prisma.$queryRaw`SELECT chat.refresh_learner_access(${id}::uuid)`;
    }
    return ids.length;
  }

  /** Apply pending events, oldest first, each exactly once. */
  async applyEvents(max = 200): Promise<number> {
    let applied = 0;
    const pushes: Array<() => Promise<void>> = [];
    try {
      while (applied < max) {
        const result = await this.prisma.$transaction(async (tx) => {
          // The oldest pending event of a child whose earlier events are all
          // applied; one another worker holds is skipped, not waited for.
          const claimed = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT e.id::text FROM chat.learner_access_event e
             WHERE e.applied_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM chat.learner_access_event o
                                WHERE o.learner_id = e.learner_id AND o.applied_at IS NULL AND o.at < e.at)
             ORDER BY e.at
             LIMIT 1
             FOR UPDATE SKIP LOCKED`;
          if (claimed.length === 0) return null;
          const event = await tx.learnerAccessEvent.findUniqueOrThrow({ where: { id: claimed[0]!.id } });
          const after = this.locks.enforced ? await this.announceChange(tx, event.id, event) : [];
          await tx.learnerAccessEvent.update({ where: { id: event.id }, data: { appliedAt: new Date() } });
          return after;
        });
        if (result === null) break;
        // Only once its transaction committed: a rolled-back event is announced by the next pass.
        pushes.push(...result);
        applied += 1;
      }
    } finally {
      // A push is a courtesy; it never undoes the cards.
      for (const push of pushes) await push().catch((e) => this.log.error(`subscription push failed: ${(e as Error).name}`));
    }
    return applied;
  }

  /**
   * PD-63 stage 4: what follows a package closing, reopening or having one lesson left. Same contract as applyEvents: the
   * chat.package_event row is claimed FOR UPDATE SKIP LOCKED, its cards go out in the same transaction and applied_at is
   * set there, so a worker and an API request never announce one event twice and a restart announces nothing again. With
   * SUBSCRIPTION_LOCK_ENFORCED off the rows are marked applied unseen: nothing is posted or pushed.
   */
  async applyPackageEvents(max = 100): Promise<number> {
    let applied = 0;
    const pushes: Array<() => Promise<void>> = [];
    try {
      while (applied < max) {
        const result = await this.prisma.$transaction(async (tx) => {
          const claimed = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT e.id::text FROM chat.package_event e
             WHERE e.applied_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM chat.package_event o
                                WHERE o.learner_id = e.learner_id AND o.applied_at IS NULL AND o.at < e.at)
             ORDER BY e.at
             LIMIT 1
             FOR UPDATE SKIP LOCKED`;
          if (claimed.length === 0) return null;
          const rows = await tx.$queryRaw<PackageEventRow[]>`
            SELECT id::text, learner_id::text AS "learnerId", subject_id::text AS "subjectId", kind, lessons_included AS "lessonsIncluded",
                   lessons_left AS "lessonsLeft", to_char(renew_by, 'YYYY-MM-DD') AS "renewBy"
              FROM chat.package_event WHERE id = ${claimed[0]!.id}::uuid`;
          // The renewal reminder is not a payment lock: it goes out whether or not the lock is enforced.
          const after = this.locks.packageEnforced || rows[0]!.kind === 'two_left' ? await this.announcePackage(tx, rows[0]!) : [];
          await tx.$executeRaw`UPDATE chat.package_event SET applied_at = now() WHERE id = ${claimed[0]!.id}::uuid`;
          return after;
        });
        if (result === null) break;
        pushes.push(...result);
        applied += 1;
      }
    } finally {
      for (const push of pushes) await push().catch((e) => this.log.error(`package push failed: ${(e as Error).name}`));
    }
    return applied;
  }

  /** Cheap enough to run after every write request: one indexed existence probe, then the apply only when something waits. */
  async applyPackageEventsIfPending(): Promise<number> {
    const pending = await this.prisma.$queryRaw<Array<{ one: number }>>`SELECT 1 AS one FROM chat.package_event WHERE applied_at IS NULL LIMIT 1`;
    if (pending.length === 0) return 0;
    const applied = await this.applyPackageEvents();
    // A renewal also lets the materializer run again, and a closing stops it, without waiting for the sweep.
    await this.reconcileHolds();
    return applied;
  }

  private async announcePackage(tx: Tx, ev: PackageEventRow): Promise<Array<() => Promise<void>>> {
    const learner = await tx.learner.findUnique({ where: { id: ev.learnerId }, select: { id: true, name: true, familyId: true } });
    if (!learner) return [];
    const lang = await this.familyLanguage(learner.familyId);
    // PD-97: an ADDED subject's notice goes to that subject's chat and names the subject ("Adam · Arabic"), and stops only its lessons.
    const added = ev.subjectId
      ? await tx.learnerSubject.findUnique({ where: { id: ev.subjectId }, select: { id: true, conversationId: true, teacherId: true, courseId: true } })
      : null;
    const addedCourse = added ? await tx.course.findUnique({ where: { id: added.courseId }, select: { name: true } }) : null;
    // The primary subject of a student who has added subjects is named too (in a shared chat two notices of one child need telling apart);
    // a student without added subjects is named as before.
    let primaryCourseName: string | null = null;
    if (!added && (await tx.learnerSubject.count({ where: { learnerId: learner.id, endedAt: null } })) > 0) {
      const enr = await tx.learnerEnrollment.findUnique({ where: { learnerId: learner.id }, select: { course: { select: { name: true } } } });
      primaryCourseName = enr?.course?.name ?? null;
    }
    const shownName = added ? `${learner.name} · ${addedCourse?.name ?? ''}`.trim() : primaryCourseName ? `${learner.name} · ${primaryCourseName}` : learner.name;
    const subject = { learnerId: learner.id, learnerName: shownName, lessonsIncluded: ev.lessonsIncluded };
    if (ev.kind === 'two_left') return [() => this.remindRenewal(ev, learner, lang)];
    if (ev.kind === 'closed' || ev.kind === 'reopened') {
      const kind = ev.kind === 'closed' ? CardKind.PACKAGE_CLOSED : CardKind.PACKAGE_REOPENED;
      const groups = added
        ? added.conversationId ? await tx.conversation.findMany({ where: { id: added.conversationId, archivedAt: null } }) : []
        : await this.groupsOf(tx, learner.id);
      // The teacher reads the student's own group only (never a family group): the push says "only this subject" when THAT chat stays open.
      let someChatStaysOpen = false;
      for (const group of groups) {
        // PD-97 case B: a closed subject whose chat still holds an open subject does NOT lock the chat; the card must not say it does.
        const chatStaysOpen =
          ev.kind === 'closed' && (await tx.$queryRaw<Array<{ closed: boolean }>>`SELECT chat.conversation_package_closed(${group.id}::uuid) AS closed`)[0]?.closed === false;
        if (chatStaysOpen && group.type === 'student_group') someChatStaysOpen = true;
        await this.lessons.postCardInto(tx, group, null, null, kind, chatStaysOpen ? { ...subject, chatStaysOpen: true } : subject, lang);
      }
      const stoppedSubjectName = added ? (addedCourse?.name ?? null) : primaryCourseName;
      // Group package lock (owner, 2026-12-20): the parent and the teacher are told when the group locks, once per closing
      // (the event row is the memory). Nothing is pushed for a reopening: the group simply works again.
      return ev.kind === 'closed'
        ? [() => this.stopLessonReminders(learner.id, added?.id ?? null), () => this.pushPackageClosed(ev, { ...learner, name: shownName }, lang, added?.teacherId ?? null, someChatStaysOpen ? stoppedSubjectName : null, stoppedSubjectName)]
        : [() => this.resumeLessonReminders(learner.id)];
    }
    // last_lesson: the family's direct chat with its supervisor, never the group (the teacher reads that), and one push.
    const renewByLabel = ev.renewBy ? dayLabel(ev.renewBy, lang) : '';
    const direct = await this.familyDirect(tx, learner.id);
    if (direct) {
      await this.lessons.postCardInto(tx, direct, null, null, CardKind.PACKAGE_LAST_LESSON, { ...subject, renewBy: ev.renewBy, renewByLabel }, lang);
    }
    return [() => this.pushFamily(`package:${ev.id}`, learner, 'package_last_lesson', { renew_by: renewByLabel })];
  }

  /** The child's lessons still to come stop reminding everybody: the teacher must not wait for a student who will not come. */
  private async stopLessonReminders(learnerId: string, subjectId: string | null = null): Promise<void> {
    if (!this.reminders) return;
    // PD-97: a closed primary package stops the primary lessons only; a closed subject stops that subject's lessons only.
    const upcoming = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id::text FROM chat.lesson
       WHERE learner_id = ${learnerId}::uuid AND subject_id IS NOT DISTINCT FROM ${subjectId}::uuid
         AND kind IN ('regular', 'makeup') AND outcome IS NULL AND starts_at > now()`;
    for (const l of upcoming) await this.reminders.cancelForSubject(l.id);
  }

  /** The group reopened: the child's coming lessons get their reminders again (the materializer sweep makes them). */
  private async resumeLessonReminders(learnerId: string): Promise<void> {
    await LessonWriter.clearRemindersScheduled(this.prisma, learnerId);  }

  /**
   * The group locked: every active parent gets the owner's text; the child's teacher gets "{student} is stopped until renewal"
   * so they do not wait in a lesson for a student who will not come. The teacher's push ignores quiet hours (they must know before
   * the next lesson); the parent's respects them.
   */
  private async pushPackageClosed(
    ev: PackageEventRow,
    learner: { id: string; name: string; familyId: string },
    lang: CardLanguage,
    subjectTeacherId: string | null = null,
    /** Set only when the chat stays open for another subject: the subject whose lessons alone stopped. */
    stayingOpenSubject: string | null = null,
    /** Set only for a student with added subjects: the subject whose package ended (named in the parent's push). */
    subjectName: string | null = null,
  ): Promise<void> {
    const namedSubject = subjectName?.trim() ? subjectName.trim() : null;
    const parents = await this.prisma.contact.findMany({ where: { familyId: learner.familyId, isActive: true }, select: { id: true } });
    for (const p of parents) {
      await this.notifications.schedule({
        dedupeKey: `package_closed_parent:${ev.id}:${p.id}`,
        // PD-97: a student with several subjects: the push names the subject that ended (no name: today's text).
        templateKey: namedSubject ? 'package_closed_parent_subject' : 'package_closed_parent',
        eventType: 'package_closed',
        recipientId: p.id,
        locale: lang,
        priority: 'normal',
        familyId: learner.familyId,
        variables: namedSubject ? { subject: namedSubject } : {},
        scheduledAt: new Date(),
      });
    }
    const teacher = subjectTeacherId
      ? [{ id: subjectTeacherId }]
      : await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT t.id::text AS id FROM chat.learner l JOIN chat.teacher t ON t.id = l.teacher_id WHERE l.id = ${learner.id}::uuid`;
    for (const t of teacher) {
      await this.notifications.schedule({
        dedupeKey: `package_stopped_teacher:${ev.id}:${t.id}`,
        templateKey: await lockScreenTemplate(this.pipeline, t.id, 'package_stopped_teacher'),
        eventType: 'package_stopped',
        recipientId: t.id,
        locale: 'ar',
        priority: 'normal',
        respectQuietHours: false,
        familyId: learner.familyId,
        variables: { learner: stoppedPushLearner(learner.name, stayingOpenSubject, stayingOpenSubject !== null, 'ar') },
        scheduledAt: new Date(),
      });
    }
  }

  /**
   * PD-72: ONE renewal reminder to every active parent of the family, once per package (the event row is unique per package).
   * Two lessons left: the owner's text. A package already at 1 or 0 (the one-off catch-up) gets the "almost used up" text,
   * because "2 lessons left" would be false. Quiet hours defer it, never drop it; the family's language; push and Center.
   */
  private async remindRenewal(
    ev: PackageEventRow,
    learner: { id: string; name: string; familyId: string },
    lang: CardLanguage,
  ): Promise<void> {
    if (!this.pipeline) return;
    const kind = (ev.lessonsLeft ?? 2) === 2 ? 'renewal_two_left' : 'renewal_low';
    const parents = await this.prisma.contact.findMany({ where: { familyId: learner.familyId, isActive: true }, select: { id: true } });
    for (const p of parents) {
      await this.pipeline.emit({
        dedupeKey: `${kind}:${ev.id}:${p.id}`,
        ruleKey: null,
        eventType: kind,
        templateKey: kind,
        recipientId: p.id,
        locale: lang,
        channel: 'push',
        priority: 'normal',
        respectQuietHours: true,
        familyId: learner.familyId,
        subject: { type: 'package_event', id: ev.id },
        refs: { learnerId: learner.id, familyId: learner.familyId },
        variables: { child: learner.name },
        scheduledAt: new Date(),
      });
    }
  }

  /** held := locked AND enforced, for every child where that is not so yet. */
  async reconcileHolds(): Promise<{ held: number; released: number }> {
    // chat.learner_lesson_lock is the one answer to "is this child locked"
    // (PD-30 <-> PD-31 interface): the hold follows it, and the switch.
    // No hold before the switch-on announcements are out (startEnforcementIfFirst).
    const announced =
      (await this.prisma.config.findUnique({ where: { key: 'subscription.announced_at' }, select: { key: true } })) !== null;
    // Two independent switches: the payment lock (and its announcements) and the group package lock (owner, 2026-12-20).
    const payHold = this.locks.enforced && announced;
    const pkgHold = this.locks.packageEnforced;
    const toHold = payHold || pkgHold
      ? await this.prisma.$queryRaw<Array<{ learnerId: string }>>`
          SELECT learner_id::text AS "learnerId" FROM chat.learner_access
           WHERE NOT held AND ((${payHold} AND chat.learner_lesson_lock(learner_id) IS NOT NULL)
                            OR (${pkgHold} AND chat.learner_package_closed(learner_id)))`
      : [];
    const toRelease = await this.prisma.$queryRaw<Array<{ learnerId: string }>>`
      SELECT learner_id::text AS "learnerId" FROM chat.learner_access
       WHERE held AND NOT ((${payHold} AND chat.learner_lesson_lock(learner_id) IS NOT NULL)
                        OR (${pkgHold} AND chat.learner_package_closed(learner_id)))`;
    let held = 0;
    for (const { learnerId } of toHold) if (await this.hold(learnerId)) held += 1;
    let released = 0;
    for (const { learnerId } of toRelease) if (await this.release(learnerId)) released += 1;
    if (released > 0) await this.scheduling.materialize();
    return { held, released };
  }

  /**
   * A parent's "please renew" from a locked banner, for a child with nothing
   * to pay yet. At most once per child per academy day (the database's
   * unique key). The supervisor reads it in the family's direct chat and on
   * Payments > Renewal requests; the Sales department gets a push.
   */
  async requestRenewal(actorId: string, learnerId: string, subjectIdRaw?: unknown) {
    const { contact } = await this.billing.requireParent(actorId);
    // OA-12: an App Review account never writes a renewal request, an audit row,
    // a chat card or a staff task -- refused before anything is looked up.
    if (await inReviewMode(this.prisma, contact.organizationId)) throw reviewModeRefusal();
    if (!isUuid(learnerId)) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    const learner = await this.prisma.learner.findFirst({
      where: { id: learnerId.toLowerCase(), familyId: contact.familyId },
      select: { id: true, name: true, familyId: true, organizationId: true },
    });
    if (!learner) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    // PD-97: the renewal of ONE added subject; absent = the primary subject, as before.
    let subjectId: string | null = null;
    let subjectName: string | null = null;
    if (subjectIdRaw !== undefined && subjectIdRaw !== null) {
      if (!isUuid(subjectIdRaw)) throw new CommError(CommErrorCode.VALIDATION, 'subjectId: must be a uuid', 400);
      const sub = await this.prisma.learnerSubject.findFirst({ where: { id: (subjectIdRaw as string).toLowerCase(), learnerId: learner.id, endedAt: null }, select: { id: true, courseId: true } });
      if (!sub) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'subject not found');
      subjectId = sub.id;
      subjectName = (await this.prisma.course.findUnique({ where: { id: sub.courseId }, select: { name: true } }))?.name ?? null;
    }
    const created = await this.prisma.$transaction(async (tx) => {
      // No conflict target: the one-a-day rule is a constraint before PD-97's migration and an expression index after it.
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO chat.renewal_request (learner_id, organization_id, family_id, requested_by, requested_on, subject_id)
        VALUES (${learner.id}::uuid, ${learner.organizationId}::uuid, ${learner.familyId}::uuid, ${contact.id}::uuid, chat.pd030_today(), ${subjectId}::uuid)
        ON CONFLICT DO NOTHING
        RETURNING id::text`;
      if (rows.length === 0) return null;
      await this.audit.audit(tx, {
        action: 'subscription.renewal_requested',
        entity: 'learner',
        entityId: learner.id,
        after: { renewalRequestId: rows[0]!.id, contactId: contact.id, ...(subjectId ? { subjectId } : {}) },
        reason: 'a parent asked to renew',
      });
      const direct = await this.familyDirect(tx, learner.id);
      if (direct) {
        await this.lessons.postCardInto(
          tx, direct, null, null, CardKind.RENEWAL_REQUESTED,
          { learnerId: learner.id, learnerName: subjectName ? `${learner.name} · ${subjectName}` : learner.name }, await this.familyLanguage(learner.familyId),
        );
      }
      return rows[0]!.id;
    });
    if (!created) throw new CommError(CommErrorCode.SUBSCRIPTION_STATE, 'a renewal was already requested today', 409);
    // PD-47 PR-4 (owner Q-F6): no push to every Sales member. The request raises
    // its renewal task for the family's one Sales owner (else the Sales manager),
    // and that task's assignment is their notice (OutboxWorker.deliverTask).
    return { requested: true };
  }

  // ------------------------------------------------------------------

  /**
   * The cards for one change, in its transaction; the pushes it returns go out
   * after. Financial words (grace, why it is locked, where to pay) go only to
   * the family's direct chat with its supervisor; the group -- the teacher
   * reads it -- hears only "paused" / "back on".
   */
  private async announceChange(tx: Tx, dedupe: string, ev: Change): Promise<Array<() => Promise<void>>> {
    const learner = await tx.learner.findUnique({ where: { id: ev.learnerId }, select: { id: true, name: true, familyId: true } });
    if (!learner) return [];
    const lang = await this.familyLanguage(learner.familyId);
    const subject = { learnerId: learner.id, learnerName: learner.name };
    const wasLocked = ev.fromState === 'locked';
    const isLocked = ev.toState === 'locked';
    const direct = await this.familyDirect(tx, learner.id);

    if (isLocked) {
      const instalment = ev.overdueInstalmentId
        ? await tx.familyInstalment.findUnique({ where: { id: ev.overdueInstalmentId }, select: { label: true } })
        : null;
      const why = {
        ...subject,
        reasons: ev.reasons,
        ...(ev.overdueDueOn
          ? { instalmentLabel: instalment?.label ?? '', overdueSince: nextDay(ev.overdueDueOn) }
          : {}),
      };
      if (!wasLocked) {
        for (const group of await this.groupsOf(tx, learner.id)) {
          await this.lessons.postCardInto(tx, group, null, null, CardKind.LESSONS_PAUSED, subject, lang);
        }
      }
      if (direct) await this.lessons.postCardInto(tx, direct, null, null, CardKind.SUBSCRIPTION_LOCKED, why, lang);
      return [() => this.pushFamily(dedupe, learner, 'subscription_locked', { reason: reasonText(ev.reasons, lang) })];
    }
    if (wasLocked) {
      for (const group of await this.groupsOf(tx, learner.id)) {
        await this.lessons.postCardInto(tx, group, null, null, CardKind.SUBSCRIPTION_UNLOCKED, subject, lang);
      }
      return [() => this.pushFamily(dedupe, learner, 'subscription_unlocked', {})];
    }
    if (ev.toState === 'grace' && ev.graceLeft !== null && ev.graceLeft > 0) {
      if (direct) {
        await this.lessons.postCardInto(tx, direct, null, null, CardKind.SUBSCRIPTION_GRACE, { ...subject, graceLeft: ev.graceLeft }, lang);
      }
      return [() => this.pushFamily(dedupe, learner, 'subscription_grace', { grace_left: String(ev.graceLeft) })];
    }
    return [];
  }

  /** Stop the materializer for the child (D-1: lessons already booked go ahead). */
  private async hold(learnerId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ state: string; held: boolean }>>`
        SELECT state, held FROM chat.learner_access WHERE learner_id = ${learnerId}::uuid FOR UPDATE`;
      if (!rows[0] || rows[0].held || !(await holdsFor(tx, learnerId, this.locks.enforced, this.locks.packageEnforced))) return false;
      await tx.learnerAccess.update({ where: { learnerId }, data: { held: true } });
      await this.audit.audit(tx, {
        action: 'subscription.lessons_held',
        entity: 'learner',
        entityId: learnerId,
        after: { suspended: 0, materializerHeld: true },
        reason: 'locked for payment: new lessons paused, booked lessons kept (PD-30, D-1)',
      });
      return true;
    });
  }

  private async release(learnerId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ state: string; held: boolean }>>`
        SELECT state, held FROM chat.learner_access WHERE learner_id = ${learnerId}::uuid FOR UPDATE`;
      if (!rows[0] || !rows[0].held || (await holdsFor(tx, learnerId, this.locks.enforced, this.locks.packageEnforced))) return false;
      await tx.learnerAccess.update({ where: { learnerId }, data: { held: false } });
      await this.audit.audit(tx, {
        action: 'subscription.lessons_released',
        entity: 'learner',
        entityId: learnerId,
        reason: rows[0].state === 'locked' ? 'enforcement switched off (PD-30)' : 'group unlocked (PD-30)',
      });
      return true;
    });
  }

  /** The family and student groups a child is in (PD-15's family group, PD-11's student group). */
  private async groupsOf(tx: Tx, learnerId: string): Promise<Conversation[]> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT c.id::text FROM chat.conversation c
       WHERE c.archived_at IS NULL
         AND ((c.type = 'student_group' AND c.learner_id = ${learnerId}::uuid AND c.subject_id IS NULL)
           OR (c.type = 'family_group' AND EXISTS (
                 SELECT 1 FROM chat.conversation_learner cl
                  WHERE cl.conversation_id = c.id AND cl.learner_id = ${learnerId}::uuid))
           -- A family group with no child rows is about every child of its family.
           OR (c.type = 'family_group'
               AND c.family_id = (SELECT l.family_id FROM chat.learner l WHERE l.id = ${learnerId}::uuid)
               AND NOT EXISTS (SELECT 1 FROM chat.conversation_learner cl WHERE cl.conversation_id = c.id)))
       ORDER BY c.created_at`;
    if (rows.length === 0) return [];
    return tx.conversation.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'asc' } });
  }

  /**
   * PD-4: the family's direct chat with the child's CURRENT supervisor, chosen
   * by who is in it -- a parent of the family and that supervisor, and no
   * teacher -- never by "the newest direct of the family": a legacy PD-6
   * teacher<->parent direct must never receive a financial card. None when
   * the child has no supervisor or no such chat.
   */
  private async familyDirect(tx: Tx, learnerId: string): Promise<Conversation | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT c.id::text FROM chat.conversation c
        JOIN chat.learner l ON l.id = ${learnerId}::uuid AND c.family_id = l.family_id
        JOIN chat.learner_supervision ls ON ls.learner_id = l.id
       WHERE c.type = 'direct' AND c.archived_at IS NULL
         AND EXISTS (SELECT 1 FROM chat.conversation_member m
                      WHERE m.conversation_id = c.id AND m.left_at IS NULL AND m.actor_id = ls.supervisor_id)
         AND EXISTS (SELECT 1 FROM chat.conversation_member m JOIN chat.contact ct ON ct.id = m.actor_id
                      WHERE m.conversation_id = c.id AND m.left_at IS NULL AND ct.family_id = l.family_id)
         AND NOT EXISTS (SELECT 1 FROM chat.conversation_member m
                          WHERE m.conversation_id = c.id AND m.actor_kind = 'teacher')
       ORDER BY c.last_activity_at DESC
       LIMIT 1`;
    return rows[0] ? tx.conversation.findUnique({ where: { id: rows[0].id } }) : null;
  }

  private async familyLanguage(familyId: string): Promise<CardLanguage> {
    const family = await this.prisma.family.findUnique({ where: { id: familyId }, select: { language: true } });
    return family?.language === 'en' ? 'en' : 'ar';
  }

  /**
   * A push to every active parent of the family and to the child's supervisor.
   * The lock screen shows the generic text; the child's name and the reason
   * reach it only for someone who turned names on (billing/lock-screen-push.ts).
   * The delivery row keeps `templateKey` as its event type and dedupe key, and
   * its variables, for the Center entry.
   */
  private async pushFamily(
    dedupe: string,
    learner: { id: string; name: string; familyId: string },
    templateKey: string,
    variables: Record<string, string>,
  ): Promise<void> {
    const parents = await this.prisma.contact.findMany({
      where: { familyId: learner.familyId, isActive: true },
      select: { id: true },
    });
    const supervisor = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT supervisor_id::text AS id FROM chat.learner_supervision WHERE learner_id = ${learner.id}::uuid AND supervisor_id IS NOT NULL`;
    const lang = await this.familyLanguage(learner.familyId);
    for (const p of [...parents, ...supervisor]) {
      await this.notifications.schedule({
        dedupeKey: `${templateKey}:${dedupe}:${p.id}`,
        templateKey: await lockScreenTemplate(this.pipeline, p.id, templateKey),
        eventType: templateKey,
        recipientId: p.id,
        locale: lang,
        priority: 'normal',
        familyId: learner.familyId,
        variables: { learner: learner.name, ...variables },
        scheduledAt: new Date(),
      });
    }
  }

}

interface PackageEventRow {
  id: string;
  learnerId: string;
  /** PD-97: the added subject whose package closed / reopened; null for the primary subject. */
  subjectId?: string | null;
  kind: 'closed' | 'reopened' | 'last_lesson' | 'two_left';
  lessonsIncluded: number | null;
  lessonsLeft: number | null;
  renewBy: string | null;
}

/** "12 December" / "١٢ ديسمبر" in the family's language; the academy's day, so UTC of the stored date. */
function dayLabel(iso: string, lang: CardLanguage): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${iso}T00:00:00Z`));
}

function nextDay(d: Date): string {
  return new Date(d.getTime() + 86_400_000).toISOString().slice(0, 10);
}

function reasonText(reasons: string[], lang: CardLanguage): string {
  const ar = lang === 'ar';
  const parts: string[] = [];
  if (reasons.includes('balance')) parts.push(ar ? 'انتهت حصص الاشتراك' : 'the subscription\'s lessons are used up');
  if (reasons.includes('overdue')) parts.push(ar ? 'قسط متأخر' : 'an instalment is overdue');
  return parts.join(ar ? '، ' : ', ');
}

/** One change of a child's state: a recorded event, or a switch-on announcement. */
interface Change {
  learnerId: string;
  fromState: string;
  toState: string;
  reasons: string[];
  graceLeft: number | null;
  overdueInstalmentId: string | null;
  overdueDueOn: Date | null;
}

/** Whether the materializer stays held for a child: locked for payment, or (PD-63 stage 4) the package has no lessons left. */
async function holdsFor(tx: Tx, learnerId: string, pay: boolean, pkg: boolean): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ held: boolean }>>`
    SELECT ((${pay} AND chat.learner_lesson_lock(${learnerId}::uuid) IS NOT NULL)
         OR (${pkg} AND chat.learner_package_closed(${learnerId}::uuid))) AS held`;
  return rows[0]?.held === true;
}

