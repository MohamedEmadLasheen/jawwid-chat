/**
 * Teachers department monthly follow-up, GET /teacher-followup/* (service level, real database).
 *
 *   month     a lesson counts in the Cairo month it STARTED (23:30 on the 31st is that month, 00:30 on the 1st is the next);
 *             the buckets never overlap; cancelled/rescheduled lessons appear nowhere; a held lesson without a live report
 *             is "no report", not completed
 *   records   lateness, leaves, complaints, praise and certificates are read from the existing tables; a record whose
 *             author account was purged (author_erased) counts like any other
 *   scope     the Teachers manager and the super admin see every teacher; an Operations supervisor only their own;
 *             anyone else is refused
 *   flag      chat.config feature.teachers_followup: no row = off (404), a staff list = on for those ids only
 *
 * Synthetic fixtures only (G-16). Outcomes and records are written as data, triggers off for that statement.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { TeacherScopeService } from '@platform/teacher-scope';
import { TeacherFileService } from '../../src/teacher-file/teacher-file.service';
import { TeacherFollowupService } from '../../src/teacher-file/teacher-followup.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const scope = new TeacherScopeService(g.prisma);
const files = new TeacherFileService(g.prisma, g.authz, g.conversations, audit, scope);
const followup = new TeacherFollowupService(g.prisma, g.conversations, files);

jest.setTimeout(120_000);

const FLAG = 'feature.teachers_followup';
const MONTH = '2026-03';
let s: Scenario;
let tmgr: string;
let sa: string;
let finance: string;
/** A child of teacher_c supervised by admin_b (otherAdminId): makes teacher_c one of that supervisor's own teachers. */
let learnerN: string;

async function setFlag(staff: string[] | null) {
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key = $1`, FLAG);
  if (staff) await g.prisma.$executeRawUnsafe(`insert into chat.config (key, value) values ($1, $2::jsonb)`, FLAG, JSON.stringify({ staff }));
}

/** A lesson at an exact instant (UTC ISO), with an optional outcome and live report. Written as data. */
async function lesson(o: { teacherId: string; learnerId: string; startsAtUtc: string; minutes?: number; outcome?: string | null; report?: boolean }): Promise<string> {
  const [{ id }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.lesson (organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by, created_by_kind)
     values (chat.default_organization_id(), $1::uuid, $2::uuid, 'regular', $3::timestamptz, $3::timestamptz + make_interval(mins => $4::int), $5::uuid, 'staff')
     returning id::text as id`,
    o.learnerId, o.teacherId, o.startsAtUtc, o.minutes ?? 30, s.managerId,
  );
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
    ...(o.outcome
      ? [
          g.prisma.$executeRawUnsafe(
            `update chat.lesson set outcome = $2, outcome_by_kind = 'staff', outcome_by = $3::uuid, outcome_at = now(), outcome_note = 'fixture',
                    apology_timing = case when $2 = 'student_apology' then 'after_start' end where id = $1::uuid`,
            id, o.outcome, s.managerId,
          ),
        ]
      : []),
    ...(o.report
      ? [
          g.prisma.$executeRawUnsafe(
            `insert into chat.lesson_report (lesson_id, organization_id, teacher_id, entered_by, covered_topics) values ($1::uuid, chat.default_organization_id(), $2::uuid, $2::uuid, ARRAY['fixture'])`,
            id, o.teacherId,
          ),
        ]
      : []),
  ]);
  return id;
}

