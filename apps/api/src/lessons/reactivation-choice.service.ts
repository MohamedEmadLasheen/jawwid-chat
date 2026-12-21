import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { ActorKind, LessonOutcome, TRANSFER_REASONS } from '../communication/contracts/vocab';
import { LessonService, invalid, stateError } from './lesson.service';
import { SchedulingService, hhmm, slotsField, dateOnlyField, type WeeklySlot } from './scheduling.service';
import { LifecycleService } from './lifecycle.service';

/**
 * A stopped family's account is reactivated (owner, 2026-12-20): nothing returns to the schedule by itself.
 *
 * chat.family_schedule_hold (migration 20261225220000) keeps the family's coming lessons off the schedule from the stop. While a
 * parent account is active again and the hold is still open, the family WAITS FOR A DECISION, and the primary supervisor, the
 * backup, the manager and the super admin (everyone who may change a child's regular times, `manage_enrollment`) see it:
 *
 *   continue -- the old lessons not taken go back on the schedule. Each child's weekly times are prefilled; the supervisor may
 *               keep them or change the days, the times and/or the teacher. Lessons whose day has already passed are closed
 *               as "not taken" (not deleted).
 *   new      -- a new subscription: the old lessons NOT TAKEN are deleted completely (owner's words), then the supervisor
 *               enters the new weekly times (and teacher) of each child.
 *
 * Until one of them is chosen, none of the family's coming lessons is on the schedule.
 */
