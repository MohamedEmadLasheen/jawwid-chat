import type { PrismaClient } from '@prisma/client';

/**
 * The schedule and closed accounts (owner, 2026-12-20): the one-off pass behind `npm run schedule:closed-accounts`.
 *
 * The calendar hides every lesson of a closed account on its own (chat.calendar_lessons, migration 20261225200000): a deleted
 * child or family, a child stopped for good, a child whose package is locked. Owner decision (2026-12-20): a permanently
 * deleted account takes ALL its lessons and weekly times with it, taught or not. "Delete account completely" now does that
 * (20261225210000); this pass does it for the accounts deleted before. Stopped and locked children are only listed: their
 * lessons are not deleted.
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

export interface DeletedAccountLessons {
  applied: boolean;
  rows: number;
  /** Rows by table: the lessons, their weekly times and everything that hangs on them. */
  tables: Record<string, number>;
}

/** What deleting the lessons and weekly times of already-deleted accounts would remove (writes nothing). */
export async function countDeletedAccountLessons(prisma: Pick<PrismaClient, '$queryRaw'>): Promise<DeletedAccountLessons> {
  const rows = await prisma.$queryRaw<Array<{ r: DeletedAccountLessons }>>`SELECT chat.purge_closed_account_lessons(false) AS r`;
  return rows[0]!.r;
}

/** Delete them, in one transaction (the database function switches the "lessons are kept" guards off inside it and on again). */
export async function deleteDeletedAccountLessons(prisma: PrismaClient): Promise<DeletedAccountLessons> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ r: DeletedAccountLessons }>>`SELECT chat.purge_closed_account_lessons(true) AS r`;
    return rows[0]!.r;
  });
}
