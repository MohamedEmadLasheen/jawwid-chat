import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ConversationService } from '../communication/conversations/conversation.service';
import { CardKind, COUNT_REASONS, LessonOutcome } from '../communication/contracts/vocab';
import { LessonService, invalid, stateError, textField } from './lesson.service';
import { ReportCorrectionService } from './report-correction.service';

const MAX_NOTE = 1000;
/** Outcomes nothing counts either way: replaced, paused, or removed from the record. */
const NOT_COUNTED_EITHER_WAY: ReadonlySet<string> = new Set([LessonOutcome.RESCHEDULED, LessonOutcome.SUSPENDED, LessonOutcome.VOIDED]);

/**
 * PD-63 stage 1: a supervisor sets whether a lesson counts, from inside the chat.
 *
 * Whether a lesson counts (is taken from the package and paid to the teacher) is ONE rule, chat.lesson_counts. This service
 * never decides it from an outcome: it records a decision -- a new, append-only chat.lesson_count_decision row with a fixed
 * reason and free text -- and the balance, the pay and the statistics follow by reading the rule. The lesson row itself is
 * never touched, so nothing is deleted and the outcome (what happened) stays what it was.
 *
 * Three actions, one route:
 *   count      the lesson counts (taken from the package)
 *   not_count  it does not count: one lesson goes back to the package, and the group is told why
 *   rewrite    the report is to be written again: the teacher is asked through the existing report correction request
 *              (PD-35); counting is not changed until a supervisor decides it
 *
 * Who: the same people who correct an outcome (LESSON_ACTS.correct_outcome, and chat.can_correct_lessons in the database).
 */
@Injectable()
export class LessonCountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonService,
    private readonly conversations: ConversationService,
    private readonly corrections: ReportCorrectionService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** { action: 'count' | 'not_count' | 'rewrite', reasonCode, note? } -- `note` is required with reason 'other'. */
  async decide(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const action = body.action;
    if (action !== 'count' && action !== 'not_count' && action !== 'rewrite') throw invalid('action: count, not_count or rewrite');
    const allowed: readonly string[] = COUNT_REASONS[action];
    const reasonCode = typeof body.reasonCode === 'string' ? body.reasonCode : '';
    if (!allowed.includes(reasonCode)) throw invalid(`reasonCode: one of ${allowed.join(', ')}`);
    const note = textField(body, 'note', MAX_NOTE, reasonCode === 'other');

    if (action === 'rewrite') {
      const asked = await this.corrections.request(actorId, lessonId, { reason: note ? `${reasonCode}: ${note}` : reasonCode });
      return { lessonId, action, request: asked };
    }

    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.lessons.load(actor, lessonId);
    this.lessons.requireAct(actor, standing, 'correct_outcome');
    if (lesson.kind !== 'regular' && lesson.kind !== 'makeup') throw stateError('only a student\'s regular or make-up lesson counts toward a package');
    if (lesson.outcome === null) throw stateError('this lesson has no report yet: nothing is counted until one is written');
    if (NOT_COUNTED_EITHER_WAY.has(lesson.outcome)) throw stateError(`a ${lesson.outcome} lesson is not counted either way`);
    const want = action === 'count';
    const lang = await this.lessons.languageOf(lesson);

    const result = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const [now] = await tx.$queryRaw<Array<{ counts: boolean }>>`
          SELECT chat.lesson_counts(l) AS counts FROM chat.lesson l WHERE l.id = ${lesson.id}::uuid`;
        const wasCounted = now?.counts === true;
        if (wasCounted === want) throw stateError(`this lesson already ${want ? 'counts' : 'does not count'}`);
        const decision = await tx.lessonCountDecision.create({
          data: {
            organizationId: lesson.organizationId,
            lessonId: lesson.id,
            decision: want ? 'counted' : 'not_counted',
            reasonCode,
            reasonNote: note,
            lessonOutcome: lesson.outcome as string,
            decidedBy: actor.actorId,
          },
        });
        // The group is told what was decided AND why (the supervisor writes the note knowing the family reads it).
        await this.lessons.postCard(
          tx, lesson, actor, CardKind.LESSON_COUNT_CHANGED,
          { ...this.lessons.cardBase(lesson), counted: want, wasCounted, reasonCode, reason: note },
          lang,
        );
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'lesson.counting_decided',
          entity: 'lesson',
          entityId: lesson.id,
          before: { counts: wasCounted },
          after: { counts: want, decisionId: decision.id, reasonCode },
          reason: note ?? reasonCode,
        });
        return { decisionId: decision.id, wasCounted };
      }),
    );
    return { lessonId, action, counts: want, wasCounted: result.wasCounted, decisionId: result.decisionId };
  }
}