@Injectable()
export class ReactivationChoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly lessons: LessonService,
    private readonly scheduling: SchedulingService,
    private readonly lifecycle: LifecycleService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** The families waiting for a decision that the caller may decide, with each child's times and the lessons not taken. */
  async waiting(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const holds = await this.prisma.$queryRaw<Array<{ id: string; familyId: string; familyName: string; hiddenFrom: Date }>>`
      SELECT h.id::text AS id, h.family_id::text AS "familyId", f.display_name AS "familyName", h.hidden_from AS "hiddenFrom"
        FROM chat.family_schedule_hold h JOIN chat.family f ON f.id = h.family_id
       WHERE h.organization_id = ${actor.organizationId}::uuid AND h.released_at IS NULL AND f.purged_at IS NULL
         AND EXISTS (SELECT 1 FROM chat.contact c JOIN chat.account a ON a.id = c.account_id
                      WHERE c.family_id = h.family_id AND c.is_active AND a.status = 'active')
       ORDER BY h.hidden_from`;
    const out = [];
    for (const h of holds) {
      const children = await this.children(actor, h.familyId, h.hiddenFrom);
      if (children === null) continue; // not the caller's to decide
      const accounts = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT c.account_id::text AS id FROM chat.contact c WHERE c.family_id = ${h.familyId}::uuid AND c.is_active AND c.account_id IS NOT NULL`;
      out.push({
        id: h.id,
        familyId: h.familyId,
        accountIds: accounts.map((a) => a.id),
        familyName: h.familyName,
        stoppedAt: h.hiddenFrom.toISOString(),
        learners: children,
      });
    }
    return { decisions: out };
  }

  /** The children of the family with their weekly times and the lessons not taken, or null when the caller may not decide for all of them. */
  private async children(actor: Actor, familyId: string, hiddenFrom: Date) {
    const learners = await this.prisma.learner.findMany({
      where: { familyId, purgedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, teacherId: true },
    });
    if (learners.length === 0) return null;
    const out = [];
    for (const l of learners) {
      try {
        await this.scheduling.learnerFor(actor, l.id, 'read_schedule', 'manage_enrollment', true);
      } catch {
        return null;
      }
      const [slots, teacher, counts] = await Promise.all([
        this.prisma.learnerScheduleSlot.findMany({ where: { learnerId: l.id, validTo: null }, orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }),
        l.teacherId ? this.prisma.teacher.findUnique({ where: { id: l.teacherId }, select: { id: true, name: true } }) : null,
        this.prisma.$queryRaw<Array<{ future: number; past: number }>>`
          SELECT count(*) FILTER (WHERE starts_at > now())::int AS future, count(*) FILTER (WHERE starts_at <= now())::int AS past
            FROM chat.lesson
           WHERE learner_id = ${l.id}::uuid AND kind <> 'trial' AND starts_at >= ${hiddenFrom}::timestamptz
             AND (outcome IS NULL OR (outcome IN ('student_apology', 'teacher_apology') AND starts_at > now()))`,
      ]);
      out.push({
        id: l.id,
        name: l.name,
        teacher,
        slots: slots.map((s) => ({ weekday: s.weekday, start: hhmm(s.startMinute), durationMinutes: s.durationMinutes })),
        untaken: { upcoming: counts[0]?.future ?? 0, past: counts[0]?.past ?? 0 },
      });
    }
    return out;
  }

  private async openHold(actor: Actor, holdId: string) {
    if (!isUuid(holdId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'decision not found');
    const [h] = await this.prisma.$queryRaw<Array<{ id: string; familyId: string; hiddenFrom: Date }>>`
      SELECT h.id::text AS id, h.family_id::text AS "familyId", h.hidden_from AS "hiddenFrom"
        FROM chat.family_schedule_hold h
       WHERE h.id = ${holdId}::uuid AND h.organization_id = ${actor.organizationId}::uuid AND h.released_at IS NULL`;
    if (!h) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'decision not found');
    const [open] = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM chat.contact c JOIN chat.account a ON a.id = c.account_id
                      WHERE c.family_id = ${h.familyId}::uuid AND c.is_active AND a.status = 'active') AS ok`;
    if (!open?.ok) throw stateError('the account is still stopped: reactivate it first');
    const children = await this.children(actor, h.familyId, h.hiddenFrom);
    if (children === null) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'decision not found');
    return { hold: h, children };
  }

  /** What the supervisor typed for each child: { learnerId, teacherId?, slots?, effectiveFrom? }. */
  private entries(body: Record<string, unknown>, children: Array<{ id: string }>, requireSlots: boolean) {
    const raw = body.learners;
    if (!Array.isArray(raw)) throw invalid('learners: a list, one per child');
    const known = new Set(children.map((c) => c.id));
    const byId = new Map<string, { teacherId: string | null; slots: WeeklySlot[] | null; effectiveFrom: string | null }>();
    for (const r of raw as Array<Record<string, unknown>>) {
      if (!r || typeof r !== 'object') throw invalid('learners: each entry is an object');
      const id = r.learnerId;
      if (typeof id !== 'string' || !known.has(id)) throw invalid('learners.learnerId: a child of this family');
      if (byId.has(id)) throw invalid('learners: a child listed twice');
      const teacherId = r.teacherId === undefined || r.teacherId === null ? null : r.teacherId;
      if (teacherId !== null && (typeof teacherId !== 'string' || !isUuid(teacherId))) throw invalid('learners.teacherId: must be a uuid');
      const emptyList = Array.isArray(r.slots) && r.slots.length === 0;
      const slots = r.slots === undefined || r.slots === null ? null : emptyList ? [] : slotsField(r.slots, true);
      const effectiveFrom = r.effectiveFrom === undefined || r.effectiveFrom === null ? null : dateOnlyField(r.effectiveFrom, 'effectiveFrom');
      byId.set(id, { teacherId, slots, effectiveFrom });
    }
    if (requireSlots) {
      for (const c of children) {
        if (!byId.has(c.id) || byId.get(c.id)!.slots === null) throw invalid('learners: every child needs its new weekly times (an empty list for a child who does not return)');
      }
    }
    return byId;
  }

  private reasonOf(body: Record<string, unknown>): string {
    const r = body.reason === undefined ? 'schedule_fit' : body.reason;
    if (typeof r !== 'string' || !TRANSFER_REASONS.has(r)) throw invalid(`reason: one of ${[...TRANSFER_REASONS].join(', ')}`);
    return r;
  }

  /** Each child's times (and teacher), set the way the regular-times screen sets them. */
  private async setTimes(
    actorId: string,
    byId: Map<string, { teacherId: string | null; slots: WeeklySlot[] | null; effectiveFrom: string | null }>,
    reason: string,
  ) {
    for (const [learnerId, e] of byId) {
      const learner = await this.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } });
      const slotBody = e.slots === null ? undefined : e.slots.map((s) => ({ weekday: s.weekday, start: hhmm(s.startMinute), durationMinutes: s.durationMinutes }));
      if (e.teacherId && e.teacherId !== learner.teacherId) {
        await this.lifecycle.transfer(actorId, learnerId, { toTeacherId: e.teacherId, reason, ...(slotBody ? { slots: slotBody } : {}) });
      } else if (e.slots !== null) {
        const actor = await this.conversations.requireActor(actorId);
        if (e.slots.length === 0) await this.scheduling.applySchedule(actor, learner, [], e.effectiveFrom, null);
        else await this.scheduling.setSchedule(actorId, learnerId, { slots: slotBody, ...(e.effectiveFrom ? { effectiveFrom: e.effectiveFrom } : {}) });
      }
    }
  }

  private async release(actor: Actor, hold: { id: string; familyId: string }, decision: 'continue' | 'new', detail: Record<string, unknown>) {
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE chat.family_schedule_hold SET released_at = now(), decision = ${decision}, decided_by = ${actor.actorId}::uuid, decided_at = now()
         WHERE id = ${hold.id}::uuid AND released_at IS NULL`;
      if (n !== 1) throw stateError('this decision was already made');
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: decision === 'continue' ? 'family.reactivation_continue' : 'family.reactivation_new_subscription',
        entity: 'family',
        entityId: hold.familyId,
        after: detail,
        reason: decision === 'continue' ? 'the old lessons not taken go back on the schedule' : 'a new subscription: the old lessons not taken are deleted',
      });
    });
  }

  /** Continue the old lessons: the ones whose day has passed are closed as not taken, the rest are shown again at the kept or changed times. */
  async continueOld(actorId: string, holdId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { hold, children } = await this.openHold(actor, holdId);
    const byId = this.entries(body ?? {}, children, false);
    const reason = this.reasonOf(body ?? {});
    // Lessons of the stopped weeks whose day has passed were never taught: they are closed as not taken (kept in the record).
    const closed = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const ids = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT l.id::text AS id FROM chat.lesson l JOIN chat.learner n ON n.id = l.learner_id
           WHERE n.family_id = ${hold.familyId}::uuid AND l.outcome IS NULL AND l.kind <> 'trial'
             AND l.starts_at >= ${hold.hiddenFrom}::timestamptz AND l.starts_at <= now()`;
        if (ids.length > 0) {
          await this.lessons.writer.updateMany(tx, 'cancelled', { id: { in: ids.map((i) => i.id) } }, {
            outcome: LessonOutcome.ADMIN_CANCELLED,
            outcomeNote: 'account reactivated: not taken',
            outcomeByKind: ActorKind.STAFF,
            outcomeBy: actor.actorId,
            outcomeAt: new Date(),
          });
        }
        return ids.length;
      }),
    );
    await this.setTimes(actorId, byId, reason);
    await this.release(actor, hold, 'continue', { closedAsNotTaken: closed, changedLearners: [...byId.keys()] });
    return { decision: 'continue', closedAsNotTaken: closed };
  }

  /** A new subscription: the old lessons not taken are deleted completely, then the new weekly times are set. */
  async startNew(actorId: string, holdId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { hold, children } = await this.openHold(actor, holdId);
    const byId = this.entries(body ?? {}, children, true);
    const reason = this.reasonOf(body ?? {});
    // The new times must be free BEFORE anything is deleted.
    for (const [learnerId, e] of byId) {
      const learner = await this.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } });
      const teacherId = e.teacherId ?? learner.teacherId;
      if (e.slots && e.slots.length > 0) {
        if (!teacherId) throw stateError('a child without a teacher needs one');
        await this.scheduling.assertFree(teacherId, learnerId, e.slots);
      }
    }
    const rows = await this.prisma.$transaction((tx) =>
      tx.$queryRaw<Array<{ r: { rows: number; tables: Record<string, number> } }>>`SELECT chat.delete_untaken_lessons(${hold.id}::uuid, true) AS r`,
    );
    const deleted = rows[0]?.r ?? { rows: 0, tables: {} };
    await this.setTimes(actorId, byId, reason);
    await this.release(actor, hold, 'new', { deleted: deleted.tables, learners: [...byId.keys()] });
    return { decision: 'new', deleted: deleted.tables.lesson ?? 0 };
  }
}
