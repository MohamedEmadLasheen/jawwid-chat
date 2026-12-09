import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';

export type ReasonKind = 'absence' | 'counting';
export type ReasonSide = 'student' | 'teacher' | 'supervisor';

/** A reason as it travels on a card: the code, and the words in both languages (a card is read in the family's language). */
export interface ReasonRef {
  code: string;
  labelAr: string;
  labelEn: string;
  requiresText: boolean;
  /** Only a screen that names old records reads a retired reason; every list offers active ones. */
  isActive?: boolean;
}

function invalid(reason: string) {
  return new CommError(CommErrorCode.VALIDATION, reason, 400);
}

/**
 * PD-63 stage 2: the ONE reader of chat.lesson_reason. No other file keeps a list of reasons, a label of one, or a code of
 * one (a guard test fails if one does). A reason is picked for a NEW record only while it is active; an old record's reason
 * is read back whether active or not.
 */
@Injectable()
export class LessonReasonService {
  constructor(private readonly prisma: PrismaService) {}

  private ref(r: { code: string; labelAr: string; labelEn: string; requiresText: boolean; isActive?: boolean }): ReasonRef {
    return { code: r.code, labelAr: r.labelAr, labelEn: r.labelEn, requiresText: r.requiresText, ...(r.isActive === undefined ? {} : { isActive: r.isActive }) };
  }

  /** The active reasons of a kind and side, in their order (what a client offers). */
  async list(kind: ReasonKind, side: ReasonSide, action?: string, includeInactive = false): Promise<ReasonRef[]> {
    const rows = await this.prisma.lessonReason.findMany({
      where: { kind, side, ...(includeInactive ? {} : { isActive: true }), ...(action ? { actions: { has: action } } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    });
    return rows.map((r) => (includeInactive ? this.ref(r) : this.ref({ ...r, isActive: undefined })));
  }

  /**
   * The reason a NEW record is filed under: it must exist, be active (and, for counting, fit the action). `field` names the
   * request field in the error. With a reason that needs words, `text` must be given.
   */
  async pick(kind: ReasonKind, side: ReasonSide, code: unknown, opts: { field: string; text: string | null; action?: string }): Promise<ReasonRef> {
    if (typeof code !== 'string' || code === '') throw invalid(`${opts.field}: a reason is required`);
    const row = await this.prisma.lessonReason.findUnique({ where: { kind_side_code: { kind, side, code } } });
    if (!row || !row.isActive || (opts.action && !row.actions.includes(opts.action))) {
      const offered = (await this.list(kind, side, opts.action)).map((r) => r.code);
      throw invalid(`${opts.field}: one of ${offered.join(', ')}`);
    }
    if (row.requiresText && !opts.text) throw invalid(`the reason "${code}" needs words`);
    return this.ref(row);
  }

  /** `pick`, but a missing code is none: for a client that does not send one yet. */
  async pickOptional(kind: ReasonKind, side: ReasonSide, code: unknown, opts: { field: string; text: string | null }): Promise<ReasonRef | null> {
    if (code === undefined || code === null || code === '') return null;
    return this.pick(kind, side, code, opts);
  }

  /** Recorded reasons by code, active or retired -- for a screen listing many records at once. Unknown codes are left out. */
  async findMany(kind: ReasonKind, side: ReasonSide, codes: Array<string | null | undefined>): Promise<Map<string, ReasonRef>> {
    const wanted = [...new Set(codes.filter((c): c is string => !!c))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.lessonReason.findMany({ where: { kind, side, code: { in: wanted } } });
    return new Map(rows.map((r) => [r.code, this.ref(r)]));
  }

  /** A recorded reason, active or retired -- for a card about a record that already carries it. Null when unknown. */
  async find(kind: ReasonKind, side: ReasonSide, code: string | null | undefined): Promise<ReasonRef | null> {
    if (!code) return null;
    const row = await this.prisma.lessonReason.findUnique({ where: { kind_side_code: { kind, side, code } } });
    return row ? this.ref(row) : null;
  }
}

/** What a card carries for a reason: the code (data) and both labels (words). */
export function reasonOnCard(reason: ReasonRef | null): Record<string, string> {
  return reason ? { reasonCategory: reason.code, reasonLabelAr: reason.labelAr, reasonLabelEn: reason.labelEn } : {};
}
