import type { PrismaService } from '../../platform/prisma.service';
import { academyToday, currentOf, standingInOrder } from '../../billing/subscription-reads';

const IN_CHUNK = 500;

/**
 * The subscription plan(s) of each family, as the student page shows them: the CURRENT subscription of each child, read
 * from the ledger (chat.learner_subscription) by the same `currentOf(standingInOrder(...))` the page uses -- the one running
 * today, else the next, never a voided one. A family with children on different plans has each of them.
 *
 * Only a family none of whose children has a ledger subscription falls back to the plan typed on the family itself
 * (chat.family.subscription_plan_months), so a family that only ever had that keeps matching. Nothing else changes.
 *
 * The audience screens (notification composer, stories, scheduled sends) all count and resolve through this one function.
 */
export async function familyPlans(
  prisma: PrismaService,
  org: string | undefined,
  onlyFamilies?: readonly string[] | null,
): Promise<Map<string, number[]>> {
  const result = new Map<string, number[]>();
  const typed = new Map<string, number | null>();
  const where = { ...(org ? { organizationId: org } : {}) };
  const ids = onlyFamilies ? [...onlyFamilies] : null;
  const parts: Array<string[] | null> = ids ? chunk(ids) : [null];
  const today = await academyToday(prisma);
  for (const part of parts) {
    const famWhere = part ? { ...where, id: { in: part } } : where;
    const families = await prisma.family.findMany({ where: famWhere, select: { id: true, subscriptionPlanMonths: true } });
    for (const f of families) typed.set(f.id, f.subscriptionPlanMonths);
    const rows = await prisma.learnerSubscription.findMany({
      where: { ...where, voidedAt: null, ...(part ? { familyId: { in: part } } : {}) },
    });
    const byLearner = new Map<string, typeof rows>();
    for (const r of rows) byLearner.set(r.learnerId, [...(byLearner.get(r.learnerId) ?? []), r]);
    for (const learnerRows of byLearner.values()) {
      const cur = currentOf(standingInOrder(learnerRows), today);
      if (!cur || cur.planMonths === null) continue;
      const list = result.get(cur.familyId) ?? [];
      if (!list.includes(cur.planMonths)) list.push(cur.planMonths);
      result.set(cur.familyId, list);
    }
  }
  for (const [familyId, plan] of typed) {
    if (!result.has(familyId) && plan !== null) result.set(familyId, [plan]);
    if (!result.has(familyId)) result.set(familyId, []);
  }
  return result;
}

function chunk(ids: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK) out.push(ids.slice(i, i + IN_CHUNK));
  return out.length ? out : [[]];
}
