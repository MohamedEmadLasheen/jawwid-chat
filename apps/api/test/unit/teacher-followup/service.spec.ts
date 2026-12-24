import { ActorKind, StaffRole } from '../../../src/communication/contracts/vocab';
import { CommError, CommErrorCode } from '../../../src/platform/errors';
import { TeacherFollowupService } from '../../../src/teacher-file/teacher-followup.service';

const ORG = '00000000-0000-4000-8000-000000000001';
const T1 = '00000000-0000-4000-8000-0000000000a1';
const T2 = '00000000-0000-4000-8000-0000000000a2';
const T3 = '00000000-0000-4000-8000-0000000000a3';
const STAFF_GONE = '00000000-0000-4000-8000-0000000000b9';
const MONTH = '2026-03';
// Mid-month fixtures, fixed dates (no today + N).
const D = (day: number, h = 10) => new Date(Date.UTC(2026, 2, day, h));
const end = (d: Date, m = 30) => new Date(d.getTime() + m * 60_000);

/** The chat.config row the flag reads: the staff list, or undefined for no row. */
const flag: { staff: string[] | undefined } = { staff: ['*'] };

type Bases = { superAdmin: boolean; teachers: boolean; operations: boolean };
const NONE: Bases = { superAdmin: false, teachers: false, operations: false };

function actor(role: StaffRole, kind: ActorKind = ActorKind.STAFF, id = '00000000-0000-4000-8000-0000000000c1') {
  return { actorId: id, kind, staffRole: role, isActive: true, organizationId: ORG };
}

