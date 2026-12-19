import { TeacherPayFeedReader } from '../teacher-file/teacher-pay-feed.reader';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, forbidden, invalid, optionalText, parseMinor, parseMonth, parseUuid } from '../finance/finance-rules';
import { PayrollEngineService, type PayeeCtx } from './payroll-engine.service';
import { canInputFor, parsePayeeKind } from './payroll-rules';

const toNum = (v: unknown) => Number(v ?? 0);

/**
 * PD-82 advances (السلف) and name requests: the two standing inputs of a payee.
 *
 * An advance is a manual amount and a monthly installment. Each approved slip records the installment it took
 * (min(installment, remaining)); the remaining balance is the amount minus those. An advance with an installment taken is never
 * deleted. A name request is "this student asked for this teacher by name".
 */
@Injectable()
export class PayrollAdvancesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly engine: PayrollEngineService,
    private readonly pay: TeacherPayFeedReader,
  ) {}

  /** The currency amounts of this payee are in: a teacher's pay terms of the latest month, a staff member's salary currency. */
  private async currencyOf(p: PayeeCtx): Promise<string | null> {
    if (p.kind === 'staff') return p.currency;
    return this.pay.currencyOf(p.id);
  }

  async list(actorId: string, rawKind: unknown, id: string) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, parsePayeeKind(rawKind), id);
    const currency = await this.currencyOf(p);
    const states = p.rowId ? await this.engine.advanceStates([p.rowId]) : [];
    const used = states.length === 0 ? [] : await this.prisma.$queryRaw<{ advance_id: string; month: string; amount_minor: bigint }[]>`
      select d.advance_id::text, to_char(s.month, 'YYYY-MM') as month, d.amount_minor
        from chat.payroll_advance_deduction d join chat.payroll_slip s on s.id = d.slip_id
       where d.advance_id = any(${states.map((a) => a.id)}::uuid[]) order by s.month`;
    const created = states.length === 0 ? [] : await this.prisma.$queryRaw<{ id: string; created_at: Date; currency: string }[]>`
      select id::text, created_at, currency from chat.payroll_advance where id = any(${states.map((a) => a.id)}::uuid[])`;
    const advances = states.map((a) => {
      const inst = used.filter((u) => u.advance_id === a.id).map((u) => ({ month: u.month, amountMinor: toNum(u.amount_minor) }));
      return {
        id: a.id, currency: created.find((c) => c.id === a.id)?.currency ?? currency, amountMinor: a.amountMinor, installmentMinor: a.installmentMinor,
        startMonth: a.startMonth.slice(0, 7), note: a.note, takenMinor: a.amountMinor - a.remainingMinor, remainingMinor: a.remainingMinor,
        createdAt: created.find((c) => c.id === a.id)?.created_at ?? null, installments: inst, canDelete: inst.length === 0,
      };
    });
    return {
      payee: { kind: p.kind, id: p.id, name: p.name, dept: p.dept },
      currency,
      canInput: canInputFor(w.viewer, p.dept, p),
      advances,
      remainingMinor: advances.reduce((n, a) => n + a.remainingMinor, 0),
    };
  }

  async add(actorId: string, body: Record<string, unknown>) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, parsePayeeKind(body.kind), parseUuid(body.id, 'id'));
    if (!canInputFor(w.viewer, p.dept, p)) throw forbidden('you do not enter advances for this person');
    const amount = parseMinor(body.amount, 'amount');
    const installment = parseMinor(body.installment, 'installment');
    if (installment > amount) throw invalid('the monthly installment cannot be more than the advance');
    const start = body.startMonth === undefined || body.startMonth === '' ? parseMonth(localDay(new Date(), ACADEMY_ZONE).slice(0, 7)) : parseMonth(body.startMonth, 'startMonth');
    const note = optionalText(body.note, 'note', 200);
    const currency = await this.currencyOf(p);
    if (!currency) throw closed('record this teacher\'s pay terms first: an advance is in the currency of the salary');
    if (await this.engine.isLocked(w.orgId, start)) throw closed('that month is locked: it cannot change');
    await this.engine.assertOpenForInput(w, p, start);
    await this.prisma.$transaction(async (tx) => {
      if (p.rowId === null) {
        const [r] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_payee (teacher_id, dept, updated_by) values (${p.id}::uuid, 'teaching', ${w.staffId}::uuid)
          on conflict (teacher_id) do update set updated_at = chat.payroll_payee.updated_at returning id::text`;
        p.rowId = r.id;
      }
      await tx.$queryRaw`select 1 from chat.payroll_payee where id = ${p.rowId}::uuid for update`;
      const [a] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.payroll_advance (payee_id, currency, amount_minor, installment_minor, start_month, note, created_by)
        values (${p.rowId}::uuid, ${currency}, ${amount}, ${installment}, ${start}::date, ${note}, ${w.staffId}::uuid) returning id::text`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.advance_added', entity: 'payroll_advance', entityId: a.id, after: { payee: p.name, startMonth: start.slice(0, 7) }, reason: 'advance recorded' });
      return a.id;
    });
    return this.list(actorId, p.kind, p.id);
  }

  async remove(actorId: string, advanceId: string) {
    const w = await this.engine.gate(actorId);
    parseUuid(advanceId, 'id');
    const [a] = await this.prisma.$queryRaw<{ teacher_id: string | null; staff_id: string | null; start_month: string }[]>`
      select p.teacher_id::text, p.staff_id::text, to_char(a.start_month, 'YYYY-MM-DD') as start_month from chat.payroll_advance a join chat.payroll_payee p on p.id = a.payee_id
       where a.id = ${advanceId}::uuid and a.organization_id = ${w.orgId}::uuid`;
    if (!a) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such advance', 404);
    const p = await this.engine.payeeOf(w, a.teacher_id ? 'teacher' : 'staff', (a.teacher_id ?? a.staff_id)!);
    if (!canInputFor(w.viewer, p.dept, p)) throw forbidden('you do not enter advances for this person');
    await this.engine.assertOpenForInput(w, p, a.start_month);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`delete from chat.payroll_advance where id = ${advanceId}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.advance_removed', entity: 'payroll_advance', entityId: advanceId, after: { payee: p.name }, reason: 'advance removed before any installment' });
      });
    } catch (e) {
      if (/installments taken is never deleted/.test(e instanceof Error ? e.message : '')) throw closed('an advance with installments taken is never deleted');
      throw e;
    }
    return this.list(actorId, p.kind, p.id);
  }

  // ------------------------------------------------------------------ name requests

  /** The students this teacher taught in the month, and any already marked: each says whether the student asked for the teacher by name. */
  async listNameRequests(actorId: string, teacherId: string, monthQuery: string | undefined) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, 'teacher', teacherId);
    const first = parseMonth(monthQuery || localDay(new Date(), ACADEMY_ZONE).slice(0, 7));
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; requested: boolean }[]>`
      select l.id::text, l.name, exists (select 1 from chat.payroll_name_request n where n.learner_id = l.id and n.teacher_id = ${p.id}::uuid) as requested
        from chat.learner l
       where l.purged_at is null and (
         exists (select 1 from chat.payroll_name_request n where n.learner_id = l.id and n.teacher_id = ${p.id}::uuid)
         or exists (select 1 from chat.lesson x where x.learner_id = l.id and x.teacher_id = ${p.id}::uuid and chat.academy_month(x.starts_at) = ${first}::date))
       order by l.name`;
    return { teacherId: p.id, canInput: canInputFor(w.viewer, 'teaching', { staffId: null, role: null }), learners: rows };
  }

  async setNameRequest(actorId: string, body: Record<string, unknown>) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, 'teacher', parseUuid(body.teacherId, 'teacherId'));
    const learnerId = parseUuid(body.learnerId, 'learnerId');
    if (typeof body.requested !== 'boolean') throw invalid('requested must be true or false');
    if (!canInputFor(w.viewer, 'teaching', { staffId: null, role: null })) throw forbidden('you do not enter name requests');
    await this.engine.assertOpenForInput(w, p, parseMonth(localDay(new Date(), ACADEMY_ZONE).slice(0, 7)));
    const [l] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.learner where id = ${learnerId}::uuid and organization_id = ${w.orgId}::uuid`;
    if (!l) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such student', 404);
    await this.prisma.$transaction(async (tx) => {
      if (body.requested) {
        await tx.$executeRaw`insert into chat.payroll_name_request (learner_id, teacher_id, set_by) values (${learnerId}::uuid, ${p.id}::uuid, ${w.staffId}::uuid) on conflict do nothing`;
      } else {
        await tx.$executeRaw`delete from chat.payroll_name_request where learner_id = ${learnerId}::uuid and teacher_id = ${p.id}::uuid`;
      }
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.name_request_set', entity: 'payroll_name_request', entityId: learnerId, after: { teacher: p.name, requested: body.requested }, reason: 'student asked for the teacher by name' });
    });
    return { teacherId: p.id, learnerId, requested: body.requested };
  }
}
