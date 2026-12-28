import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, forbidden, invalid, parseMonth, parseUuid } from '../finance/finance-rules';
import { PayrollEngineService } from './payroll-engine.service';
import { StudentTierReader } from './student-tier.reader';
import { canEditTiers, parseTierSettingsPatch, tierRateFor, tierSettingsToConfig, tiersApplyTo, scopeUsesTier } from './student-tier-rules';

const thisMonth = () => `${localDay(new Date(), ACADEMY_ZONE).slice(0, 7)}-01`;

/**
 * PD-92: the screens of the student-count tiers inside the teachers payroll: the settings (the 15-day number, the tier limits and prices),
 * the list of counted and not counted students of one teacher, and adding or removing one student from a month's count. The gate is the
 * payroll one (whoever cannot open the teachers' payroll gets a 404); changing anything is the super admin's and the Teachers manager's
 * (a 403 for anyone else, enforced here, never by the screen). Every change is a row in chat.payroll_event.
 */
@Injectable()
export class StudentTierService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly engine: PayrollEngineService,
    private readonly reader: StudentTierReader,
  ) {}

  async settings(actorId: string) {
    const w = await this.engine.gate(actorId);
    const s = await this.reader.settings();
    return { ...s, canEdit: canEditTiers(w.viewer) };
  }

  async setSettings(actorId: string, body: Record<string, unknown>) {
    const w = await this.engine.gate(actorId);
    if (!canEditTiers(w.viewer)) throw forbidden('only the super admin and the Teachers manager change the student tiers');
    const before = await this.reader.settings();
    const next = parseTierSettingsPatch(body, before);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        insert into chat.config (key, value, scope, description) values ('payroll.student_tiers', ${JSON.stringify(tierSettingsToConfig(next))}::jsonb, 'global', 'PD-92 student-count tiers')
        on conflict (key) do update set value = excluded.value`;
      await this.engine.logEvent(tx, w, { payeeRowId: null, first: thisMonth(), action: 'student_tiers_set', detail: { before: tierSettingsToConfig(before), after: tierSettingsToConfig(next) } });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.student_tiers_changed', entity: 'config', entityId: w.orgId, after: { key: 'payroll.student_tiers' }, reason: 'student tiers changed' });
    });
    return { ...next, canEdit: true };
  }

  /** An approved or paid slip of this teacher for the month. */
  private async frozen(teacherId: string, first: string): Promise<boolean> {
    const [r] = await this.prisma.$queryRaw<{ one: number }[]>`
      select 1 as one from chat.payroll_slip s join chat.payroll_payee p on p.id = s.payee_id where p.teacher_id = ${teacherId}::uuid and s.month = ${first}::date`;
    return r !== undefined;
  }

  /** The count of one teacher for the month, with who counts and who does not (and the days). After approval only the frozen slip speaks. */
  async count(actorId: string, teacherId: string, monthQuery: string | undefined) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, 'teacher', parseUuid(teacherId, 'teacherId'));
    const first = parseMonth(monthQuery || thisMonth().slice(0, 7));
    const settings = await this.reader.settings();
    const [scope] = [...(await this.reader.scopes([p.id])).values()];
    const frozen = await this.frozen(p.id, first);
    const base = { teacherId: p.id, month: first, scope: scope ?? null, minDays: settings.minDays, applies: tiersApplyTo(first, settings) && scopeUsesTier(scope ?? null), frozen, canEdit: canEditTiers(w.viewer) };
    if (!base.applies || frozen) return { ...base, rateMinor: null, count: null, counted: [], notCounted: [] };
    const c = (await this.reader.counts(new Map([[p.id, scope ?? null]]), first, settings)).get(p.id)!;
    return { ...base, rateMinor: tierRateFor(c.count, settings), count: c.count, counted: c.counted, notCounted: c.notCounted };
  }

  /** Add one student to, remove one from, or restore the automatic count of one teacher for one month; a written reason is required to add or remove. */
  async adjust(actorId: string, body: Record<string, unknown>) {
    const w = await this.engine.gate(actorId);
    if (!canEditTiers(w.viewer)) throw forbidden('only the super admin and the Teachers manager change a month\'s student count');
    const p = await this.engine.payeeOf(w, 'teacher', parseUuid(body.teacherId, 'teacherId'));
    const learnerId = parseUuid(body.learnerId, 'learnerId');
    const first = parseMonth(typeof body.month === 'string' ? body.month : undefined);
    const action = body.action;
    if (action !== 'add' && action !== 'remove' && action !== 'clear') throw invalid('action must be add, remove or clear');
    const settings = await this.reader.settings();
    if (!tiersApplyTo(first, settings)) throw closed('the student tiers start with ' + settings.startMonth.slice(0, 7) + ': earlier months never change');
    if (await this.engine.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    if (await this.frozen(p.id, first)) throw closed('this month\'s payslip is approved: un-approve it first');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (action !== 'clear' && (reason.length < 1 || reason.length > 200)) throw invalid('a reason (1 to 200 characters) is required');
    const [l] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.learner where id = ${learnerId}::uuid and organization_id = ${w.orgId}::uuid and purged_at is null`;
    if (!l) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such student', 404);
    await this.prisma.$transaction(async (tx) => {
      if (action === 'clear') {
        await tx.$executeRaw`delete from chat.payroll_student_adjust where teacher_id = ${p.id}::uuid and learner_id = ${learnerId}::uuid and month = ${first}::date`;
      } else {
        await tx.$executeRaw`
          insert into chat.payroll_student_adjust (teacher_id, learner_id, month, action, reason, set_by) values (${p.id}::uuid, ${learnerId}::uuid, ${first}::date, ${action}, ${reason}, ${w.staffId}::uuid)
          on conflict (teacher_id, learner_id, month) do update set action = excluded.action, reason = excluded.reason, set_by = excluded.set_by, set_at = now()`;
      }
      await this.engine.logEvent(tx, w, { payeeRowId: null, first, action: 'student_count_adjusted', detail: { teacherId: p.id, learnerId, adjust: action, reason: action === 'clear' ? null : reason } });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.student_count_adjusted', entity: 'teacher', entityId: p.id, after: { learnerId, adjust: action, month: first }, reason: action === 'clear' ? 'student count back to automatic' : reason });
    });
    return this.count(actorId, p.id, first.slice(0, 7));
  }
}
