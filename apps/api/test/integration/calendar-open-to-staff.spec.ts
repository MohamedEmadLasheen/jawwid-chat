/**
 * Owner, 2026-12-15: the Academy calendar is every staff member's to OPEN -- all teachers, all students, named -- while
 * CHANGING a lesson stays exactly who changes it today, and Sales moves and cancels TRIALS only.
 *
 *   1. every staff role reads the whole calendar and sees each student by name; a teacher and a parent do not
 *   2. each lesson says whether THIS viewer may change it (the page hides the buttons from everyone else)
 *   3. the server refuses a read-only viewer's change (a paid lesson's move, a weekly time) for Sales and the rest
 *   4. Sales -- and the Sales Manager -- move and cancel any trial, with the trial's own validation and audit
 *
 * Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { CalendarService } from '../../src/calendar/calendar.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { StatsService } from '../../src/lessons/stats.service';
import { TrialService } from '../../src/lessons/trial.service';
import { TrialGroupService } from '../../src/lessons/trial-group.service';
import { CardPoster } from '../../src/supervision/card-poster';
import { NewStudentsService } from '../../src/new-students/new-students.service';
import { activateBackup, buildGraph, seed, seedManagerOf, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const calendar = new CalendarService(g.prisma, g.conversations, lessons, g.config);
const cards = new CardPoster(g.conversations, g.outbox, audit);
const groups = new TrialGroupService(g.prisma, g.authz, g.conversations, g.outbox, cards, g.config, audit);
const trials = new TrialService(g.prisma, g.conversations, lessons, scheduling, audit, groups, new NewStudentsService(g.prisma));
const stats = new StatsService(g.prisma, g.conversations, lessons, scheduling, g.config);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TZ = 'Africa/Cairo';

let s: Scenario;
const who: Record<string, string> = {};
let paidId: string;
let trialId: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

async function staff(name: string, role: string, dept?: { kind: string; position: 'supervisor' }) {
  const id = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, $3, true)`, id, name, role);
  if (dept) {
    const [{ id: d }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `insert into chat.department (kind, display_name) values ($1, $1)
       on conflict (organization_id, kind) do update set display_name = excluded.display_name returning id::text as id`, dept.kind,
    );
    await g.prisma.$executeRawUnsafe(
      `insert into chat.department_member (staff_id, organization_id, department_id, position)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, $3)`, id, d, dept.position,
    );
  }
  return id;
}

async function day(offset: number): Promise<string> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: string }>>(
    `select to_char((now() at time zone '${TZ}')::date + ${offset}, 'YYYY-MM-DD') as d`,
  );
  return d;
}

/** The two lessons as one viewer's calendar names them. */
async function view(actorId: string) {
  const w = await calendar.calendar(actorId, { from: await day(-1), to: await day(10) });
  const find = (id: string) => w.lessons.find((l) => l.id === id) as Record<string, unknown> | undefined;
  return { paid: find(paidId), trial: find(trialId) };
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
  who.teachersSup = await staff('tsup_a', 'admin', { kind: 'teachers', position: 'supervisor' });
  who.salesManager = await seedManagerOf(g.prisma, 'sales');
  who.sales = await staff('sales_a', 'admin', { kind: 'sales', position: 'supervisor' });
  who.specialist = await staff('specialist_a', 'specialist');
  who.finance = await staff('finance_a', 'finance');
  who.backup = await staff('backup_e', 'admin');
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`, who.backup, s.departmentId,
  );
  await activateBackup(g.prisma, s.otherAdminId, who.backup);
  paidId = (await lessons.schedule(who.teachersSup, { learnerId: s.learnerId, startsAt: new Date(Date.now() + 3 * DAY).toISOString(), endsAt: new Date(Date.now() + 3 * DAY + HOUR / 2).toISOString() })).id;
  const prospect = await trials.createProspect(who.sales, { displayName: 'prospect_q' });
  const t = await g.prisma.lesson.create({
    data: {
      organizationId: (await g.prisma.teacher.findUniqueOrThrow({ where: { id: s.teacherId } })).organizationId,
      kind: 'trial', prospectId: prospect.id, teacherId: s.teacherId,
      startsAt: new Date(Date.now() + 4 * DAY), endsAt: new Date(Date.now() + 4 * DAY + HOUR / 2),
      createdByKind: 'staff', createdBy: who.sales,
    },
  });
  trialId = t.id;
});

describe('1. every staff role opens the whole calendar', () => {
  it('all of them see every student and trial by name; a teacher and a parent have no admin calendar', async () => {
    const roles = [s.ownerId, s.otherAdminId, s.managerId, who.teachersSup, who.sales, who.salesManager, who.specialist, who.finance, who.backup];
    for (const id of roles) {
      const { paid, trial } = await view(id);
      expect(paid).toEqual(expect.objectContaining({ learner: expect.objectContaining({ name: 'learner_l' }) }));
      expect(paid?.anonymous).toBeUndefined();
      expect(trial).toEqual(expect.objectContaining({ prospect: { name: 'prospect_q' } }));
      const options = await calendar.options(id);
      expect(options.teachers.length).toBeGreaterThan(1);
      expect(options.learners.length).toBeGreaterThan(1);
    }
    for (const id of [s.teacherId, s.parentId]) expect(await code(calendar.calendar(id, { from: await day(-1), to: await day(10) }))).toBe(CommErrorCode.LESSON_DENIED);
    expect((await stats.access(who.sales)).calendar).toBe(true);
    expect((await stats.access(who.finance)).calendar).toBe(true);
  });

  it('the roster behind the Students view is every staff member\'s to read, whole', async () => {
    for (const id of [who.sales, who.specialist, s.otherAdminId]) {
      const r = await scheduling.roster(id);
      expect(r.learners.map((l) => l.name)).toEqual(expect.arrayContaining(['learner_l', 'learner_m']));
    }
    expect(await code(scheduling.roster(s.parentId))).toBe(CommErrorCode.LESSON_DENIED);
  });
});

describe('2. each lesson says who may change it', () => {
  it('a paid lesson: its supervisor, the Operations Manager, a backup and the Teachers department; nobody else', async () => {
    const may = async (id: string) => (await view(id)).paid?.canEdit;
    expect(await may(s.ownerId)).toBe(true);
    expect(await may(s.managerId)).toBe(true);
    expect(await may(who.backup)).toBe(true);
    expect(await may(who.teachersSup)).toBe(true);
    for (const id of [s.otherAdminId, who.sales, who.salesManager, who.specialist, who.finance]) {
      expect(await may(id)).toBe(false);
    }
  });

  it('a trial: Sales and its Manager (the trial desk), not a specialist', async () => {
    const may = async (id: string) => (await view(id)).trial?.canEdit;
    expect(await may(who.sales)).toBe(true);
    expect(await may(who.salesManager)).toBe(true);
    expect(await may(who.specialist)).toBe(false);
    expect(await may(who.finance)).toBe(false);
  });
});

describe('3. a read-only viewer\'s change is refused by the server', () => {
  it('Sales (and a specialist) cannot move a paid lesson or set weekly times', async () => {
    const to = new Date(Date.now() + 5 * DAY).toISOString();
    for (const id of [who.sales, who.salesManager, who.specialist, who.finance]) {
      expect(await code(scheduling.moveLesson(id, paidId, { startsAt: to }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
      expect(await code(scheduling.setSchedule(id, s.learnerId, { slots: [{ weekday: 2, start: '18:00', durationMinutes: 30 }] }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
    }
    expect((await lessons.get(who.teachersSup, paidId)).outcome).toBeNull();
  });
});

describe('4. Sales moves and cancels trials -- trials only', () => {
  it('moves any trial, with the trial\'s own check and audit', async () => {
    for (const id of [who.sales, who.salesManager]) {
      const when = new Date(Date.now() + (id === who.sales ? 6 : 7) * DAY);
      when.setUTCHours(10, 0, 0, 0);
      const current = await g.prisma.lesson.findFirstOrThrow({ where: { kind: 'trial', outcome: null } });
      const moved = await trials.reschedule(id, current.id, { startsAt: when.toISOString() });
      expect(moved.startsAt).toBe(when.toISOString());
      expect(await g.prisma.auditLog.count({ where: { actorId: id, action: 'trial.rescheduled' } })).toBe(1);
    }
  });

  it('cancels any trial, with a reason; the reason is required', async () => {
    expect(await code(trials.cancel(who.sales, trialId, {}))).toBe(CommErrorCode.VALIDATION);
    await trials.cancel(who.salesManager, trialId, { reason: 'the family asked' });
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: trialId } })).outcome).toBe('admin_cancelled');
    expect(await g.prisma.auditLog.count({ where: { actorId: who.salesManager, action: 'trial.cancelled' } })).toBe(1);
  });
});
