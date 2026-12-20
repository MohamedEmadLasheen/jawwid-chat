import type { PrismaClient } from '@prisma/client';

/**
 * The schedule and closed accounts (owner, 2026-12-20): the one-off pass behind `npm run schedule:closed-accounts`.
 *
 * The calendar hides every lesson of a closed account on its own (chat.calendar_lessons, migration 20261225200000): a deleted
 * child or family, a child stopped for good, a child whose package is locked. Lessons are records and are never deleted, so
 * what is left to clean is what could draw lessons again: an open weekly time (a series) of a deleted or stopped child, which
 * the worker would keep turning into lessons. This lists both, and only when asked ends those series.
 *
 * Output names no one: children and teachers by id, lessons by count and day.
 */
export type ClosedReason = 'deleted' | 'stopped' | 'package_locked';

export interface HiddenGroup {
  reason: ClosedReason;
  learnerId: string;
  teacherId: string | null;
  lessons: number;
  /** Of them, still to come. */
  upcoming: number;
  firstDay: string;
  lastDay: string;
}

/** The lessons the schedule no longer draws, by child and reason (a lesson with no outcome in the day it would have been taught). */
export async function listHiddenLessons(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<HiddenGroup[]> {
  const rows = await prisma.$queryRaw<Array<{ reason: ClosedReason; learner_id: string; teacher_id: string | null; lessons: number; upcoming: number; first_day: string; last_day: string }>>`
    WITH hidden AS (
      SELECT l.*, CASE
               WHEN n.purged_at IS NOT NULL OR f.purged_at IS NOT NULL THEN 'deleted'
               WHEN EXISTS (SELECT 1 FROM chat.learner_suspension s WHERE s.learner_id = l.learner_id AND s.kind = 'permanent' AND s.status = 'active'
                              AND s.starts_on <= (l.starts_at AT TIME ZONE 'Africa/Cairo')::date) THEN 'stopped'
               WHEN EXISTS (SELECT 1 FROM chat.package_lock p WHERE p.learner_id = l.learner_id AND p.state = 'locked'
                              AND l.outcome IS NULL AND l.kind <> 'trial' AND l.starts_at >= p.locked_at) THEN 'package_locked'
             END AS reason
        FROM chat.lesson l
        JOIN chat.learner n ON n.id = l.learner_id
        LEFT JOIN chat.family f ON f.id = n.family_id
       WHERE chat.calendar_status(l.kind, l.outcome) <> 'void')
    SELECT h.reason, h.learner_id::text AS learner_id, h.teacher_id::text AS teacher_id, count(*)::int AS lessons,
           count(*) FILTER (WHERE h.starts_at > now())::int AS upcoming,
           to_char(min(h.starts_at AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS first_day,
           to_char(max(h.starts_at AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS last_day
      FROM hidden h WHERE h.reason IS NOT NULL
     GROUP BY 1, 2, 3 ORDER BY 1, 2`;
  return rows.map((r) => ({
    reason: r.reason, learnerId: r.learner_id, teacherId: r.teacher_id, lessons: r.lessons, upcoming: r.upcoming, firstDay: r.first_day, lastDay: r.last_day,
  }));
}

export interface StraySeries {
  slotId: string;
  learnerId: string;
  reason: 'deleted' | 'stopped';
}

/** Open weekly times of a deleted or stopped child: what would still be turned into lessons. */
export async function listStraySeries(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<StraySeries[]> {
  const rows = await prisma.$queryRaw<Array<{ slot_id: string; learner_id: string; reason: 'deleted' | 'stopped' }>>`
    SELECT s.id::text AS slot_id, s.learner_id::text AS learner_id,
           CASE WHEN n.purged_at IS NOT NULL OR f.purged_at IS NOT NULL THEN 'deleted' ELSE 'stopped' END AS reason
      FROM chat.learner_schedule_slot s
      JOIN chat.learner n ON n.id = s.learner_id
      LEFT JOIN chat.family f ON f.id = n.family_id
     WHERE s.valid_to IS NULL
       AND (n.purged_at IS NOT NULL OR f.purged_at IS NOT NULL
            OR EXISTS (SELECT 1 FROM chat.learner_suspension x WHERE x.learner_id = s.learner_id AND x.kind = 'permanent' AND x.status = 'active'))
     ORDER BY s.id`;
  return rows.map((r) => ({ slotId: r.slot_id, learnerId: r.learner_id, reason: r.reason }));
}

/** End those series today (the weekly time stays as history; no lesson is touched). Returns how many were ended. */
export async function endStraySeries(prisma: PrismaClient, slotIds: readonly string[]): Promise<number> {
  if (slotIds.length === 0) return 0;
  return prisma.$executeRaw`
    UPDATE chat.learner_schedule_slot SET valid_to = greatest(valid_from, (now() AT TIME ZONE 'Africa/Cairo')::date)
     WHERE id = ANY (${slotIds as string[]}::uuid[]) AND valid_to IS NULL`;
}
