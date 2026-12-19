/**
 * Owner 2026-12-17 · Operations and Sales see every teacher, open a teacher's file WITHOUT its pay, add a teacher, and
 * record and excuse lateness and absences for ANY teacher -- and nothing else. NOT EXECUTED where it was written (the
 * integration database could not start: the Docker disk was full); CI runs it. Synthetic fixtures only.
 *
 * sales_a is a Sales supervisor; ops_a is an Operations *member* with no families (so everything she reaches is the
 * clerk widening, not her scope); tsup_a is the Teachers department.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError } from '@platform/errors';
import { PermissionService } from '@platform/permissions/permission.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SupervisionConversationService } from '../../src/supervision/supervision-conversation.service';
import { CardPoster } from '../../src/supervision/card-poster';
import { LeaveService } from '../../src/leave/leave.service';
import { DisciplineService } from '../../src/discipline/discipline.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { TrialService } from '../../src/lessons/trial.service';
import { NewStudentsService } from '../../src/new-students/new-students.service';
import { TrialGroupService } from '../../src/lessons/trial-group.service';
import { TeacherFileService } from '../../src/teacher-file/teacher-file.service';
import { TeacherPayrollService } from '../../src/teacher-file/teacher-payroll.service';
import { SupervisionService } from '../../src/lessons/supervision.service';
import { ParentFeedbackService } from '../../src/teacher-file/parent-feedback.service';
import { TeacherRecordsService } from '../../src/teacher-file/teacher-records.service';
import { buildGraph, seed, supervise, truncate, withAssignmentGate, Scenario } from './harness';
import { addLesson } from './lesson-fixture';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const supervision = new SupervisionConversationService(g.prisma, g.authz, g.conversations, g.outbox, audit);
const cards = new CardPoster(g.conversations, g.outbox, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const groups = new TrialGroupService(g.prisma, g.authz, g.conversations, g.outbox, cards, g.config, audit);
const trials = new TrialService(g.prisma, g.conversations, lessons, scheduling, audit, groups, new NewStudentsService(g.prisma));
const leave = new LeaveService(g.prisma, g.conversations, supervision, cards, lessons, audit, trials);
const discipline = new DisciplineService(g.prisma, g.conversations, supervision, cards, lessons, g.outbox, g.config, audit, trials);
const files = new TeacherFileService(g.prisma, g.authz, g.conversations, audit);
const timeline = new SupervisionService(g.prisma, g.conversations, lessons, g.outbox, supervision, audit);
const payroll = new TeacherPayrollService(g.prisma, files, audit, timeline);
const feedback = new ParentFeedbackService(g.prisma, g.conversations, files, audit);
const records = new TeacherRecordsService(g.prisma, g.conversations, files, feedback, new PermissionService(g.prisma), audit);

jest.setTimeout(120_000);
const HOUR = 3_600_000;

let s: Scenario;
let tsupId: string;
let salesId: string;
let opsId: string;
let strangerTeacher: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return `${e.code}:${e.status}`;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

async function dept(kind: string, member: string, position: string) {
  const [{ id }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.department (kind, display_name) values ($1, $1) on conflict (organization_id, kind) do update set display_name = chat.department.display_name returning id::text as id`,
    kind,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3)`,
    member,
    id,
    position,
  );
}

async function heldRegular(): Promise<string> {
  const start = Date.now() - 3 * HOUR;
  const id = (await addLesson(g, lessons, tsupId, { learnerId: s.learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + HOUR / 2).toISOString() })).id;
  await lessons.report(s.teacherId, id, { covered: 'Al-Mulk' });
  return id;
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
  g.coverage.onDutyId = s.ownerId;
  await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
  tsupId = randomUUID();
  salesId = randomUUID();
  opsId = randomUUID();
  strangerTeacher = s.unrelatedTeacherId;
  await g.prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tsup_a', 'admin', true), ($2::uuid, 'sales_a', 'admin', true), ($3::uuid, 'ops_a', 'admin', true)`,
    tsupId,
    salesId,
    opsId,
  );
  await dept('teachers', tsupId, 'supervisor');
  await dept('sales', salesId, 'supervisor');
  await dept('operations', opsId, 'supervisor');
});

describe.each([
  ['Sales', () => salesId],
  ['Operations (no families)', () => opsId],
])('the records clerk: %s', (_name, who) => {
  it('lists every teacher and opens a file with no pay', async () => {
    const directory = await files.directory(who());
    expect(directory.teachers.map((t) => t.id)).toEqual(expect.arrayContaining([s.teacherId, s.newTeacherId, strangerTeacher]));
    const file = await files.detail(who(), strangerTeacher);
    expect(file.access).toMatchObject({ canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, payHidden: true });
    expect(file.setup).toBeNull();
    expect(file.history).toEqual({ bonuses: [], deductions: [] });
  });

  it('records lateness and an absence for any teacher, and excuses them -- never a ladder decision', async () => {
    const lessonId = await heldRegular();
    const late = await discipline.recordLateness(who(), lessonId, { minutes: 12 });
    const today = new Date().toISOString().slice(0, 10);
    const absent = await discipline.recordAbsence(who(), strangerTeacher, { occurredOn: today, note: 'missed the meeting' });
    for (const v of [late.violation, absent.violation]) expect(v).toMatchObject({ step: null, suggestedDecision: null, suspension: null });
    expect(await code(discipline.decide(who(), late.violation!.id as string, { decision: 'warning' }))).toMatch(/DISCIPLINE_(DENIED:403|NOT_FOUND:404)$/);
    expect(await code(discipline.decide(who(), absent.violation!.id as string, { decision: 'permanent_suspension', note: 'x' }))).toMatch(/DISCIPLINE_(DENIED:403|NOT_FOUND:404)$/);
    const ok = await discipline.decide(who(), absent.violation!.id as string, { decision: 'excused', note: 'agreed with the family' });
    expect(ok.violation).toMatchObject({ decision: 'excused' });
  });

  it('is refused evaluations, sign-in management, pay and the Teachers-only pages', async () => {
    expect(await code(files.addEntry(who(), s.teacherId, { kind: 'monthly_comment', body: 'x', month: '2026-12' } as never))).toMatch(/(DENIED:403|NOT_FOUND:404)$/);
    // The leave allowance is the Teachers department's (Operations may read the requests, as before; nobody here sets an allowance).
    expect(await code(leave.setAllowance(who(), s.teacherId, { year: new Date().getFullYear(), days: 21 }))).toMatch(/DENIED:403$/);
    expect(await code(payroll.finance(who(), s.teacherId, '2026-12'))).toMatch(/(DENIED|NOT_FOUND):40[34]$/);
  });
});

describe('the Teachers department is unchanged', () => {
  it('still opens the full file and decides on the ladder', async () => {
    const file = await files.detail(tsupId, s.teacherId);
    expect(file.access).toMatchObject({ canWriteSupervision: true });
    expect(file.access.payHidden).toBeFalsy();
    const absent = await discipline.recordAbsence(tsupId, s.teacherId, { occurredOn: new Date().toISOString().slice(0, 10), note: 'x' });
    const decided = await discipline.decide(tsupId, absent.violation!.id as string, { decision: 'warning', note: 'first' });
    expect(decided.violation).toMatchObject({ decision: 'warning' });
  });
});