function build(a: ReturnType<typeof actor>, bases: Bases, opsTeachers: string[] = []) {
  const lessons = [
    // T1: held+report 30, held+report 45, held without report, past no outcome, future, student apology, teacher no-show, trial, admin_cancelled
    { teacherId: T1, kind: 'regular', outcome: 'held', startsAt: D(2), endsAt: end(D(2), 30), report: { deletedAt: null } },
    { teacherId: T1, kind: 'regular', outcome: 'held', startsAt: D(3), endsAt: end(D(3), 45), report: { deletedAt: null } },
    { teacherId: T1, kind: 'regular', outcome: 'held', startsAt: D(4), endsAt: end(D(4)), report: { deletedAt: new Date() } },
    { teacherId: T1, kind: 'regular', outcome: null, startsAt: D(5), endsAt: end(D(5)), report: null },
    { id: 'ex-madeup', learnerId: 'l1', teacherId: T1, kind: 'regular', outcome: 'student_apology', startsAt: D(6), endsAt: end(D(6)), report: null },
    // excused with no make-up at all / with a make-up only booked / with a make-up held next month
    { id: 'ex-none', learnerId: 'l2', teacherId: T1, kind: 'regular', outcome: 'student_apology', startsAt: D(16), endsAt: end(D(16)), report: null },
    { id: 'ex-booked', learnerId: 'l1', teacherId: T1, kind: 'regular', outcome: 'student_apology', startsAt: D(17), endsAt: end(D(17)), report: null },
    { id: 'ex-next-month', learnerId: 'l2', teacherId: T1, kind: 'regular', outcome: 'student_apology', startsAt: D(18), endsAt: end(D(18)), report: null },
    { teacherId: T1, kind: 'regular', outcome: 'teacher_no_show', startsAt: D(7), endsAt: end(D(7)), report: null },
    { id: 'trial-sub', prospectId: 'p1', teacherId: T1, kind: 'trial', outcome: null, startsAt: D(8), endsAt: end(D(8)), report: null },
    { id: 'trial-not-sub', prospectId: 'p2', teacherId: T1, kind: 'trial', outcome: null, startsAt: D(19), endsAt: end(D(19)), report: null },
    { teacherId: T1, kind: 'regular', outcome: 'admin_cancelled', startsAt: D(9), endsAt: end(D(9)), report: null },
    // T2 one completed hour
    { teacherId: T2, kind: 'regular', outcome: 'held', startsAt: D(2), endsAt: end(D(2), 60), report: { deletedAt: null } },
    { id: 'ex-t2', teacherId: T2, kind: 'regular', outcome: 'student_apology', startsAt: D(20), endsAt: end(D(20)), report: null },
    // 23:30 Cairo (UTC+2, March before DST) on the last day: still March.
    { teacherId: T2, kind: 'regular', outcome: 'held', startsAt: new Date('2026-03-31T21:30:00Z'), endsAt: new Date('2026-03-31T22:00:00Z'), report: { deletedAt: null } },
  ];
  const teachers = [
    { id: T1, name: 'One', isActive: true, leftAt: null, organizationId: ORG },
    { id: T2, name: 'Two', isActive: true, leftAt: null, organizationId: ORG },
    { id: T3, name: 'Three', isActive: true, leftAt: null, organizationId: ORG },
  ];
  // Make-up lessons, by the excused lesson they replace (makeup_for). The held one in April belongs to a March excuse.
  const makeups = [
    { makeupFor: 'ex-madeup', outcome: 'held', startsAt: D(25) },
    { makeupFor: 'ex-booked', outcome: null },
    { makeupFor: 'ex-next-month', outcome: 'held', startsAt: new Date(Date.UTC(2026, 3, 2, 10)) },
    { makeupFor: 'ex-t2', outcome: 'student_no_show' },
  ];
  const subscribedTrials = ['trial-sub'];
  const inScope = (ids?: { in: string[] } | string, extra?: Array<{ id: string }>) => (t: { id: string }) =>
    (!ids || (typeof ids === 'string' ? ids === t.id : ids.in.includes(t.id))) && (extra ?? []).every((e) => e.id === t.id);
  const prisma: any = {
    config: { findUnique: jest.fn(async () => (flag.staff === undefined ? null : { value: { staff: flag.staff } })) },
    teacher: {
      findMany: jest.fn(async ({ where }: any) => teachers.filter(inScope(where.id, where.AND))),
      findUnique: jest.fn(async ({ where }: any) => teachers.find((t) => t.id === where.id) ?? null),
    },
    lesson: {
      findMany: jest.fn(async ({ where }: any) => {
        if (where.makeupFor) return makeups.filter((m) => m.outcome === where.outcome && where.makeupFor.in.includes(m.makeupFor));
        const ids = where.teacherId.in ?? [where.teacherId];
        const from = where.startsAt?.gte;
        const to = where.startsAt?.lt;
        return lessons.filter((l) => ids.includes(l.teacherId) && (!from || (l.startsAt >= from && l.startsAt < to)));
      }),
    },
    trialOutcome: { findMany: jest.fn(async ({ where }: any) => subscribedTrials.filter((id) => where.lessonId.in.includes(id)).map((lessonId) => ({ lessonId }))) },
    learner: { findMany: jest.fn(async () => [{ id: 'l1', name: 'Child One', purgedAt: null }, { id: 'l2', name: 'Child Two', purgedAt: null }]) },
    trialProspect: { findMany: jest.fn(async () => [{ id: 'p1', displayName: 'Prospect One' }, { id: 'p2', displayName: 'Prospect Two' }]) },
    teacherViolation: { findMany: jest.fn(async () => []) },
    teacherDayOff: { findMany: jest.fn(async () => [{ id: 'd1', teacherId: T1, day: new Date(Date.UTC(2026, 2, 12)), unpaid: false, reason: null, createdBy: STAFF_GONE }]) },
    teacherSupervisionEntry: {
      findMany: jest.fn(async ({ where }: any) =>
        where.refersTo
          ? [{ refersTo: 'voided' }]
          : [
              // authored by a purged account: author_erased, no created_by. Must still count.
              { id: 'c1', teacherId: T1, kind: 'complaint', body: 'x', createdAt: D(10), createdBy: null, authorErased: true, complaintSource: 'management', parentFeedbackId: null, conversationId: null, learnerId: null, familyId: null, trialProspectId: null },
              { id: 'voided', teacherId: T1, kind: 'complaint', body: 'y', createdAt: D(11), createdBy: null, authorErased: true, complaintSource: 'management', parentFeedbackId: null, conversationId: null, learnerId: null, familyId: null, trialProspectId: null },
              { id: 't1', teacherId: T1, kind: 'testimonial', body: 'z', createdAt: D(12), createdBy: STAFF_GONE, authorErased: false, testimonialSource: 'staff_observation', learnerId: null, familyId: null, trialProspectId: null },
            ],
      ),
    },
    parentFeedback: { findMany: jest.fn(async () => [{ id: 'p1', teacherId: T1, learnerId: 'l1', contactId: 'k1', status: 'received', body: 'thanks', createdAt: D(13) }]) },
    staff: { findMany: jest.fn(async () => []) }, // STAFF_GONE has no row: reads as a deleted account
    contact: { findMany: jest.fn(async () => [{ id: 'k1', name: 'Parent', purgedAt: null }]) },
    appreciationCertificate: { findMany: jest.fn(async () => [{ id: 'cert1', title: 'T', state: 'sent', requestedAt: D(14), requestedByStaff: null }]) },
  };
  const files: any = {
    teacherScope: {
      pageBases: jest.fn(async () => bases),
      operationsOnlyRows: jest.fn(async () => ({ teachers: { all: false, teacherIds: new Set(opsTeachers) }, whole: { all: false, teacherIds: new Set() }, learnerIds: new Set(['l1']), familyIds: new Set() })),
    },
  };
  const conversations: any = { requireActor: jest.fn(async () => a) };
  return { svc: new TeacherFollowupService(prisma, conversations, files), prisma, files };
}

