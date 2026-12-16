import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../platform/prisma.service';

/**
 * What a LIST of a child's lessons shows: real lessons only. A `rescheduled` row is a lesson that was moved (the new
 * row names it in `moved_from`) or a slot's old weekly time that was replaced; it stays in the database as history
 * and for counting, but it is not a lesson anyone attends, so no list shows it. NULL-safe (`outcome <> x` drops NULL).
 */
export const NOT_A_MOVED_ORIGINAL: Prisma.LessonWhereInput = { OR: [{ outcome: null }, { outcome: { not: 'rescheduled' } }] };

/**
 * The ids of `suspended` rows (a pause, a payment hold) whose slot and start time a live lesson holds again: history,
 * not a second lesson at that time. A `rescheduled` sibling is not live, so a slot with only a pause and a moved row
 * still shows its pause once.
 */
export async function supersededSuspended(
  prisma: PrismaService,
  scope: { organizationId: string; learnerId?: string; from: Date; to: Date },
): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT h.id::text FROM chat.lesson h
     WHERE h.organization_id = ${scope.organizationId}::uuid
       AND (${scope.learnerId ?? null}::uuid IS NULL OR h.learner_id = ${scope.learnerId ?? null}::uuid)
       AND h.outcome = 'suspended'
       AND h.starts_at >= ${scope.from} AND h.starts_at < ${scope.to}
       AND EXISTS (SELECT 1 FROM chat.lesson x
                    WHERE x.schedule_slot_id = h.schedule_slot_id AND x.starts_at = h.starts_at
                      AND x.id <> h.id AND (x.outcome IS NULL OR x.outcome NOT IN ('suspended', 'rescheduled')))`;
  return rows.map((r) => r.id);
}
