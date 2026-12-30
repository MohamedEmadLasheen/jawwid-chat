import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { BillingService, mapPaymentRefusal } from '../billing/billing.service';
import { PaymentLedger, type RecordedPayment } from '../billing/payment-ledger.service';
import { invalid, optionalText, requireAmount, requireCurrency, requireDate } from '../billing/validate';
import { splitPayment, type PaymentLine } from './registration-subjects';

type Tx = Prisma.TransactionClient;

export interface RegistrationPaymentLineResult {
  subjectId: string | null;
  courseName: string | null;
  requestId: string;
  priceMinor: number;
  /** What was recorded now for this subject. */
  amountMinor: number;
  /** All that stands paid for this subject's package, and what is still owed. */
  paidMinor: number;
  owedMinor: number;
  paymentId: string | null;
}

/**
 * PD-97 (registration): the money of a student registered in several subjects.
 *
 *   one payment for all   `totalMinor` is split across the subjects' packages (in the order given, or as `allocations` says), so
 *                         every package shows what was paid for it; a partial payment leaves the later packages owing.
 *   separate payments     the same call with one line, once per subject.
 *   later                 a subject's package keeps its own request: another call pays the rest.
 *
 * Each subject has its OWN payment request (the added subjects' carry `subject_id`; the database credits the subject's package
 * when its request is paid in full -- no commission, as in #877) and its OWN payment row against it, all recorded by
 * `PaymentLedger.record`, the one place money is written. One transaction: every part is recorded, or none.
 * The first subject's request is a plain request with no subject, so its commission rule is unchanged.
 */
