/**
 * New-student statistics, GET /trials/new-students/stats (NewStudentEnrolmentService.stats):
 * the date a student counts on (first enrolment; none = "no join date"), the supervisor filter,
 * and who may see what (the page's rule). Fixed dates, passed as the period: no test depends on today.
 * Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { NewStudentsService } from '../../src/new-students/new-students.service';
import { NewStudentEnrolmentService } from '../../src/new-students/enrolment.service';
import { OrgStructureService } from '../../src/org/org-structure.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const enrolment = new NewStudentEnrolmentService(
  g.prisma, g.authz, g.conversations, new NewStudentsService(g.prisma), lessons, scheduling,
  new OrgStructureService(g.prisma, g.authz, g.conversations, audit), audit,
);

jest.setTimeout(120_000);

const PERIOD = { source: 'all', from: '2026-12-01', to: '2026-12-31', compareFrom: '2026-11-01', compareTo: '2026-11-30' };
let s: Scenario;

/** An enrolment written as data (the triggers that check who entered what are not under test here). */
async function enrolAt(at: string, learnerIds: string[], kind: 'new_family' | 'added_children' = 'new_family') {
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
    g.prisma.$executeRawUnsafe(
      `insert into chat.student_enrolment (organization_id, family_id, contact_id, learner_ids, origin, kind, assigned_by, assigned_at)
       values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid[], 'intake', $4, $5::uuid, $6::timestamptz)`,
      s.familyId, s.parentId, learnerIds, kind, s.ownerId, at,
    ),
  ]);
}

async function refused(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}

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