const MANAGER = actor(StaffRole.MANAGER);
const TEACHERS_MGR: Bases = { ...NONE, teachers: true };

beforeEach(() => { flag.staff = ['*']; });

describe('flag', () => {
  it.each([undefined, [], ['  ']])('off (%p): data routes 404, access says disabled', async (v) => {
    flag.staff = v as string[] | undefined;
    const { svc } = build(MANAGER, TEACHERS_MGR);
    await expect(svc.month(MANAGER.actorId, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(svc.teacher(MANAGER.actorId, T1, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(svc.access(MANAGER.actorId)).resolves.toEqual({ enabled: false, canViewAll: false });
  });
  it('a list that does not name the caller is off for them, on for a listed account', async () => {
    flag.staff = ['someone-else'];
    const { svc } = build(MANAGER, TEACHERS_MGR);
    await expect(svc.month(MANAGER.actorId, MONTH)).rejects.toMatchObject({ status: 404 });
    flag.staff = ['x', MANAGER.actorId];
    await expect(svc.access(MANAGER.actorId)).resolves.toEqual({ enabled: true, canViewAll: true });
  });
});

describe('scope', () => {
  it.each([
    ['Teachers manager', MANAGER, TEACHERS_MGR, true],
    ['super admin', actor(StaffRole.SUPER_ADMIN), { superAdmin: true, teachers: true, operations: false }, true],
  ])('%s sees every teacher', async (_n, a, bases, all) => {
    const { svc } = build(a, bases);
    const r = await svc.month(a.actorId, MONTH);
    expect(r.rows.map((x) => x.teacherId).sort()).toEqual([T1, T2, T3]);
    await expect(svc.access(a.actorId)).resolves.toEqual({ enabled: true, canViewAll: all });
  });

  it('an Operations supervisor sees only their own teachers; another teacher is 404', async () => {
    const a = actor(StaffRole.ADMIN);
    const { svc } = build(a, { ...NONE, operations: true }, [T2]);
    const r = await svc.month(a.actorId, MONTH);
    expect(r.rows.map((x) => x.teacherId)).toEqual([T2]);
    await expect(svc.teacher(a.actorId, T1, MONTH)).rejects.toMatchObject({ status: 404 });
    await expect(svc.teacher(a.actorId, T2, MONTH)).resolves.toMatchObject({ teacher: { id: T2 } });
    await expect(svc.access(a.actorId)).resolves.toEqual({ enabled: true, canViewAll: false });
  });

  it.each([
    ['teacher', actor(StaffRole.ADMIN, ActorKind.TEACHER), NONE],
    ['parent', actor(StaffRole.ADMIN, ActorKind.CONTACT), NONE],
    ['unplaced staff', actor(StaffRole.ADMIN), NONE],
    ['Teachers member (not manager)', actor(StaffRole.ADMIN), TEACHERS_MGR],
  ])('%s is refused (403)', async (_n, a, bases) => {
    const { svc } = build(a, bases);
    await expect(svc.month(a.actorId, MONTH)).rejects.toMatchObject({ status: 403, code: CommErrorCode.TEACHER_FILE_DENIED });
    await expect(svc.teacher(a.actorId, T1, MONTH)).rejects.toBeInstanceOf(CommError);
    await expect(svc.access(a.actorId)).resolves.toMatchObject({ canViewAll: false });
  });
});

describe('month', () => {
  it('counts, never lists cancelled, noReport apart from completed, totals = sum of rows, zero rows kept', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const r = await svc.month(MANAGER.actorId, MONTH);
    expect(r).toMatchObject({ month: MONTH, timezone: 'Africa/Cairo', hoursBasis: 'scheduled' });
    const one = r.rows.find((x) => x.teacherId === T1)!;
    expect(one.completed).toEqual({ count: 2, minutes: 75 });
    expect(one).toMatchObject({ noReport: 2, upcoming: 0, trials: 2, studentApology: 4, teacherNoShow: 1, studentNoShow: 0, teacherApology: 0 });
    const two = r.rows.find((x) => x.teacherId === T2)!;
    expect(two.completed).toEqual({ count: 2, minutes: 90 }); // includes 23:30 Cairo on 31 March
    const three = r.rows.find((x) => x.teacherId === T3)!;
    expect(three.completed).toEqual({ count: 0, minutes: 0 });
    // totals are the sum of the rows, column by column
    const sum = (k: 'noReport' | 'complaints' | 'praise' | 'leaves') => r.rows.reduce((n, x) => n + x[k], 0);
    expect(r.totals.completed).toEqual({ count: 4, minutes: 165 });
    for (const k of ['noReport', 'complaints', 'praise', 'leaves'] as const) expect(r.totals[k]).toBe(sum(k));
    expect(JSON.stringify(r)).not.toMatch(/cancel/i);
  });

  it('made-up excuses: only a HELD make-up counts, tied to the excused lesson, never above the excuses', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const r = await svc.month(MANAGER.actorId, MONTH);
    const one = r.rows.find((x) => x.teacherId === T1)!;
    // 4 excused: made up (held), no make-up, make-up only booked, make-up held in the next month (still this month's excuse).
    expect(one.studentApology).toBe(4);
    expect(one.studentApologyMadeUp).toBe(2);
    // the other teacher's excuse has a make-up that was not held (a student no-show): not made up
    expect(r.rows.find((x) => x.teacherId === T2)!).toMatchObject({ studentApology: 1, studentApologyMadeUp: 0 });
    for (const x of r.rows) expect(x.studentApologyMadeUp).toBeLessThanOrEqual(x.studentApology);
    expect(r.totals.studentApologyMadeUp).toBe(2);
    expect(r.totals.studentApology).toBe(5);
  });

  it('subscribed trials: the trial lessons of the month whose student subscribed; totals equal the rows', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const r = await svc.month(MANAGER.actorId, MONTH);
    const one = r.rows.find((x) => x.teacherId === T1)!;
    expect(one).toMatchObject({ trials: 2, trialsSubscribed: 1 });
    expect(r.rows.find((x) => x.teacherId === T2)!).toMatchObject({ trials: 0, trialsSubscribed: 0 });
    for (const x of r.rows) expect(x.trialsSubscribed).toBeLessThanOrEqual(x.trials);
    expect(r.totals.trialsSubscribed).toBe(r.rows.reduce((n, x) => n + x.trialsSubscribed, 0));
    expect(r.totals.studentApologyMadeUp).toBe(r.rows.reduce((n, x) => n + x.studentApologyMadeUp, 0));
  });

  it('the teacher filter narrows rows AND totals; within an Operations supervisor\'s scope only', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const r = await svc.month(MANAGER.actorId, MONTH, T1);
    expect(r.rows.map((x) => x.teacherId)).toEqual([T1]);
    expect(r.totals).toMatchObject({ studentApology: 4, studentApologyMadeUp: 2, trials: 2, trialsSubscribed: 1 });
    expect((await svc.month(MANAGER.actorId, MONTH, 'not-an-id')).rows).toEqual([]);
    const a = actor(StaffRole.ADMIN);
    const ops = build(a, { ...NONE, operations: true }, [T2]);
    expect((await ops.svc.month(a.actorId, MONTH, T1)).rows).toEqual([]);
    expect((await ops.svc.month(a.actorId, MONTH, T2)).rows.map((x) => x.teacherId)).toEqual([T2]);
  });

  it('a record by a purged author is counted; a voided one is not', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const one = (await svc.month(MANAGER.actorId, MONTH)).rows.find((x) => x.teacherId === T1)!;
    expect(one.complaints).toBe(1); // c1 counted (author erased), 'voided' not
    expect(one.praise).toBe(2); // parent praise + staff testimonial
    expect(one.leaves).toBe(1);
  });

  it('rejects a malformed month with 400', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    await expect(svc.month(MANAGER.actorId, '2026-13')).rejects.toMatchObject({ status: 400 });
  });
});

