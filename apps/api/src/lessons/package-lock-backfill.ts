import type { PrismaClient } from '@prisma/client';

/**
 * Group package lock (owner, 2026-12-20): the one-off pass behind `npm run package-lock:backfill`. The lock is set by the report
 * of a package's last lesson, so a package that had already ended before the lock existed has none. This lists the groups that
 * are running although their package is over (no lessons left, no exceptional lessons, not locked) and, only when asked,
 * locks them through the same database function a lesson report uses, in one transaction per child.
 *
 * Children are named by id only: no names, no family detail in the output.
 */
export interface EndedPackage {
  learnerId: string;
  balance: number;
  lessonsIncluded: number | null;
}

export async function listEndedPackages(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<EndedPackage[]> {
  const rows = await prisma.$queryRaw<Array<{ learner_id: string; balance: number; included: number | null }>>`
    SELECT l.id::text AS learner_id, a.balance,
           (SELECT sum(s.lessons_included)::int FROM chat.learner_subscription s WHERE s.learner_id = l.id AND s.voided_at IS NULL) AS included
      FROM chat.learner l
      CROSS JOIN LATERAL chat.compute_learner_access(l.id) a
     WHERE EXISTS (SELECT 1 FROM chat.learner_subscription s WHERE s.learner_id = l.id AND s.voided_at IS NULL)
       AND a.balance IS NOT NULL AND a.balance <= 0
       AND NOT EXISTS (SELECT 1 FROM chat.package_lock k WHERE k.learner_id = l.id AND k.state = 'locked')
       AND chat.package_extras_left(l.id) = 0
     ORDER BY l.id`;
  return rows.map((r) => ({ learnerId: r.learner_id, balance: r.balance, lessonsIncluded: r.included }));
}

/** Lock them (the package-ended event follows: the worker posts the card and sends the pushes). Returns how many locked. */
export async function lockEndedPackages(prisma: PrismaClient, learnerIds: readonly string[]): Promise<number> {
  let locked = 0;
  for (const id of learnerIds) {
    const state = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ state: string | null }>>`SELECT chat.refresh_package_lock(${id}::uuid, true) AS state`;
      await tx.$queryRaw`SELECT chat.refresh_learner_access(${id}::uuid)`;
      return rows[0]?.state ?? null;
    });
    if (state === 'locked') locked += 1;
  }
  return locked;
}
