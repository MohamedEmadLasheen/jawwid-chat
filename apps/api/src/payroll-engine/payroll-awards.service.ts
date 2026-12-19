import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { closed, forbidden, invalid, parseMonth, parseUuid } from '../finance/finance-rules';
import { PayrollEngineService } from './payroll-engine.service';
import { canInputFor } from './payroll-rules';

/**
 * PD-84 cross-sale marker: the one fact of phase 7 the data cannot give (a child has a single course row with no history, so "sold
 * another course" cannot be read from it). Operations marks a LATER paid subscription of a child as a cross-sale; the bonus then comes
 * by itself, once, to the child's supervisor. Only before a bonus was paid on that subscription, and never in a locked month.
 */
@Injectable()
export class PayrollAwardsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly engine: PayrollEngineService,
  ) {}

  /** The paid renewals of the month of one Operations supervisor, each marked or not: the list the marker ticks from. */
  async list(actorId: string, staffId: string, rawMonth: unknown) {
    const w = await this.engine.gate(actorId);
    const p = await this.engine.payeeOf(w, 'staff', parseUuid(staffId, 'staffId'), 'operations');
    if (p.dept !== 'operations') throw invalid('only an Operations supervisor has cross-sales');
    const first = parseMonth(rawMonth);
    const rows = await this.prisma.$queryRaw<{ id: string; learner: string; plan_months: number | null; marked: boolean; awarded: boolean }[]>`
      select s.id::text, l.name as learner, s.plan_months,
             exists (select 1 from chat.payroll_cross_sell x where x.subscription_id = s.id) as marked,
             exists (select 1 from chat.payroll_award a where a.subscription_id = s.id) as awarded
        from chat.learner_subscription s
        join chat.learner l on l.id = s.learner_id
        join chat.learner_supervision v on v.learner_id = s.learner_id and v.supervisor_id = ${p.staffId}::uuid
       where s.voided_at is null and s.source in ('payment_request', 'instalment_plan') and chat.academy_month(s.created_at) = ${first}::date
         and exists (select 1 from chat.learner_subscription q
                      where q.learner_id = s.learner_id and q.voided_at is null and q.source in ('payment_request', 'instalment_plan', 'backfill')
                        and (q.created_at, q.id) < (s.created_at, s.id))
       order by s.created_at, s.id`;
    return {
      canInput: canInputFor(w.viewer, 'operations', { staffId: p.staffId, role: p.role }),
      subscriptions: rows.map((r) => ({ subscriptionId: r.id, learnerName: r.learner, planMonths: r.plan_months, marked: r.marked, awarded: r.awarded })),
    };
  }

  async set(actorId: string, body: Record<string, unknown>) {
    const w = await this.engine.gate(actorId);
    const subscriptionId = parseUuid(body.subscriptionId, 'subscriptionId');
    if (typeof body.marked !== 'boolean') throw invalid('marked must be true or false');
    const [s] = await this.prisma.$queryRaw<{ month: string; supervisor: string | null; later: boolean }[]>`
      select to_char(chat.academy_month(s.created_at), 'YYYY-MM-DD') as month,
             (select v.supervisor_id::text from chat.learner_supervision v where v.learner_id = s.learner_id) as supervisor,
             exists (select 1 from chat.learner_subscription q
                      where q.learner_id = s.learner_id and q.voided_at is null and q.source in ('payment_request', 'instalment_plan', 'backfill')
                        and (q.created_at, q.id) < (s.created_at, s.id)) as later
        from chat.learner_subscription s
       where s.id = ${subscriptionId}::uuid and s.voided_at is null and s.source in ('payment_request', 'instalment_plan') and s.organization_id = ${w.orgId}::uuid`;
    if (!s) throw invalid('that is not a paid subscription');
    if (!s.supervisor) throw invalid('the child has no supervisor to receive the bonus');
    const p = await this.engine.payeeOf(w, 'staff', s.supervisor, 'operations');
    if (p.dept !== 'operations' || !canInputFor(w.viewer, 'operations', { staffId: p.staffId, role: p.role })) throw forbidden('you do not mark cross-sales for this person');
    if (!s.later) throw invalid('a child\'s first paid subscription is a new subscriber, not a cross-sale');
    if (await this.engine.isLocked(w.orgId, s.month)) throw closed('that month is locked: it cannot change');
    const [paid] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.payroll_award where subscription_id = ${subscriptionId}::uuid`;
    if (paid) throw closed('a bonus was already paid on that subscription: take the payslip back first');
    await this.prisma.$transaction(async (tx) => {
      if (body.marked) {
        await tx.$executeRaw`insert into chat.payroll_cross_sell (subscription_id, marked_by) values (${subscriptionId}::uuid, ${w.staffId}::uuid) on conflict do nothing`;
      } else {
        await tx.$executeRaw`delete from chat.payroll_cross_sell where subscription_id = ${subscriptionId}::uuid`;
      }
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.cross_sell_marked', entity: 'learner_subscription', entityId: subscriptionId, after: { marked: body.marked }, reason: 'cross-sale marker' });
    });
    return { ok: true as const };
  }
}