describe('teacher month: the lists behind the numbers', () => {
  it('each list has the same total as the count, dated, with the student', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const month = (await svc.month(MANAGER.actorId, MONTH)).rows.find((x) => x.teacherId === T1)!;
    const r = await svc.teacher(MANAGER.actorId, T1, MONTH);
    expect(r.lists.studentApology.total).toBe(month.studentApology);
    expect(r.lists.madeUp.total).toBe(month.studentApologyMadeUp);
    expect(r.lists.subscribedTrials.total).toBe(month.trialsSubscribed);
    expect(r.lists.noReport.total).toBe(month.noReport);
    expect(r.lists.teacherNoShow.total).toBe(month.teacherNoShow);
    for (const l of Object.values(r.lists)) expect(l.items.length + l.hidden).toBe(l.total);
    expect(r.lists.subscribedTrials.items).toEqual([{ id: 'trial-sub', date: '2026-03-08', time: '12:00', student: 'Prospect One' }]);
    // a make-up held next month is listed under the EXCUSED lesson's date, with the day it was held
    expect(r.lists.madeUp.items).toEqual([
      { id: 'ex-madeup', date: '2026-03-06', time: '12:00', student: 'Child One', madeUpDate: '2026-03-25' },
      { id: 'ex-next-month', date: '2026-03-18', time: '12:00', student: 'Child Two', madeUpDate: '2026-04-02' },
    ]);
    expect(r.lists.studentApology.items.map((i) => i.id)).toEqual(['ex-madeup', 'ex-none', 'ex-booked', 'ex-next-month']);
  });

  it('an Operations supervisor sees only the lines of learners they may see; the rest is only counted', async () => {
    const a = actor(StaffRole.ADMIN);
    const { svc } = build(a, { ...NONE, operations: true }, [T1]); // their learners: l1 only
    const r = await svc.teacher(a.actorId, T1, MONTH);
    expect(r.lists.studentApology.total).toBe(4);
    expect(r.lists.studentApology.items.map((i) => i.student)).toEqual(['Child One', 'Child One']);
    expect(r.lists.studentApology.hidden).toBe(2);
    // trials are about prospects, which this supervisor cannot see: counted, never named
    expect(r.lists.subscribedTrials).toMatchObject({ total: 1, hidden: 1, items: [] });
    expect(JSON.stringify(r.lists)).not.toMatch(/Child Two|Prospect/);
  });
});