async function asData(...sql: Array<[string, ...unknown[]]>) {
  await g.prisma.$transaction([g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`), ...sql.map(([q, ...a]) => g.prisma.$executeRawUnsafe(q, ...a))]);
}

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key = $1`, FLAG).catch(() => undefined);
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  [tmgr, sa, finance, learnerN] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await g.prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tmgr_f', 'manager', true), ($2::uuid, 'fin_f', 'finance', true)`,
    tmgr, finance,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department (kind, display_name, manager_id) values ('teachers', 'teachers', $1::uuid)`, tmgr,
  );
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
    g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'sa_f', 'super_admin', true)`, sa),
  ]);
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(`select set_config('chat.syncing_assignment', 'on', true)`),
    g.prisma.$executeRawUnsafe(`insert into chat.learner (id, family_id, name, teacher_id) values ($1::uuid, $2::uuid, 'learner_n', $3::uuid)`, learnerN, s.familyId, s.teacherId),
  ]);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)`,
    learnerN, s.otherAdminId, s.managerId,
  );
  await setFlag(['*']);
});

describe('the month, per teacher, from real rows', () => {
  beforeEach(async () => {
    const T = s.teacherId;
    const L = s.learnerId;
    // Cairo is UTC+2 in March 2026.
    const heldLate = await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-02T08:00:00Z', minutes: 30, outcome: 'held', report: true });
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-03T08:00:00Z', minutes: 60, outcome: 'held', report: true });
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-04T08:00:00Z', minutes: 30, outcome: 'held' }); // no report
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-05T08:00:00Z', minutes: 30 }); // past, no outcome
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-06T08:00:00Z', outcome: 'student_apology' });
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-07T08:00:00Z', outcome: 'teacher_no_show' });
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-08T08:00:00Z', outcome: 'admin_cancelled' }); // appears nowhere
    // 23:30 Cairo on the 31st: still March. 00:30 Cairo on the 1st: April.
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-31T21:30:00Z', minutes: 45, outcome: 'held', report: true });
    await lesson({ teacherId: T, learnerId: L, startsAtUtc: '2026-03-31T22:30:00Z', minutes: 30, outcome: 'held', report: true });
    // Records: a late arrival, a day off, a complaint and a testimonial whose authors were purged (no account any more).
    await asData(
      [`insert into chat.teacher_violation (organization_id, teacher_id, lesson_id, kind, occurred_at, month, late_minutes, recorded_by) values (chat.default_organization_id(), $1::uuid, $3::uuid, 'late', '2026-03-02T08:00:00Z', '2026-03-01', 7, $2::uuid)`, T, s.managerId, heldLate],
      [`insert into chat.teacher_day_off (organization_id, teacher_id, day, created_by) values (chat.default_organization_id(), $1::uuid, '2026-03-12', $2::uuid)`, T, s.managerId],
      [`insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_at, author_erased, complaint_source) values (chat.default_organization_id(), $1::uuid, 'complaint', 'late reply', '2026-03-14T08:00:00Z', true, 'management')`, T],
      [`insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_at, author_erased, testimonial_source) values (chat.default_organization_id(), $1::uuid, 'testimonial', 'well taught', '2026-03-15T08:00:00Z', true, 'staff_observation')`, T],
    );
  });

  it('counts every bucket once, in the month the lesson started, and shows purged authors like any other', async () => {
    const r = await followup.month(tmgr, MONTH);
    const row = r.rows.find((x) => x.teacherId === s.teacherId)!;
    expect(row.completed).toEqual({ count: 3, minutes: 30 + 60 + 45 });
    expect(row).toMatchObject({ noReport: 2, studentApology: 1, teacherNoShow: 1, studentNoShow: 0, teacherApology: 0, trials: 0, upcoming: 0, lateness: 1, leaves: 1, complaints: 1, praise: 1 });
    expect(JSON.stringify(r)).not.toMatch(/cancel/i);
    expect(r.hoursBasis).toBe('scheduled');
    expect(r.totals.completed).toEqual({ count: 3, minutes: 135 });
    // Every teacher is a row.
    expect(r.rows.length).toBeGreaterThanOrEqual(2);
    // The next month holds the 00:30 lesson and nothing of March.
    const april = await followup.month(tmgr, '2026-04');
    expect(april.rows.find((x) => x.teacherId === s.teacherId)!.completed).toEqual({ count: 1, minutes: 30 });
  });

  it("one teacher's month: lessons grouped by length with a total, records listed, a purged author named as deleted", async () => {
    const r = await followup.teacher(tmgr, s.teacherId, MONTH);
    expect(r.lessons.completed.groups).toEqual([
      { minutes: 30, classes: 1, totalMinutes: 30 },
      { minutes: 45, classes: 1, totalMinutes: 45 },
      { minutes: 60, classes: 1, totalMinutes: 60 },
    ]);
    expect(r.lessons.completed.total).toEqual({ classes: 3, totalMinutes: 135 });
    expect(r.lessons.noReport.total.classes).toBe(2);
    expect(r.lateness).toHaveLength(1);
    expect(r.leaves).toHaveLength(1);
    expect(r.apologies).toHaveLength(1);
    expect(r.complaints).toHaveLength(1);
    expect(r.complaints[0]).toMatchObject({ authorDeleted: true, author: { name: 'حساب محذوف' } });
    expect(r.praise).toHaveLength(1);
    expect(r.missing).toEqual([]);
  });
});

describe('who may read', () => {
  it('the super admin and the Teachers manager see every teacher; an Operations supervisor only their own; others are refused', async () => {
    const all = (await followup.month(sa, MONTH)).rows.map((x) => x.teacherId).sort();
    expect((await followup.month(tmgr, MONTH)).rows.map((x) => x.teacherId).sort()).toEqual(all);
    expect(all).toEqual(expect.arrayContaining([s.teacherId, s.newTeacherId]));

    const ops = await followup.month(s.otherAdminId, MONTH);
    expect(ops.rows.map((x) => x.teacherId)).toEqual([s.teacherId]);
    await expect(followup.teacher(s.otherAdminId, s.newTeacherId, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(followup.teacher(s.otherAdminId, s.teacherId, MONTH)).resolves.toMatchObject({ teacher: { id: s.teacherId } });

    await expect(followup.month(finance, MONTH)).rejects.toMatchObject({ status: 403 });
    await expect(followup.access(tmgr)).resolves.toEqual({ enabled: true, canViewAll: true });
    await expect(followup.access(s.otherAdminId)).resolves.toEqual({ enabled: true, canViewAll: false });
  });
});

describe('the flag', () => {
  it('no row is off for everyone; a staff list is on only for those ids', async () => {
    await setFlag(null);
    await expect(followup.month(tmgr, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(followup.access(tmgr)).resolves.toEqual({ enabled: false, canViewAll: false });
    await setFlag([sa]);
    await expect(followup.month(tmgr, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(followup.month(sa, MONTH)).resolves.toMatchObject({ month: MONTH });
  });
});
