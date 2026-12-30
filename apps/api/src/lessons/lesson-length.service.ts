import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService } from '../communication/conversations/conversation.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { CommEvent } from '../communication/contracts/events';
import { CardKind, LessonKind, LessonOutcome } from '../communication/contracts/vocab';
import { positionAt } from '../billing/subscription-reads';
import { LessonService, cancelReminders, invalid, stateError, textField, type LessonWithRelations } from './lesson.service';
import { LessonRecordService } from './lesson-record.service';
import { lengthMarker } from './length-marker';

type Tx = Prisma.TransactionClient;

/** The shortest and longest a lesson may be: the weekly slot's own limits (chat.learner_schedule_slot.duration_minutes). */
export const MIN_LESSON_MINUTES = 15;
export const MAX_LESSON_MINUTES = 240;
const MAX_REASON = 1000;
/** The lessons whose length a supervisor may change: open, or closed as held / missed (the ones that count). */
const CHANGEABLE_OUTCOMES: ReadonlySet<string | null> = new Set([null, LessonOutcome.HELD, LessonOutcome.STUDENT_NO_SHOW]);
const PACKAGE_KINDS: string[] = [LessonKind.REGULAR, LessonKind.MAKEUP];

const minutesOf = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / 60_000);

/**
 * PD-79: "تغيير مدة الحصة" -- a supervisor changes how long ONE lesson is, before or after it, even after its report.
 *
 *   merge   the student's next open lesson is removed from the schedule (outcome `rescheduled`: not an absence, not an excuse,
 *           counted for nobody) and this lesson becomes the length of both and weighs 2 (chat.lesson.weight): the package loses
 *           two lessons, the report count is two, the minutes (statistics, payroll hours) are both lessons' minutes. One report.
 *   extend  the lesson gets new minutes -- this one only, or every remaining open lesson of the package. It still weighs 1.
 *   undo    puts the removed lesson back on the schedule / the original length back, by the same people.
 *
 * The balance, the statistics and the report count are SQL that sums the weight and reads ends_at - starts_at, so nothing is
 * counted here twice: this service only writes the lesson, an append-only chat.lesson_length_change row (the database's reason
 * to allow it), one card for the family and one event for Core. Payment is never touched: the supervisor handles it separately.
 *
 * Who: LESSON_ACTS.change_length -- the child's supervisor, their active backup, the managers above them. A parent or a teacher
 * has standing 'family' / 'teacher' and is refused; so is anyone who cannot see the lesson (answered as an unknown lesson).
 */
