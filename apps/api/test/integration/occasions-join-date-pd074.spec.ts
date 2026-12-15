/**
 * PD-74 amendment: the join date to Jawwid is entered on the student page, by the child's supervisor (own students), managers
 * and the super admin (everyone); audited; never derived.
 *
 *   A. who may: the child's own supervisor, a manager; not another supervisor's child's, not a teacher, not a parent
 *   B. the Student Profile gives staff joinedOn and canEditDates; a teacher gets neither
 *   C. validation: a real day, not in the future, not before 1990; null clears
 *   D. one audit line per change (learner.enrollment_set) with before and after
 *   E. the same value is what Occasions reads
 */
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { EnrollmentService } from '../../src/lessons/enrollment.service';
import { OccasionsService } from '../../src/occasions/occasions.service';
import { buildGraph, seed, seedSuperAdmin, splitFamily, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const enrollment = new EnrollmentService(g.prisma, g.authz, g.conversations, lessons, scheduling, audit);
const occasions = new OccasionsService(g.prisma, g.identity, g.audit);

let s: Scenario;
const code = async (p: Promise<unknown>) => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  await splitFamily(g.prisma, s); // learner_m now belongs to admin_b (otherAdminId); learner_l stays with admin_a (ownerId)
});

describe('A and D. who may, and the audit line', () => {
  it("the child's own supervisor and a manager; not another supervisor's child (answered as not found), a teacher or a parent", async () => {
    const a = await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: '2025-09-01' });
    expect(a.joinedOn).toBe('2025-09-01');
    expect(await code(enrollment.setEnrollment(s.ownerId, s.secondLearnerId, { joinedOn: '2025-09-01' }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
    expect(await code(enrollment.setEnrollment(s.otherAdminId, s.learnerId, { joinedOn: '2025-09-01' }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
    expect((await enrollment.setEnrollment(s.otherAdminId, s.secondLearnerId, { joinedOn: '2025-10-02' })).joinedOn).toBe('2025-10-02');
    expect((await enrollment.setEnrollment(s.managerId, s.secondLearnerId, { joinedOn: '2025-10-03' })).joinedOn).toBe('2025-10-03');
    expect(await code(enrollment.setEnrollment(s.teacherId, s.learnerId, { joinedOn: '2025-09-01' }))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(enrollment.setEnrollment(s.parentId, s.learnerId, { joinedOn: '2025-09-01' }))).toBe(CommErrorCode.LESSON_DENIED);
    const lines = await g.prisma.auditLog.findMany({ where: { action: 'learner.enrollment_set', entityId: s.secondLearnerId }, orderBy: { id: 'asc' } });
    expect(lines).toHaveLength(2);
    expect((lines[1]!.after as { joinedOn: string }).joinedOn).toBe('2025-10-03');
    expect((lines[1]!.before as { joinedOn: string }).joinedOn).toBe('2025-10-02');
  });
});

describe('B. the Student Profile', () => {
  it('staff get the day and whether they may edit; a teacher gets neither', async () => {
    await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: '2025-09-01', birthDate: '2016-03-01' });
    const own = await enrollment.profile(s.ownerId, s.learnerId);
    expect(own).toMatchObject({ joinedOn: '2025-09-01', birthDate: '2016-03-01', canEditDates: true });
    const other = await enrollment.profile(s.otherAdminId, s.learnerId).catch((e) => e);
    // Another supervisor may not even open this child (or, if the scope reaches it, may not edit).
    if (!(other instanceof Error)) expect(other.canEditDates).toBe(false);
    const manager = await enrollment.profile(s.managerId, s.learnerId);
    expect(manager.canEditDates).toBe(true);
    const teacher = await enrollment.profile(s.teacherId, s.learnerId);
    expect(teacher).not.toHaveProperty('joinedOn');
    expect(teacher).not.toHaveProperty('canEditDates');
  });
});

describe('C. validation', () => {
  it('a real day, not in the future, not before 1990; null clears', async () => {
    for (const bad of ['2025-02-30', '2999-01-01', '1989-12-31', '01/09/2025', 5]) {
      expect(await code(enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: bad }))).toBe(CommErrorCode.VALIDATION);
    }
    await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: '2025-09-01' });
    const cleared = await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: null });
    expect(cleared.joinedOn).toBeNull();
    expect((await enrollment.profile(s.ownerId, s.learnerId)).joinedOn).toBeNull();
  });

  it('a package or course edit that does not send joinedOn leaves the day alone', async () => {
    await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: '2025-09-01' });
    await enrollment.setEnrollment(s.ownerId, s.learnerId, { packageLessons: 12 });
    expect((await enrollment.profile(s.ownerId, s.learnerId)).joinedOn).toBe('2025-09-01');
  });
});

describe('E. Occasions reads the same day', () => {
  it('the super admin sees what the supervisor entered', async () => {
    const superId = await seedSuperAdmin(g.prisma, 'sa_join');
    await enrollment.setEnrollment(s.ownerId, s.learnerId, { joinedOn: '2025-09-01' });
    const p = await occasions.get(superId, 'learner', s.learnerId);
    expect(p.joinedOn).toBe('2025-09-01');
    expect(p.joinedSource).toBe('admin');
  });
});
