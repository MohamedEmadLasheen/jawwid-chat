/**
 * New-student statistics (GET /trials/new-students/stats): the day a student
 * counts on is the day they JOINED -- a typed join day first, else their first
 * subscription when that one was paid -- and never the day they were entered.
 *
 *   1. a paid first subscription counts in its month; a carried-over / backfilled first credit does not
 *      (a later renewal of an old student is not a joining)
 *   2. a typed join day wins and moves the student (and the family) into that month
 *   3. students with no reliable day are reported apart, never in a month
 *   4. nobody sees a family they may not see; a supervisor outside the viewer's families is refused
 *   5. the month-by-month series and the previous-period comparison
 *
 * Fixed past dates, explicit ranges: nothing here depends on today. Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { NewStudentStatsService } from '../../src/new-students/new-students-stats.service';
import { buildGraph, seed, truncate, type Scenario } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';

jest.setTimeout(60_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const stats = new NewStudentStatsService(g.prisma, g.conversations, scheduling);

let s: Scenario;

const sql = (q: string, ...args: unknown[]) => g.prisma.$executeRawUnsafe(q, ...args);

/** A subscription created at a fixed instant: the ledger stamps created_at itself, so the guard is off for the one insert. */
async function sub(learnerId: string, at: string, source: 'instalment_plan' | 'backfill', voided = false) {
  const [l] = await g.prisma.$queryRawUnsafe<{ family_id: string; organization_id: string }[]>(
    `select family_id::text, organization_id::text from chat.learner where id = $1::uuid`, learnerId);
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(`alter table chat.learner_subscription disable trigger learner_subscription_guard`),
    g.prisma.$executeRawUnsafe(
      `insert into chat.learner_subscription (id, organization_id, learner_id, family_id, plan_months, lessons_included, starts_on, source, plan_ref, created_by, created_at, voided_at, void_reason)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, 12, $5::date, $6, $7::uuid, $8::uuid, $9::timestamptz, $10::timestamptz, $11)`,
      randomUUID(), l.organization_id, learnerId, l.family_id, at.slice(0, 10), source,
      source === 'instalment_plan' ? randomUUID() : null, source === 'instalment_plan' ? s.ownerId : null, at, voided ? at : null, voided ? 'refund' : null),
    g.prisma.$executeRawUnsafe(`alter table chat.learner_subscription enable trigger learner_subscription_guard`),
  ]);
}

async function typedJoinDay(learnerId: string, day: string) {
  await sql(
    `insert into chat.person_occasion (organization_id, learner_id, joined_on, joined_source, updated_by)
     values (chat.default_organization_id(), $1::uuid, $2::date, 'admin', $3::uuid)
     on conflict (learner_id) do update set joined_on = excluded.joined_on, joined_source = 'admin'`, learnerId, day, s.ownerId);
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

const MARCH = { from: '2026-03-01', to: '2026-03-31' };
const JANUARY = { from: '2026-01-01', to: '2026-01-31' };

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
});

describe('new-student statistics', () => {
  it('counts a paid first subscription in its month, and an old student whose first credit was carried over in no month', async () => {
    await sub(s.learnerId, '2026-03-10T09:00:00Z', 'instalment_plan');
    // Carried over first, paid later: an old student renewing, not a new one.
    await sub(s.secondLearnerId, '2026-03-01T09:00:00Z', 'backfill');
    await sub(s.secondLearnerId, '2026-03-20T09:00:00Z', 'instalment_plan');

    const r = await stats.stats(s.ownerId, { ...MARCH, months: '36' });
    expect(r.current).toEqual({ families: 1, students: 1 });
    expect(r.unknown).toMatchObject({ families: 0, students: 1 });
    expect(r.unknown.list.map((u) => u.learnerId)).toEqual([s.secondLearnerId]);
    expect(r.unknown.list[0]).toMatchObject({ canSetJoinDate: true });
    expect(r.months.find((m) => m.month === '2026-03')).toEqual({ month: '2026-03', families: 1, students: 1 });
  });

  it('a typed join day wins, and moves the student and the family into its month', async () => {
    await sub(s.learnerId, '2026-03-10T09:00:00Z', 'instalment_plan');
    await sub(s.secondLearnerId, '2026-03-01T09:00:00Z', 'backfill');
    await typedJoinDay(s.secondLearnerId, '2026-01-15');

    const r = await stats.stats(s.ownerId, { ...JANUARY, months: '36' });
    expect(r.current).toEqual({ families: 1, students: 1 });
    expect(r.families[0]!.students.map((x) => [x.learnerId, x.source])).toEqual([[s.secondLearnerId, 'typed']]);
    // The family joined in January with its first student; March's student is a student, not a new family.
    expect(await stats.stats(s.ownerId, MARCH).then((x) => x.current)).toEqual({ families: 0, students: 1 });
    expect((await stats.stats(s.ownerId, MARCH)).unknown).toMatchObject({ families: 0, students: 0 });
  });

  it('never counts a backfilled join day: it is the entry day, not the day they joined', async () => {
    await sql(
      `insert into chat.person_occasion (organization_id, learner_id, joined_on, joined_source)
       values (chat.default_organization_id(), $1::uuid, '2026-03-05'::date, 'backfill')`, s.learnerId);
    const r = await stats.stats(s.ownerId, MARCH);
    expect(r.current).toEqual({ families: 0, students: 0 });
    expect(r.unknown.list.map((u) => u.learnerId)).toContain(s.learnerId);
  });

  it('ignores a voided first payment and compares with the previous period of the same length', async () => {
    await sub(s.learnerId, '2026-03-10T09:00:00Z', 'instalment_plan', true);
    await sub(s.secondLearnerId, '2026-02-10T09:00:00Z', 'instalment_plan');
    const r = await stats.stats(s.ownerId, { from: '2026-03-01', to: '2026-03-31' });
    expect(r.current).toEqual({ families: 0, students: 0 });
    expect(r.previousRange).toEqual({ from: '2026-01-29', to: '2026-02-28' });
    expect(r.previous).toEqual({ families: 1, students: 1 });
    expect(r.unknown).toMatchObject({ students: 1 });
  });

  it('shows nothing of a family the viewer may not see, and refuses a supervisor outside their families', async () => {
    await sub(s.learnerId, '2026-03-10T09:00:00Z', 'instalment_plan');
    const other = await stats.stats(s.otherAdminId, MARCH);
    expect(other.current).toEqual({ families: 0, students: 0 });
    expect(other.unknown).toMatchObject({ students: 0 });
    expect(other.supervisors).toEqual([]);
    expect(await code(stats.stats(s.otherAdminId, { ...MARCH, supervisorId: s.ownerId }))).toBe(CommErrorCode.VALIDATION);

    // The supervisor filter narrows what the owner sees to that supervisor's children.
    const mine = await stats.stats(s.ownerId, { ...MARCH, supervisorId: s.ownerId });
    expect(mine.current).toEqual({ families: 1, students: 1 });
    expect(mine.supervisors.map((x) => x.id)).toContain(s.ownerId);
  });

  it('refuses an unreal day, a backwards range and a wrong month count', async () => {
    expect(await code(stats.stats(s.ownerId, { from: '2026-02-30', to: '2026-03-01' }))).toBe(CommErrorCode.VALIDATION);
    expect(await code(stats.stats(s.ownerId, { from: '2026-03-02', to: '2026-03-01' }))).toBe(CommErrorCode.VALIDATION);
    expect(await code(stats.stats(s.ownerId, { ...MARCH, months: '99' }))).toBe(CommErrorCode.VALIDATION);
  });
});