@Injectable()
export class LessonLengthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonService,
    private readonly records: LessonRecordService,
    private readonly conversations: ConversationService,
    private readonly outbox: OutboxService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** What the action may do on this lesson now -- the two options, why one is unavailable, and the change in force (if any). */
  async options(actorId: string, lessonId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.lessons.load(actor, lessonId);
    this.lessons.requireAct(actor, standing, 'change_length');
    const active = await this.liveChange(this.prisma, lesson.id);
    const minutes = minutesOf(lesson.startsAt, lesson.endsAt);
    const base = {
      lessonId: lesson.id,
      learnerId: lesson.learnerId,
      startsAt: lesson.startsAt.toISOString(),
      endsAt: lesson.endsAt.toISOString(),
      minutes,
      weight: lesson.weight,
      originalMinutes: lesson.originalMinutes,
      limits: { minMinutes: MIN_LESSON_MINUTES, maxMinutes: MAX_LESSON_MINUTES },
    };
    const refusal = this.refusalFor(lesson, active);
    if (refusal) {
      return { ...base, active: active ? this.activeDto(active) : null, merge: { available: false, refusal }, extend: { available: false, refusal } };
    }
    const next = await this.nextLesson(this.prisma, lesson);
    const place = await positionAt(this.prisma, lesson.learnerId, lesson.startsAt, lesson.subjectId ?? null);
    const mergeRefusal = !next
      ? 'no_next_lesson'
      : place && place.n + 1 > place.m
        ? 'next_outside_package'
        : null;
    const remaining = place ? await this.remainingInPackage(this.prisma, lesson, place) : null;
    return {
      ...base,
      active: null,
      merge: {
        available: mergeRefusal === null,
        ...(mergeRefusal ? { refusal: mergeRefusal } : {}),
        ...(next
          ? { next: { id: next.id, startsAt: next.startsAt.toISOString(), endsAt: next.endsAt.toISOString(), minutes: minutesOf(next.startsAt, next.endsAt) } }
          : {}),
        ...(next ? { newMinutes: minutes + minutesOf(next.startsAt, next.endsAt) } : {}),
      },
      extend: { available: true, remainingInPackage: remaining === null ? null : remaining.length },
    };
  }

  /** { mode: 'merge' } or { mode: 'extend', minutes, scope: 'this' | 'rest' }; `reason` optional (kept on the record, never on the card). */
  async change(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const mode = body.mode;
    if (mode !== 'merge' && mode !== 'extend') throw invalid('mode: merge or extend');
    const reason = textField(body, 'reason', MAX_REASON, false);
    let minutes = 0;
    let scope: 'this' | 'rest' = 'this';
    if (mode === 'extend') {
      minutes = body.minutes as number;
      if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < MIN_LESSON_MINUTES || minutes > MAX_LESSON_MINUTES) {
        throw invalid(`minutes: a whole number from ${MIN_LESSON_MINUTES} to ${MAX_LESSON_MINUTES}`);
      }
      if (body.scope !== 'this' && body.scope !== 'rest') throw invalid('scope: this or rest');
      scope = body.scope;
    }
    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.lessons.load(actor, lessonId);
    this.lessons.requireAct(actor, standing, 'change_length');
    const lang = await this.lessons.languageOf(lesson);

    const done = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        // One writer per child at a time: a move, a transfer and this queue on the same row.
        await tx.$queryRaw`SELECT id FROM chat.learner WHERE id = ${lesson.learnerId}::uuid FOR UPDATE`;
        const fresh = await tx.lesson.findUnique({ where: { id: lesson.id } });
        if (!fresh) throw stateError('this lesson changed meanwhile; open it again');
        const live = await this.liveChange(tx, lesson.id);
        const refusal = this.refusalFor({ ...lesson, ...fresh }, live);
        if (refusal) throw stateError(REFUSALS[refusal] ?? refusal);
        return mode === 'merge'
          ? this.merge(tx, actor, lesson, fresh, reason, lang)
          : this.extend(tx, actor, lesson, fresh, minutes, scope, reason, lang);
      }),
    );
    return { ...done, lesson: await this.lessons.get(actorId, lessonId, true) };
  }

  /** Undo the change in force on this lesson (or, given the lesson a merge removed, that merge): the whole action, all its lessons. */
  async undo(actorId: string, lessonId: string, body: Record<string, unknown> = {}) {
    const reason = textField(body, 'reason', MAX_REASON, false);
    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.lessons.load(actor, lessonId);
    this.lessons.requireAct(actor, standing, 'change_length');
    const lang = await this.lessons.languageOf(lesson);

    const done = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM chat.learner WHERE id = ${lesson.learnerId}::uuid FOR UPDATE`;
        const anchor = await tx.lessonLengthChange.findFirst({
          where: { undoneAt: null, OR: [{ lessonId: lesson.id }, { mergedLessonId: lesson.id }] },
        });
        if (!anchor) throw stateError('this lesson has no length change to undo');
        const rows = await tx.lessonLengthChange.findMany({ where: { batchId: anchor.batchId, undoneAt: null }, orderBy: { changedAt: 'asc' } });
        const lessonIds: string[] = [];
        let mergedLessonId: string | null = null;
        let first: { minutes: number; previousMinutes: number; weight: number; previousWeight: number } | null = null;
        for (const row of rows) {
          const target = await tx.lesson.findUniqueOrThrow({ where: { id: row.lessonId } });
          const minutes = minutesOf(target.startsAt, target.endsAt);
          // The change row is marked undone FIRST: it is the database's reason to let the lesson's end and weight move back.
          await tx.lessonLengthChange.update({ where: { id: row.id }, data: { undoneBy: actor.actorId } });
          await this.lessons.writer.update(tx, 'length', target.id, {
            endsAt: row.oldEndsAt, weight: row.oldWeight, originalMinutes: row.oldOriginalMinutes,
          });
          if (row.mergedLessonId) {
            const reopened = await this.lessons.writer.updateMany(
              tx, 'length',
              { id: row.mergedLessonId, outcome: LessonOutcome.RESCHEDULED },
              { outcome: null, outcomeNote: null, outcomeByKind: null, outcomeBy: null, outcomeAt: null, remindersScheduledAt: null },
            );
            if (reopened.length !== 1) throw stateError('the lesson that was merged cannot be put back: it changed meanwhile');
            mergedLessonId = row.mergedLessonId;
          }
          lessonIds.push(target.id);
          first ??= { minutes: minutesOf(target.startsAt, row.oldEndsAt), previousMinutes: minutes, weight: row.oldWeight, previousWeight: row.newWeight };
          await this.records.refreshReportCard(tx, target.id, actor);
        }
        // The package's still-to-come lessons stop getting the longer length.
        await tx.lessonLengthRule.updateMany({ where: { batchId: anchor.batchId, endedAt: null }, data: { endedAt: new Date(), endedReason: 'undone' } });
        const head = rows[0]!;
        const target = await tx.lesson.findUniqueOrThrow({
          where: { id: head.lessonId },
          include: { learner: { select: { id: true, name: true, familyId: true } }, teacher: { select: { id: true, name: true } } },
        });
        const f = first!;
        const subject = { ...target, learnerId: target.learnerId as string, learner: target.learner! };
        await this.lessons.postCard(
          tx, subject, actor, CardKind.LESSON_LENGTH_CHANGED,
          { ...this.lessons.cardBase(subject), action: 'undo', minutes: f.minutes, previousMinutes: f.previousMinutes, mergedLessonRestored: mergedLessonId !== null },
          lang,
        );
        await this.announce(tx, subject, rows[0]!.batchId, 'undo', lessonIds, mergedLessonId, f.weight, f.previousWeight, f.minutes, f.previousMinutes);
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'lesson.length_change_undone', entity: 'lesson', entityId: target.id,
          before: { weight: f.previousWeight, minutes: f.previousMinutes },
          after: { weight: f.weight, minutes: f.minutes, lessonIds, mergedLessonId },
          reason: reason ?? 'length change undone',
        });
        await this.refreshAccess(tx, target.learnerId as string);
        return { batchId: head.batchId, action: 'undo' as const, lessonIds, mergedLessonId };
      }),
    );
    return { ...done, lesson: await this.lessons.get(actorId, lessonId, true) };
  }

  // ------------------------------------------------------------------

  private async merge(
    tx: Tx, actor: Actor, lesson: LessonWithRelations, fresh: { startsAt: Date; endsAt: Date; weight: number; originalMinutes: number | null },
    reason: string | null, lang: 'ar' | 'en',
  ) {
    const next = await this.nextLesson(tx, lesson);
    if (!next) throw stateError(REFUSALS.no_next_lesson!);
    const place = await positionAt(tx, lesson.learnerId, lesson.startsAt, lesson.subjectId ?? null);
    if (place && place.n + 1 > place.m) throw stateError(REFUSALS.next_outside_package!);
    const waiting = await tx.apologyRequest.count({ where: { lessonId: next.id, status: 'pending' } });
    if (waiting > 0) throw stateError(REFUSALS.next_has_request!);

    const thisMinutes = minutesOf(fresh.startsAt, fresh.endsAt);
    const newEnds = new Date(fresh.startsAt.getTime() + (thisMinutes + minutesOf(next.startsAt, next.endsAt)) * 60_000);
    const batchId = randomUUID();
    await tx.lessonLengthChange.create({
      data: {
        organizationId: lesson.organizationId, batchId, lessonId: lesson.id, kind: 'merge', mergedLessonId: next.id,
        oldEndsAt: fresh.endsAt, newEndsAt: newEnds, oldWeight: fresh.weight, newWeight: 2, oldOriginalMinutes: fresh.originalMinutes,
        reason, changedBy: actor.actorId,
      },
    });
    // The next lesson leaves the schedule first (its slot no longer overlaps the longer lesson), as a replaced lesson: not an
    // absence, not an excuse, counted for nobody; the weekly materializer does not create it again.
    const removed = await this.lessons.writer.updateMany(
      tx, 'length', { id: next.id, outcome: null },
      { outcome: LessonOutcome.RESCHEDULED, outcomeNote: 'merged into the previous lesson', outcomeByKind: 'staff', outcomeBy: actor.actorId, outcomeAt: new Date() },
    );
    if (removed.length !== 1) throw stateError('the next lesson changed meanwhile; open the lesson again');
    await cancelReminders(tx, next.id);
    const updated = await this.lessons.writer.update(tx, 'length', lesson.id, { endsAt: newEnds, weight: 2 });
    await this.records.refreshReportCard(tx, lesson.id, actor);

    const subject = { ...lesson, endsAt: updated.endsAt, weight: updated.weight, originalMinutes: updated.originalMinutes, revision: updated.revision };
    const marker = lengthMarker(subject, this.placeOf(lesson, place));
    await this.lessons.postCard(
      tx, subject, actor, CardKind.LESSON_LENGTH_CHANGED,
      {
        ...this.lessons.cardBase(subject), action: 'merge', minutes: minutesOf(subject.startsAt, subject.endsAt), previousMinutes: thisMinutes,
        weight: 2, ...(marker ? { lengthMarker: marker } : {}),
      },
      lang,
    );
    await this.announce(tx, subject, batchId, 'merge', [lesson.id], next.id, 2, fresh.weight, minutesOf(subject.startsAt, subject.endsAt), thisMinutes);
    await this.audit.audit(tx, {
      actorId: actor.actorId, action: 'lesson.merged', entity: 'lesson', entityId: lesson.id,
      before: { weight: fresh.weight, endsAt: fresh.endsAt.toISOString() },
      after: { weight: 2, endsAt: newEnds.toISOString(), mergedLessonId: next.id },
      reason: reason ?? 'lesson merged with the next one',
    });
    await this.refreshAccess(tx, lesson.learnerId);
    return { batchId, action: 'merge' as const, lessonIds: [lesson.id], mergedLessonId: next.id };
  }

  private async extend(
    tx: Tx, actor: Actor, lesson: LessonWithRelations, fresh: { startsAt: Date; endsAt: Date; weight: number; originalMinutes: number | null },
    minutes: number, scope: 'this' | 'rest', reason: string | null, lang: 'ar' | 'en',
  ) {
    const current = minutesOf(fresh.startsAt, fresh.endsAt);
    let targets: Array<{ id: string; startsAt: Date; endsAt: Date; weight: number; originalMinutes: number | null }> = [{ id: lesson.id, ...fresh }];
    if (scope === 'rest') {
      const place = await positionAt(tx, lesson.learnerId, lesson.startsAt, lesson.subjectId ?? null);
      if (!place) throw stateError(REFUSALS.no_package!);
      targets = [...targets, ...(await this.remainingInPackage(tx, lesson, place))];
    }
    const batchId = randomUUID();
    const changed: string[] = [];
    for (const t of targets) {
      const was = minutesOf(t.startsAt, t.endsAt);
      if (was === minutes) continue;
      const newEnds = new Date(t.startsAt.getTime() + minutes * 60_000);
      const original = t.originalMinutes ?? was;
      await tx.lessonLengthChange.create({
        data: {
          organizationId: lesson.organizationId, batchId, lessonId: t.id, kind: 'extend', scope,
          oldEndsAt: t.endsAt, newEndsAt: newEnds, oldWeight: t.weight, newWeight: t.weight, oldOriginalMinutes: t.originalMinutes,
          reason, changedBy: actor.actorId,
        },
      });
      await this.lessons.writer.update(tx, 'length', t.id, { endsAt: newEnds, originalMinutes: original === minutes ? null : original });
      await this.records.refreshReportCard(tx, t.id, actor);
      changed.push(t.id);
    }
    if (changed.length === 0) throw stateError(REFUSALS.same_length!);
    if (scope === 'rest') await this.keepForFutureLessons(tx, actor, lesson, targets, batchId, minutes);

    const updated = await tx.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    const subject = { ...lesson, endsAt: updated.endsAt, weight: updated.weight, originalMinutes: updated.originalMinutes, revision: updated.revision };
    const marker = lengthMarker(subject);
    await this.lessons.postCard(
      tx, subject, actor, CardKind.LESSON_LENGTH_CHANGED,
      {
        ...this.lessons.cardBase(subject), action: 'extend', scope, lessons: changed.length, minutes, previousMinutes: current,
        weight: 1, ...(marker ? { lengthMarker: marker } : {}),
      },
      lang,
    );
    await this.announce(tx, subject, batchId, 'extend', changed, null, 1, 1, minutes, current);
    await this.audit.audit(tx, {
      actorId: actor.actorId, action: 'lesson.length_extended', entity: 'lesson', entityId: lesson.id,
      before: { minutes: current }, after: { minutes, scope, lessonIds: changed },
      reason: reason ?? 'lesson length changed',
    });
    // The balance does not move (weight stays 1) but the access state is cheap to keep honest.
    await this.refreshAccess(tx, lesson.learnerId);
    return { batchId, action: 'extend' as const, lessonIds: changed, mergedLessonId: null };
  }

  /**
   * "All the remaining lessons" also covers the lessons the weekly job creates later, until the package ends: the package holds
   * `place.m - place.n` more lessons after this one, the existing ones are done above, the rest are kept as a rule that
   * chat.materialize_lessons applies (and records in this batch, so one undo restores them). A newer rule replaces an older one.
   */
  private async keepForFutureLessons(
    tx: Tx, actor: Actor, lesson: LessonWithRelations, targets: Array<{ startsAt: Date }>, batchId: string, minutes: number,
  ) {
    const place = await positionAt(tx, lesson.learnerId, lesson.startsAt, lesson.subjectId ?? null);
    if (!place) return;
    const left = Math.max(0, place.m - place.n) - (targets.length - 1);
    if (left <= 0) return;
    await tx.lessonLengthRule.updateMany({ where: { learnerId: lesson.learnerId, endedAt: null }, data: { endedAt: new Date(), endedReason: 'replaced' } });
    await tx.lessonLengthRule.create({
      data: {
        organizationId: lesson.organizationId, batchId, learnerId: lesson.learnerId, minutes, lessonsLeft: left,
        fromStartsAt: new Date(Math.max(...targets.map((t) => t.startsAt.getTime()))), changedBy: actor.actorId,
      },
    });
  }

  /** The lesson's own place: the number of its first package lesson, from its report if it has one, else where the package stands. */
  private placeOf(lesson: LessonWithRelations, place: { n: number; m: number } | null) {
    if (lesson.report && lesson.report.lessonNumber !== null) return { n: lesson.report.lessonNumber, m: lesson.report.lessonTotal };
    return place;
  }

  private refusalFor(lesson: { kind: string; outcome: string | null; weight: number }, live: unknown): keyof typeof REFUSALS | null {
    if (live) return 'already_changed';
    if (!PACKAGE_KINDS.includes(lesson.kind)) return 'not_a_package_lesson';
    if (!CHANGEABLE_OUTCOMES.has(lesson.outcome)) return 'not_changeable';
    return null;
  }

  /** The student's next scheduled lesson: the first open, upcoming regular or make-up lesson after this one. */
  private async nextLesson(db: Pick<Tx, 'lesson'>, lesson: { id: string; learnerId: string; startsAt: Date }) {
    return db.lesson.findFirst({
      where: {
        learnerId: lesson.learnerId, kind: { in: PACKAGE_KINDS }, outcome: null,
        startsAt: { gt: new Date(Math.max(lesson.startsAt.getTime(), Date.now())) },
        id: { not: lesson.id },
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  /** The open lessons after this one that are still inside the package (no length change in force on them). */
  private async remainingInPackage(db: Pick<Tx, 'lesson'>, lesson: { id: string; learnerId: string; startsAt: Date }, place: { n: number; m: number }) {
    const room = Math.max(0, place.m - place.n);
    if (room === 0) return [];
    return db.lesson.findMany({
      where: {
        learnerId: lesson.learnerId, kind: { in: PACKAGE_KINDS }, outcome: null, startsAt: { gt: lesson.startsAt },
        lengthChanges: { none: { undoneAt: null } }, mergedInto: { none: { undoneAt: null } },
      },
      orderBy: { startsAt: 'asc' },
      take: room,
      select: { id: true, startsAt: true, endsAt: true, weight: true, originalMinutes: true },
    });
  }

  private liveChange(db: Pick<Tx, 'lessonLengthChange'>, lessonId: string) {
    return db.lessonLengthChange.findFirst({ where: { lessonId, undoneAt: null } });
  }

  private activeDto(c: { batchId: string; kind: string; scope: string | null; mergedLessonId: string | null; changedAt: Date; changedBy: string }) {
    return {
      batchId: c.batchId, kind: c.kind, scope: c.scope, mergedLessonId: c.mergedLessonId,
      changedAt: c.changedAt.toISOString(), changedBy: c.changedBy,
    };
  }

  /** Core holds the package: it hears the change in the same transaction (an event with no row, or a row with no event, cannot happen). */
  private async announce(
    tx: Tx, lesson: { id: string; learnerId: string | null; teacherId: string; startsAt: Date }, batchId: string,
    action: 'merge' | 'extend' | 'undo', lessonIds: string[], mergedLessonId: string | null,
    weight: number, previousWeight: number, minutes: number, previousMinutes: number,
  ) {
    const [r] = await tx.$queryRaw<Array<{ counts: boolean }>>`
      SELECT chat.lesson_counts(l) AS counts FROM chat.lesson l WHERE l.id = ${lesson.id}::uuid`;
    await this.outbox.enqueue(tx, CommEvent.LESSON_LENGTH_CHANGED, {
      lessonId: lesson.id, learnerId: lesson.learnerId as string, teacherId: lesson.teacherId, batchId, action, lessonIds, mergedLessonId,
      weight, previousWeight, minutes, previousMinutes, counts: r?.counts === true, startsAt: lesson.startsAt.toISOString(),
    });
  }

  /** The balance and the lock state follow the weight: recomputed in the writer's own transaction, as every lesson writer does. */
  private async refreshAccess(tx: Tx, learnerId: string) {
    await tx.$queryRaw`SELECT chat.refresh_learner_access(${learnerId}::uuid)`;
  }
}

/** Why an action is refused, in words a supervisor reads (the Admin Web maps the code to Arabic). */
const REFUSALS: Record<string, string> = {
  already_changed: 'this lesson already has a length change: undo it first',
  not_a_package_lesson: 'only a student\'s regular or make-up lesson changes length',
  not_changeable: 'a cancelled, excused, moved or paused lesson does not change length',
  no_next_lesson: 'the student has no next scheduled lesson to merge with',
  next_outside_package: 'the next lesson is not in the same package',
  next_has_request: 'the next lesson has an apology request waiting: decide it first',
  no_package: 'the student has no package to apply this to',
  same_length: 'the lesson already has this length',
};