describe('stats', () => {
  it('students with no enrolment have no join date: never new, reported apart', async () => {
    const r = await enrolment.stats(s.managerId, PERIOD);
    expect(r.period.current).toMatchObject({ families: 0, students: 0 });
    expect(r.noJoinDate).toEqual({ families: 1, students: 2 });
  });

  it('counts a family and its two students in the month of the first enrolment; a later add is a student, not a family', async () => {
    await enrolAt('2026-11-20T10:00:00Z', [s.learnerId]);
    await enrolAt('2026-12-10T10:00:00Z', [s.secondLearnerId], 'added_children');
    const nov = await enrolment.stats(s.managerId, { source: 'all', from: '2026-11-01', to: '2026-11-30' });
    expect(nov.period.current).toMatchObject({ families: 1, students: 1 });
    const dec = await enrolment.stats(s.managerId, PERIOD);
    expect(dec.period.current).toMatchObject({ families: 0, students: 1 });
    expect(dec.period.previous).toMatchObject({ families: 1, students: 1 });
    expect(dec.period.diff).toEqual({ families: -1, students: 0 });
  });

  it('the supervisor filter lists her students for the period, and the options are the supervisors in scope', async () => {
    await enrolAt('2026-12-10T10:00:00Z', [s.learnerId, s.secondLearnerId]);
    const r = await enrolment.stats(s.managerId, { ...PERIOD, supervisorId: s.ownerId });
    expect(r.period.current).toMatchObject({ families: 1, students: 2 });
    expect(r.people.map((p) => p.learnerId).sort()).toEqual([s.learnerId, s.secondLearnerId].sort());
    expect(r.supervisors.map((x) => x.id)).toContain(s.ownerId);
    const other = await enrolment.stats(s.managerId, { ...PERIOD, supervisorId: s.otherAdminId });
    expect(other.period.current).toMatchObject({ families: 0, students: 0 });
  });

  it('a supervisor sees only the children she supervises; someone outside Operations and Sales is refused', async () => {
    await enrolAt('2026-12-10T10:00:00Z', [s.learnerId, s.secondLearnerId]);
    const own = await enrolment.stats(s.ownerId, PERIOD);
    expect(own.period.current).toMatchObject({ families: 1, students: 2 });
    // A finance clerk is in neither Operations nor Sales.
    const outsider = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'fin_stats', 'finance', true)`, outsider);
    expect(await refused(enrolment.stats(outsider, PERIOD))).toBe(CommErrorCode.LESSON_DENIED);
  });

  it('refuses a bad day, a backwards period and a bad supervisor id', async () => {
    expect(await refused(enrolment.stats(s.managerId, { from: '2026-13-01' }))).toBe(CommErrorCode.VALIDATION);
    expect(await refused(enrolment.stats(s.managerId, { from: '2026-12-31', to: '2026-12-01' }))).toBe(CommErrorCode.VALIDATION);
    expect(await refused(enrolment.stats(s.managerId, { supervisorId: 'not-an-id' }))).toBe(CommErrorCode.VALIDATION);
  });

  it('source: an intake student with a live carried-over package is transferred, without one it is entered, and a trial is a trial', async () => {
    await enrolAt('2026-12-10T10:00:00Z', [s.learnerId]);
    // A trial needs its lesson: a prospect and a trial lesson, written as data.
    const prospectId = randomUUID();
    const trialLesson = { id: randomUUID() };
    await g.prisma.$transaction([
      g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
      g.prisma.$executeRawUnsafe(
        `insert into chat.trial_prospect (id, organization_id, display_name, created_by, owner_staff_id) values ($1::uuid, chat.default_organization_id(), 'prospect_stats', $2::uuid, $2::uuid)`,
        prospectId, s.ownerId,
      ),
      g.prisma.$executeRawUnsafe(
        `insert into chat.lesson (id, organization_id, kind, prospect_id, teacher_id, starts_at, ends_at, created_by_kind, created_by)
         values ($1::uuid, chat.default_organization_id(), 'trial', $2::uuid, $3::uuid, '2026-12-11T09:00:00Z', '2026-12-11T09:30:00Z', 'staff', $4::uuid)`,
        trialLesson.id, prospectId, s.teacherId, s.ownerId,
      ),
    ]);
    await g.prisma.$transaction([
      g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
      g.prisma.$executeRawUnsafe(
        `insert into chat.learner_subscription (organization_id, learner_id, family_id, plan_months, lessons_included, starts_on, source, created_by, lessons_used_before)
         values (chat.default_organization_id(), $1::uuid, $2::uuid, 3, 24, '2026-12-10', 'carried_over', $3::uuid, 6)`,
        s.learnerId, s.familyId, s.ownerId,
      ),
      g.prisma.$executeRawUnsafe(
        `insert into chat.student_enrolment (organization_id, lesson_id, family_id, contact_id, learner_ids, origin, kind, assigned_by, assigned_at)
         values (chat.default_organization_id(), $5::uuid, $1::uuid, $2::uuid, $3::uuid[], 'trial', 'added_children', $4::uuid, '2026-12-12T10:00:00Z')`,
        s.familyId, s.parentId, [s.secondLearnerId], s.ownerId, trialLesson.id,
      ),
    ]);
    // The trial child has no payment yet: not paid, so apart from the headline.
    const before = await enrolment.stats(s.managerId, PERIOD);
    expect(before.period.current.by.trial.students).toBe(0);
    expect(before.period.current.by.trial_unpaid.students).toBe(1);
    // Money arrives (a payment of the child): now the headline.
    await g.prisma.$executeRawUnsafe(
      `insert into chat.payment (organization_id, family_id, learner_id, method, amount_minor, currency, paid_on, recorded_by)
       values (chat.default_organization_id(), $1::uuid, $2::uuid, 'cash', 10000, 'EGP', '2026-12-13', $3::uuid)`,
      s.familyId, s.secondLearnerId, s.ownerId,
    );
    const r = await enrolment.stats(s.managerId, PERIOD);
    expect(r.period.current.by.transferred.students).toBe(1);
    expect(r.period.current.by.trial.students).toBe(1);
    expect(r.period.current.by.entered.students).toBe(0);
    // Asked for nothing, the answer is the headline alone: trial and paid.
    const { source: _all, ...noSource } = PERIOD;
    const headline = await enrolment.stats(s.managerId, noSource);
    expect(headline.scope.source).toBe('trial');
    expect(headline.period.current.students).toBe(1);
    // A voided payment is not money: the child goes back to "not paid yet".
    await g.prisma.$executeRawUnsafe(`update chat.payment set voided_at = now(), voided_by = $2::uuid, void_reason = 'test' where learner_id = $1::uuid`, s.secondLearnerId, s.ownerId);
    const voided = await enrolment.stats(s.managerId, PERIOD);
    expect(voided.period.current.by.trial_unpaid.students).toBe(1);
    expect(await refused(enrolment.stats(s.managerId, { source: 'bogus' }))).toBe(CommErrorCode.VALIDATION);
  });
});