describe('teacher month', () => {
  it('groups by scheduled length and marks purged authors', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    const r = await svc.teacher(MANAGER.actorId, T1, MONTH);
    expect(r.lessons.completed).toEqual({
      groups: [{ minutes: 30, classes: 1, totalMinutes: 30 }, { minutes: 45, classes: 1, totalMinutes: 45 }],
      total: { classes: 2, totalMinutes: 75 },
    });
    expect(r.lessons.noReport.total.classes).toBe(2);
    expect(r.lessons.trial.total.classes).toBe(2);
    expect(r.complaints).toHaveLength(1);
    expect(r.complaints[0]).toMatchObject({ id: 'c1', authorDeleted: true, author: { name: 'حساب محذوف' } });
    expect(r.leaves[0]).toMatchObject({ authorDeleted: true }); // created_by points at a staff row that is gone
    expect(r.praise.map((p) => p.label).sort()).toEqual(['praise_parent', 'testimonial']);
    expect(r.praise.find((p) => p.label === 'praise_parent')).toMatchObject({ authorDeleted: false, author: { name: 'Parent' } });
    expect(r.apologies).toHaveLength(4);
    expect(r.certificates).toHaveLength(1);
    expect(r.missing).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/cancel/i);
  });

  it('an unknown or malformed teacher id is 404', async () => {
    const { svc } = build(MANAGER, TEACHERS_MGR);
    await expect(svc.teacher(MANAGER.actorId, 'nope', MONTH)).rejects.toMatchObject({ status: 404 });
  });
});