@Injectable()
export class RegistrationPaymentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly billing: BillingService,
    private readonly ledger: PaymentLedger,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** What each subject of the student costs and has paid so far (for the dialog's total). */
  async standing(actorId: string, learnerId: string) {
    const { actor, access } = await this.billing.requireRecorder(actorId);
    const learner = await this.requireLearner(actor.organizationId as string, learnerId);
    await this.billing.requireFamily(actor, access, learner.familyId);
    return { learnerId: learner.id, lines: await this.read(this.prisma, learner.id) };
  }

  /**
   * { method: 'bank_transfer', paidOn, reference?, currency, totalMinor, lines: [{ subjectId: uuid|null, priceMinor, lessons? }],
   *   allocations?: [{ subjectId: uuid|null, amountMinor }] }
   */
  async record(actorId: string, learnerId: string, body: Record<string, unknown>) {
    const { actor, access } = await this.billing.requireRecorder(actorId);
    const learner = await this.requireLearner(actor.organizationId as string, learnerId);
    const family = await this.billing.requireFamily(actor, access, learner.familyId);
    if (body.method !== 'bank_transfer') throw invalid('method: bank_transfer (a card payment is made through Stripe)');
    const paidOn = requireDate('paidOn', body.paidOn);
    const reference = optionalText('reference', body.reference, 120);
    const currency = requireCurrency(body.currency);
    const totalMinor = requireAmount('totalMinor', body.totalMinor);
    const lines = this.parseLines(body.lines);
    const explicit = this.parseAllocations(body.allocations, lines);
    let split: Array<{ subjectId: string | null; amountMinor: number }>;
    try {
      split = splitPayment(lines.map((l) => ({ subjectId: l.subjectId, priceMinor: l.priceMinor })), totalMinor, explicit);
    } catch (e) {
      throw invalid((e as Error).message);
    }
    const subjects = await this.prisma.learnerSubject.findMany({ where: { learnerId: learner.id, endedAt: null }, select: { id: true, courseId: true } });
    for (const l of lines) {
      if (l.subjectId && !subjects.some((s) => s.id === l.subjectId)) throw invalid('lines: a subject that is not the student\'s');
    }

    const recorded: RecordedPayment[] = [];
    const results = await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`pd097pay:${learner.id}`}, 0))`;
      const out: RegistrationPaymentLineResult[] = [];
      for (const line of lines) {
        const part = split.find((x) => x.subjectId === line.subjectId)?.amountMinor ?? 0;
        const req = await this.requestFor(tx, actor.actorId, actor.organizationId as string, family.id, learner, line, currency);
        let paymentId: string | null = null;
        if (part > 0) {
          await tx.$queryRaw`SELECT id FROM chat.payment_request WHERE id = ${req.id}::uuid FOR UPDATE`;
          const fresh = await tx.paymentRequest.findUniqueOrThrow({ where: { id: req.id }, select: { cancelledAt: true, amountMinor: true, currency: true } });
          if (fresh.cancelledAt) throw new CommError(CommErrorCode.BILLING_STATE, 'this package\'s request is cancelled', 409);
          const owed = Number(fresh.amountMinor) - (await this.ledger.standingSum(tx, { requestId: req.id }));
          if (part > owed) throw invalid(`amount: at most what this subject still owes (${owed})`);
          const r = await this.ledger.record(tx, {
            organizationId: actor.organizationId as string,
            familyId: family.id,
            trialLessonId: null,
            learnerId: learner.id,
            childName: learner.name,
            requestId: req.id,
            instalmentId: null,
            method: 'bank_transfer',
            amountMinor: part,
            currency: fresh.currency,
            paidOn,
            recordedBy: actor.actorId,
            reference,
            auditActorId: actor.actorId,
            auditReason: 'bank transfer confirmed (registration, split across the packages)',
          });
          recorded.push(r);
          paymentId = r.payment.id;
        }
        const paid = await this.ledger.standingSum(tx, { requestId: req.id });
        out.push({
          subjectId: line.subjectId,
          courseName: null,
          requestId: req.id,
          priceMinor: Number(req.amountMinor),
          amountMinor: part,
          paidMinor: paid,
          owedMinor: Math.max(0, Number(req.amountMinor) - paid),
          paymentId,
        });
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'registration_payment.recorded',
        entity: 'learner',
        entityId: learner.id,
        after: { totalMinor, currency, paidOn, lines: out.map((o) => ({ subjectId: o.subjectId, amountMinor: o.amountMinor, requestId: o.requestId })) },
        reason: 'one payment split across the packages of a student registered in several subjects',
      });
      return out;
    }).catch((e) => { throw mapPaymentRefusal(e); });
    for (const r of recorded) await this.ledger.afterRecorded(r);
    return { learnerId: learner.id, totalMinor, lines: await this.withNames(results) };
  }

  /** The subject's own live request: reused when there is one (a later payment continues it), else made at the line's price. */
  private async requestFor(
    tx: Tx, actorId: string, org: string, familyId: string,
    learner: { id: string; name: string }, line: ParsedLine, currency: string,
  ) {
    const own = await tx.paymentRequest.findMany({
      where: { learnerId: learner.id, subjectId: line.subjectId, purpose: 'subscription', cancelledAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const open = own.find((r) => r.paidAt === null);
    if (open) return open;
    // Already paid in full: this call is the registration's money; the next package of a subject is a renewal, never a second registration payment.
    if (own.length > 0) throw new CommError(CommErrorCode.BILLING_STATE, 'this subject\'s package is already paid in full', 409);
    return tx.paymentRequest.create({
      data: {
        organizationId: org,
        token: PaymentLedger.newToken(),
        familyId,
        learnerId: learner.id,
        childName: learner.name,
        subjectId: line.subjectId,
        purpose: 'subscription',
        label: line.subjectId ? 'Package of an added subject' : 'Package of the first subject',
        planMonths: null,
        lessonsIncluded: line.lessons,
        amountMinor: BigInt(line.priceMinor),
        currency,
        expiresAt: new Date(Date.now() + 30 * 86_400_000),
        createdBy: actorId,
      },
    });
  }

  private async read(db: Pick<Tx, '$queryRaw'>, learnerId: string) {
    const rows = await db.$queryRaw<Array<{ subject_id: string | null; request_id: string; price: bigint; paid: bigint; course: string | null; lessons: number | null; currency: string }>>`
      SELECT r.subject_id::text AS subject_id, r.id::text AS request_id, r.amount_minor AS price, r.currency, r.lessons_included AS lessons,
             coalesce((SELECT sum(p.amount_minor) FROM chat.payment p WHERE p.request_id = r.id AND p.voided_at IS NULL), 0) AS paid,
             (SELECT c.name FROM chat.learner_subject j JOIN chat.course c ON c.id = j.course_id WHERE j.id = r.subject_id) AS course
        FROM chat.payment_request r
       WHERE r.learner_id = ${learnerId}::uuid AND r.purpose = 'subscription' AND r.cancelled_at IS NULL
       ORDER BY r.created_at, r.id`;
    return rows.map((r) => ({
      subjectId: r.subject_id, courseName: r.course, requestId: r.request_id, lessons: r.lessons, currency: r.currency,
      priceMinor: Number(r.price), paidMinor: Number(r.paid), owedMinor: Math.max(0, Number(r.price) - Number(r.paid)),
    }));
  }

  private async withNames(results: RegistrationPaymentLineResult[]) {
    const ids = results.map((r) => r.subjectId).filter((x): x is string => !!x);
    const names = new Map<string, string>();
    if (ids.length > 0) {
      for (const j of await this.prisma.learnerSubject.findMany({ where: { id: { in: ids } }, select: { id: true, courseId: true } })) {
        const c = await this.prisma.course.findUnique({ where: { id: j.courseId }, select: { name: true } });
        names.set(j.id, c?.name ?? '');
      }
    }
    return results.map((r) => ({ ...r, courseName: r.subjectId ? names.get(r.subjectId) ?? null : null }));
  }

  private parseLines(raw: unknown): ParsedLine[] {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 10) throw invalid('lines: 1 to 10 packages');
    const seen = new Set<string | null>();
    return raw.map((r, i) => {
      const x = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
      let subjectId: string | null = null;
      if (x.subjectId !== null && x.subjectId !== undefined) {
        if (typeof x.subjectId !== 'string' || !isUuid(x.subjectId)) throw invalid(`lines[${i}].subjectId: an id, or null for the first subject`);
        subjectId = x.subjectId.toLowerCase();
      }
      if (seen.has(subjectId)) throw invalid(`lines[${i}]: the same subject twice`);
      seen.add(subjectId);
      const priceMinor = requireAmount(`lines[${i}].priceMinor`, x.priceMinor);
      let lessons: number | null = null;
      if (x.lessons !== undefined && x.lessons !== null) {
        if (typeof x.lessons !== 'number' || !Number.isInteger(x.lessons) || x.lessons < 1 || x.lessons > 1000) throw invalid(`lines[${i}].lessons: 1 to 1000`);
        lessons = x.lessons;
      }
      return { subjectId, priceMinor, lessons };
    });
  }

  private parseAllocations(raw: unknown, lines: ParsedLine[]): Map<string | null, number> | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) throw invalid('allocations: a list');
    const out = new Map<string | null, number>();
    for (const [i, r] of raw.entries()) {
      const x = (typeof r === 'object' && r !== null ? r : {}) as Record<string, unknown>;
      const subjectId = x.subjectId === null || x.subjectId === undefined ? null : typeof x.subjectId === 'string' && isUuid(x.subjectId) ? x.subjectId.toLowerCase() : 'bad';
      if (subjectId === 'bad' || !lines.some((l) => l.subjectId === subjectId)) throw invalid(`allocations[${i}].subjectId: one of the lines`);
      if (typeof x.amountMinor !== 'number' || !Number.isSafeInteger(x.amountMinor) || x.amountMinor < 0) throw invalid(`allocations[${i}].amountMinor: 0 or more`);
      if (out.has(subjectId)) throw invalid(`allocations[${i}]: the same subject twice`);
      out.set(subjectId, x.amountMinor);
    }
    return out;
  }

  private async requireLearner(org: string, learnerId: string) {
    if (!isUuid(learnerId)) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    const learner = await this.prisma.learner.findFirst({ where: { id: learnerId.toLowerCase(), organizationId: org }, select: { id: true, name: true, familyId: true } });
    if (!learner) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    return learner;
  }
}

type ParsedLine = PaymentLine & { lessons: number | null };
