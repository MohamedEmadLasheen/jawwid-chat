import type { PrismaService } from '../../src/platform/prisma.service';

/**
 * Working hours are record-only since 2026-12-12: nothing books against them. A spec that checks REPORTING (capacity,
 * the Teacher File's hours) writes the rows as plain data, as old data would be; a spec that needs a teacher in
 * another time zone gives her a work pattern in it (the zone of a weekly time comes from the pattern, else the academy).
 */
export async function recordHours(
  prisma: PrismaService, teacherId: string, by: string, timezone: string,
  windows: Array<{ weekday: number; start: number; end: number }>,
) {
  for (const w of windows) {
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_availability (organization_id, teacher_id, weekday, start_minute, end_minute, timezone, created_by, created_at)
       select organization_id, id, $2::smallint, $3::int, $4::int, $5, $6::uuid, timestamptz '2020-01-01' from chat.teacher where id = $1::uuid`,
      teacherId, w.weekday, w.start, w.end, timezone, by,
    );
  }
}

export async function setTeacherZone(prisma: PrismaService, teacherId: string, by: string, timezone: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_work_pattern (organization_id, teacher_id, category, timezone, valid_from, created_by)
     select organization_id, id, 'hourly', $2, current_date - 30, $3::uuid from chat.teacher where id = $1::uuid`,
    teacherId, timezone, by,
  );
}
