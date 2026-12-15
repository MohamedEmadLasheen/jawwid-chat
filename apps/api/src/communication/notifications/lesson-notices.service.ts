import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service';
import { ACADEMY_ZONE, canonicalZone, localDate } from '../../platform/time-zone';
import { NotificationPipeline } from './notification-pipeline.service';

/** The staff and teachers' own language is Arabic (identity.service.ts); a family's is its own. */
const STAFF_LOCALE = 'ar' as const;

/**
 * PD-72 phase 5: the three notices a family (and the teacher) get from what staff do with a lesson.
 *
 *   lesson cancelled   staff cancelled a lesson: its parents and its teacher. Never a lesson that was MOVED (rescheduled is a
 *                      different outcome), never one cancelled for a teacher's leave or suspension (the leave notice covers it).
 *   teacher on leave   a leave day was recorded: the parents of every child with an open lesson of that teacher that day.
 *   student absent     a lesson was marked absent (the student did not come): its parents.
 *
 * Every one goes through the Notification pipeline (push + Notification Center, the recipient's language, quiet hours defer and
 * never drop, a generic lock screen unless the person turned names on) and has a deterministic dedupe key per event, so an edit,
 * a retry or a second pass can never send it twice. Called from the outbox worker (lesson.closed) and from where a day off is
 * written; a failure is logged and retried by the outbox, never lost silently, and never undoes the change that caused it.
 */
@Injectable()
export class LessonNotices {
  private readonly log = new Logger(LessonNotices.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: NotificationPipeline,
  ) {}

