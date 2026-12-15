/**
 * PD-74 phase 1: birth and join dates and the greeting off switches, on the real schema.
 *
 *   A. only the super admin and managers: an admin, a teacher and a parent are refused (COMM.OCCASION_FORBIDDEN)
 *   B. the list reads every kind; joined_on is the backfilled day, the teacher file's day, or the created day
 *   C. editing: birth day + month (year optional), joined day, personal switch; one audit line per change; validation
 *   D. a student's birth date comes from the enrolment and is edited there (409 here); without one, day + month may be given
 *   E. a family's switch is visible on its parents and children, and audited
 *   F. isolation: another organization's people are not found
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { OccasionsService } from '../../src/occasions/occasions.service';
import { buildGraph, seed, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const occasions = new OccasionsService(prisma, g.identity, g.audit);

let s: Scenario;
let superId: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd74-%'`);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd74-%'`);
  s = await seed(prisma);
  superId = await seedSuperAdmin(prisma, 'sa_pd74');
});

describe('A. who may', () => {
  it('refuses an admin, a teacher and a parent on every route; the super admin and a manager pass', async () => {
    for (const who of [s.ownerId, s.teacherId, s.parentId]) {
      expect(await codeOf(occasions.list(who, {}))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
      expect(await codeOf(occasions.get(who, 'contact', s.parentId))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
      expect(await codeOf(occasions.update(who, 'contact', s.parentId, { optedOut: true }))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
      expect(await codeOf(occasions.setFamilyOptOut(who, s.familyId, { optedOut: true }))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
    }
    expect(await codeOf(occasions.list(superId, {}))).toBe('ok');
    expect(await codeOf(occasions.list(s.managerId, {}))).toBe('ok');
    expect(await prisma.personOccasion.count({ where: { optedOut: true } })).toBe(0);
  });

  it('an unknown actor is 401', async () => {
    expect(await codeOf(occasions.list(randomUUID(), {}))).toBe(CommErrorCode.UNKNOWN_ACTOR);
  });
});

describe('B. the list', () => {
  it('reads staff, teachers, parents and students; a join day only where a person entered one (never the created day)', async () => {
    const all = (await occasions.list(superId, { limit: 100 })).people;
    expect(new Set(all.map((p) => p.kind))).toEqual(new Set(['staff', 'teacher', 'contact', 'learner']));
    const parent = all.find((p) => p.id === s.parentId)!;
    expect(parent.joinedSource).toBeNull();
    expect(parent.joinedOn).toBeNull();
    expect(parent.birth).toBeNull();
    expect(parent.optedOut).toBe(false);
    expect((await occasions.list(superId, { kind: 'teacher' })).people.every((p) => p.kind === 'teacher')).toBe(true);
    expect((await occasions.list(superId, { q: 'parent_p' })).people.map((p) => p.name)).toEqual(['parent_p']);
  });

  it('a stored join day (the Teacher File, the student page, an administrator) is read as entered', async () => {
    await prisma.$executeRawUnsafe(
      `insert into chat.person_occasion (organization_id, teacher_id, joined_on, joined_source) select organization_id, id, '2024-03-05', 'admin' from chat.teacher where id = $1::uuid`,
      s.teacherId,
    );
    const t = await occasions.get(superId, 'teacher', s.teacherId);
    expect(t.joinedOn).toBe('2024-03-05');
    expect(t.joinedSource).toBe('admin');
  });
});

describe('C. editing', () => {
  it('sets a birthday without a year, then adds the year, then clears it; one audit line each', async () => {
    const a = await occasions.update(superId, 'contact', s.parentId, { birthMonth: 6, birthDay: 21 });
    expect(a.birth).toEqual({ month: 6, day: 21, year: null, source: 'profile' });
    const b = await occasions.update(superId, 'contact', s.parentId, { birthYear: 1988 });
    expect(b.birth).toEqual({ month: 6, day: 21, year: 1988, source: 'profile' });
    const c = await occasions.update(superId, 'contact', s.parentId, { birthMonth: null, birthDay: null, birthYear: null });
    expect(c.birth).toBeNull();
    const lines = await prisma.auditLog.findMany({ where: { action: 'occasion.person_updated', entityId: s.parentId }, orderBy: { id: 'asc' } });
    expect(lines).toHaveLength(3);
    expect(lines.every((l) => l.actorId === superId && l.reason.length > 0)).toBe(true);
  });

  it('sets a join day and the personal switch; the stored row carries who changed it', async () => {
    const r = await occasions.update(s.managerId, 'staff', s.ownerId, { joinedOn: '2025-01-10', optedOut: true });
    expect(r.joinedOn).toBe('2025-01-10');
    expect(r.joinedSource).toBe('admin');
    expect(r.optedOut).toBe(true);
    // Clearing it leaves none (no anniversary greeting), not the created day.
    const cleared = await occasions.update(s.managerId, 'staff', s.ownerId, { joinedOn: null });
    expect(cleared.joinedOn).toBeNull();
    expect(cleared.joinedSource).toBeNull();
    await occasions.update(s.managerId, 'staff', s.ownerId, { joinedOn: '2025-01-10' });
    const row = await prisma.personOccasion.findUniqueOrThrow({ where: { staffId: s.ownerId } });
    expect(row.updatedBy).toBe(s.managerId);
  });

  it('refuses malformed input and an empty change; nothing is written', async () => {
    for (const body of [{ birthMonth: 2, birthDay: 30 }, { birthMonth: 3 }, { joinedOn: '2999-01-01' }, { optedOut: 'yes' }, {}]) {
      expect(await codeOf(occasions.update(superId, 'contact', s.parentId, body))).toBe(CommErrorCode.OCCASION_INVALID);
    }
    expect(await codeOf(occasions.update(superId, 'robot', s.parentId, { optedOut: true }))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(await codeOf(occasions.update(superId, 'contact', 'not-a-uuid', { optedOut: true }))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
    expect(await prisma.personOccasion.count({ where: { contactId: s.parentId } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'occasion.person_updated' } })).toBe(0);
  });

  it('29 February is accepted and stored', async () => {
    const r = await occasions.update(superId, 'teacher', s.teacherId, { birthMonth: 2, birthDay: 29 });
    expect(r.birth).toMatchObject({ month: 2, day: 29 });
  });
});

describe('D. a student', () => {
  it('reads the enrolment birth date; editing it here is 409; day + month may be given when the enrolment has none', async () => {
    const before = await occasions.get(superId, 'learner', s.learnerId);
    expect(before.birth).toBeNull();
    await occasions.update(superId, 'learner', s.learnerId, { birthMonth: 9, birthDay: 4 });
    expect((await occasions.get(superId, 'learner', s.learnerId)).birth).toMatchObject({ month: 9, day: 4, source: 'profile' });

    const org = (await prisma.learner.findUniqueOrThrow({ where: { id: s.secondLearnerId }, select: { organizationId: true } })).organizationId;
    await prisma.$executeRawUnsafe(
      `insert into chat.learner_enrollment (learner_id, organization_id, birth_date, updated_by) values ($1::uuid, $2::uuid, '2015-07-30', $3::uuid)`,
      s.secondLearnerId, org, s.ownerId,
    );
    const fromEnrolment = await occasions.get(superId, 'learner', s.secondLearnerId);
    expect(fromEnrolment.birth).toEqual({ month: 7, day: 30, year: 2015, source: 'enrolment' });
    expect(await codeOf(occasions.update(superId, 'learner', s.secondLearnerId, { birthMonth: 1, birthDay: 1 }))).toBe(CommErrorCode.OCCASION_BIRTH_IN_ENROLMENT);
    // The switch is still this service's.
    expect((await occasions.update(superId, 'learner', s.secondLearnerId, { optedOut: true })).optedOut).toBe(true);
  });
});

describe('E. a family switch', () => {
  it('shows on its parents and children, is audited, and can be turned back on', async () => {
    expect(await occasions.setFamilyOptOut(superId, s.familyId, { optedOut: true })).toEqual({ familyId: s.familyId, optedOut: true });
    expect((await occasions.get(superId, 'contact', s.parentId)).familyOptedOut).toBe(true);
    expect((await occasions.get(superId, 'learner', s.learnerId)).familyOptedOut).toBe(true);
    expect((await occasions.list(superId, { optedOut: 'true' })).people.length).toBeGreaterThanOrEqual(3);
    await occasions.setFamilyOptOut(superId, s.familyId, { optedOut: false });
    expect((await occasions.get(superId, 'contact', s.parentId)).familyOptedOut).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: 'occasion.family_switch', entityId: s.familyId } })).toBe(2);
    expect(await codeOf(occasions.setFamilyOptOut(superId, randomUUID(), { optedOut: true }))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
  });
});

describe('F. isolation', () => {
  it("another organization's super admin finds none of these people", async () => {
    const orgId = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, 'pd74-other', 'pd74 other')`, orgId);
    const other = randomUUID();
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
      prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role, is_active) values ($1::uuid, $2::uuid, 'sa_other', 'super_admin', true)`, other, orgId),
    ]);
    expect(await codeOf(occasions.get(other, 'contact', s.parentId))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
    expect(await codeOf(occasions.update(other, 'contact', s.parentId, { optedOut: true }))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
    expect(await codeOf(occasions.setFamilyOptOut(other, s.familyId, { optedOut: true }))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
    expect((await occasions.list(other, {})).people.map((p) => p.name)).toEqual(['sa_other']);
  });
});