  /** lesson.closed: cancelled (by staff) -> parents + teacher; student_no_show -> parents. Anything else: nothing. */
  async onLessonClosed(payload: { lessonId: string; outcome: string; correction?: boolean }): Promise<number> {
    if (payload.outcome !== 'admin_cancelled' && payload.outcome !== 'student_no_show') return 0;
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: payload.lessonId },
      include: { learner: { select: { id: true, name: true, familyId: true, family: { select: { language: true } } } } },
    });
    // A trial has no family yet; a lesson whose outcome changed since is not this event.
    if (!lesson || !lesson.learner || lesson.kind === 'trial' || lesson.outcome !== payload.outcome) return 0;
    const ctx = { failed: 0 };
    const parents = await this.parentsOf(lesson.learner.familyId);
    const locale = lesson.learner.family.language === 'en' ? 'en' : 'ar';
    const base = {
      childName: lesson.learner.name,
      familyId: lesson.learner.familyId,
      refs: { lessonId: lesson.id, learnerId: lesson.learner.id },
    };
    let sent = 0;
    if (payload.outcome === 'admin_cancelled') {
      // A correction that turns a lesson into a cancellation is not a new cancellation; a leave / suspension / offboarding
      // cancellation (it carries a cause) has its own notice.
      if (payload.correction === true || lesson.cancelCause) return 0;
      for (const p of parents) {
        sent += await this.emit(ctx, 'lesson_cancelled_parent', `lesson_cancelled_parent:${lesson.id}:${p}`, p, locale, base, {
          child: base.childName, startsAt: lesson.startsAt.toISOString(),
        });
      }
      sent += await this.emit(ctx, 'lesson_cancelled_teacher', `lesson_cancelled_teacher:${lesson.id}:${lesson.teacherId}`, lesson.teacherId, STAFF_LOCALE,
        { ...base, familyId: null }, { child: base.childName, startsAt: lesson.startsAt.toISOString() });
      return this.done(ctx, sent);
    }
    for (const p of parents) {
      sent += await this.emit(ctx, 'lesson_absent_parent', `lesson_absent_parent:${lesson.id}:${p}`, p, locale, base, { child: base.childName });
    }
    return this.done(ctx, sent);
  }

  /**
   * A teacher's day(s) off were recorded (a leave approved, or a day off written on the Teacher File): tell the parents of every
   * child with an open lesson of that teacher on those days -- once per (event, child, parent), the days listed in the family's
   * language. `eventId` is the leave request or the day off, so approving again or writing the same event again sends nothing more.
   */
  async onTeacherDaysOff(input: { teacherId: string; days: string[]; eventId: string }): Promise<number> {
    const days = [...new Set(input.days)].sort();
    if (days.length === 0) return 0;
    const zone = await this.academyZone();
    const first = new Date(`${days[0]}T00:00:00Z`).getTime() - 36 * 3_600_000;
    const last = new Date(`${days[days.length - 1]}T00:00:00Z`).getTime() + 60 * 3_600_000;
    const lessons = await this.prisma.lesson.findMany({
      where: {
        teacherId: input.teacherId,
        outcome: null,
        learnerId: { not: null },
        kind: { in: ['regular', 'makeup'] },
        startsAt: { gt: new Date(), gte: new Date(first), lte: new Date(last) },
      },
      include: { learner: { select: { id: true, name: true, familyId: true, family: { select: { language: true } } } } },
    });
    const byChild = new Map<string, { learner: NonNullable<(typeof lessons)[number]['learner']>; days: Set<string> }>();
    for (const l of lessons) {
      if (!l.learner) continue;
      const day = localDate(l.startsAt, zone);
      if (!days.includes(day)) continue;
      const entry = byChild.get(l.learner.id) ?? { learner: l.learner, days: new Set<string>() };
      entry.days.add(day);
      byChild.set(l.learner.id, entry);
    }
    const ctx = { failed: 0 };
    let sent = 0;
    for (const { learner, days: childDays } of byChild.values()) {
      const locale = learner.family.language === 'en' ? 'en' : 'ar';
      const date = [...childDays].sort().map((d) => dayLabel(d, locale)).join(locale === 'en' ? ', ' : '، ');
      for (const p of await this.parentsOf(learner.familyId)) {
        sent += await this.emit(
          ctx, 'teacher_leave_parent', `teacher_leave_parent:${input.eventId}:${learner.id}:${p}`, p, locale,
          { familyId: learner.familyId, refs: { learnerId: learner.id } },
          { child: learner.name, date },
        );
      }
    }
    return this.done(ctx, sent);
  }

  /** Everyone that could be told was; if one could not, fail the whole call so the outbox retries it (the dedupe keys make that safe). */
  private done(ctx: { failed: number }, sent: number): number {
    if (ctx.failed > 0) throw new Error(`${ctx.failed} lesson notice(s) not delivered`);
    return sent;
  }

  private async emit(
    ctx: { failed: number },
    eventType: string,
    dedupeKey: string,
    recipientId: string,
    locale: 'ar' | 'en',
    base: { familyId: string | null; refs: Record<string, string> },
    variables: Record<string, unknown>,
  ): Promise<number> {
    try {
      const id = await this.pipeline.emit({
        dedupeKey,
        ruleKey: null,
        eventType,
        templateKey: eventType,
        recipientId,
        locale,
        channel: 'push',
        priority: 'normal',
        respectQuietHours: true,
        familyId: base.familyId,
        subject: { type: 'lesson_notice', id: dedupeKey },
        refs: base.refs,
        variables,
        scheduledAt: new Date(),
      });
      return id ? 1 : 0;
    } catch (e) {
      // One recipient's failure never stops the others; the outbox retries the event and the dedupe key makes that safe.
      this.log.warn(`${eventType} not sent to one recipient: ${(e as Error).name}`);
      ctx.failed += 1;
      return 0;
    }
  }

  private async parentsOf(familyId: string): Promise<string[]> {
    const contacts = await this.prisma.contact.findMany({ where: { familyId, isActive: true, canMessage: true }, select: { id: true } });
    return contacts.map((c) => c.id);
  }

  private async academyZone(): Promise<string> {
    const row = await this.prisma.config.findUnique({ where: { key: 'schedule.timezone' } });
    return canonicalZone(row?.value) ?? ACADEMY_ZONE;
  }
}

/** "الخميس ١٠ ديسمبر" / "Thursday 10 December" for an academy calendar day. */
function dayLabel(isoDay: string, lang: 'ar' | 'en'): string {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${isoDay}T00:00:00Z`));
}
