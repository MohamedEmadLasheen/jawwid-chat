/**
 * A stopped family's account is reactivated: nothing returns by itself; a supervisor decides (owner, 2026-12-20).
 *
 *   1. while the account is still stopped nobody has a decision to make; once it is active again the family waits, and
 *      the child's supervisor, the Teachers department and the manager see it (another supervisor does not)
 *   2. until a choice the family's lessons are not on the schedule
 *   3. continue: the old lessons come back at the kept times; a lesson whose day passed is closed as not taken
 *   4. continue with a new teacher and new times
 *   5. new subscription: the lessons not taken are deleted completely, then the new times are set; the times must be given
 *      for every child, and nothing is deleted when they are missing
 *
 * Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { LifecycleService } from '../../src/lessons/lifecycle.service';
import { ReactivationChoiceService } from '../../src/lessons/reactivation-choice.service';
import { SupervisionConversationService } from '../../src/supervision/supervision-conversation.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const supervisionChats = new SupervisionConversationService(g.prisma, g.authz, g.conversations, g.outbox, audit);
const lifecycle = new LifecycleService(g.prisma, g.conversations, lessons, scheduling, g.outbox, g.config, audit, supervisionChats);
const choice = new ReactivationChoiceService(g.prisma, g.conversations, lessons, scheduling, lifecycle, audit);

const TZ = 'Africa/Cairo';
let s: Scenario;
let tsupId: string;
let accountId: string;
let wd: number;

async function weekdayIn(days: number): Promise<number> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: number }>>(`select extract(isodow from (now() at time zone '${TZ}')::date + ${days})::int as d`);
  return d;
}
async function n(sql: string): Promise<number> {
  return Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0]!.n);
}
async function drawn(): Promise<string[]> {
  return (
    await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `select id::text from chat.calendar_lessons(chat.default_organization_id(), null, now() - interval '30 days', now() + interval '90 days')`,
    )
  ).map((r) => r.id);
}
const mine = async (extra = ''): Promise<string[]> =>
  (await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(`select id::text from chat.lesson where learner_id = '${s.learnerId}'::uuid ${extra}`)).map((r) => r.id);
async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}
const stop = () =>
  g.prisma.$executeRawUnsafe(`update chat.account set status = 'suspended', is_active = false, deactivated_at = now() - interval '3 days' where id = '${accountId}'::uuid`);
const reactivate = () =>
  g.prisma.$executeRawUnsafe(`update chat.account set status = 'active', is_active = true, deactivated_at = null where id = '${accountId}'::uuid`);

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
  tsupId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tsup_a', 'admin', true)`, tsupId);
  const [{ id: dept }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(`insert into chat.department (kind, display_name) values ('teachers', 'teachers') returning id::text as id`);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
    tsupId, dept,
  );
  // The family's parent has a login account.
  accountId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.account (id, organization_id, subject, kind, status, is_active) values ($1::uuid, chat.default_organization_id(), 'parent.' || $1::text || '@reactivation.qa.jawwid.test', 'family', 'active', true)`,
    accountId,
  );
  await g.prisma.$executeRawUnsafe(`update chat.contact set account_id = $1::uuid where id = $2::uuid`, accountId, s.parentId);
  // The child has weekly times and their lessons.
  wd = await weekdayIn(2);
  await scheduling.setSchedule(tsupId, s.learnerId, { slots: [{ weekday: wd, start: '18:00', durationMinutes: 30 }] });
  await scheduling.materialize();
});

/** The stop (3 days ago) and one lesson whose day has passed since, never taught. */
async function stoppedAndReactivated() {
  await stop();
  const id = randomUUID();
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    await tx.$executeRawUnsafe(
      `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind)
       values ('${id}', chat.default_organization_id(), '${s.learnerId}', '${s.teacherId}', 'regular', now() - interval '1 day', now() - interval '1 day' + interval '30 minutes', 'system')`,
    );
  });
  await reactivate();
  return id;
}

describe('a reactivated family waits for a decision', () => {
  it('has nothing to decide while stopped, then waits; the right people see it and none of its lessons are drawn', async () => {
    const future = await mine(`and outcome is null and starts_at > now()`);
    expect(future.length).toBeGreaterThan(1);
    await stop();
    expect((await choice.waiting(tsupId)).decisions).toEqual([]);
    await stoppedAndReactivated();
    const w = (await choice.waiting(tsupId)).decisions;
    expect(w).toHaveLength(1);
    expect(w[0]!.learners[0]!.slots).toEqual([{ weekday: wd, start: '18:00', durationMinutes: 30 }]);
    expect(w[0]!.learners[0]!.untaken.upcoming).toBe(future.length);
    // The child's supervisor and the manager see it too; a supervisor of other children does not.
    expect((await choice.waiting(s.ownerId)).decisions).toHaveLength(1);
    expect((await choice.waiting(s.managerId)).decisions).toHaveLength(1);
    expect((await choice.waiting(s.otherAdminId)).decisions).toEqual([]);
    // Reactivation alone: nothing of this child is on the schedule.
    const on = new Set(await drawn());
    for (const id of await mine()) expect(on.has(id)).toBe(false);
  });
});

describe('continue the old lessons', () => {
  it('shows them again at the kept times and closes the one whose day passed as not taken', async () => {
    const passed = await stoppedAndReactivated();
    const future = await mine(`and outcome is null and starts_at > now()`);
    const [{ id: holdId }] = (await choice.waiting(tsupId)).decisions;
    const r = await choice.continueOld(tsupId, holdId!, { learners: [{ learnerId: s.learnerId }] });
    expect(r).toEqual({ decision: 'continue', closedAsNotTaken: 1 });
    const on = new Set(await drawn());
    for (const id of future) expect(on.has(id)).toBe(true);
    // The lesson of the missed day is kept in the record, closed, and not a lesson to teach.
    expect(await n(`select count(*) n from chat.lesson where id = '${passed}'::uuid and outcome = 'admin_cancelled'`)).toBe(1);
    expect((await choice.waiting(tsupId)).decisions).toEqual([]);
    expect(await n(`select count(*) n from chat.family_schedule_hold where decision = 'continue' and released_at is not null`)).toBe(1);
    // It cannot be decided twice.
    expect(await code(choice.continueOld(tsupId, holdId!, { learners: [] }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
  });

  it('can change the teacher and the times', async () => {
    await stoppedAndReactivated();
    const [{ id: holdId }] = (await choice.waiting(tsupId)).decisions;
    const other = await weekdayIn(4);
    await choice.continueOld(tsupId, holdId!, { learners: [{ learnerId: s.learnerId, teacherId: s.newTeacherId, slots: [{ weekday: other, start: '17:00', durationMinutes: 30 }] }] });
    expect(await n(`select count(*) n from chat.learner where id = '${s.learnerId}'::uuid and teacher_id = '${s.newTeacherId}'::uuid`)).toBe(1);
    expect(await n(`select count(*) n from chat.learner_schedule_slot where learner_id = '${s.learnerId}'::uuid and valid_to is null and weekday = ${other} and teacher_id = '${s.newTeacherId}'::uuid`)).toBe(1);
  });
});

describe('a new subscription', () => {
  it('deletes the lessons not taken completely and sets the new times; the guards are back', async () => {
    const passed = await stoppedAndReactivated();
    const old = await mine(`and outcome is null`);
    expect(old).toContain(passed);
    // An apology already recorded for a coming lesson is a lesson not taken too: counted, and deleted with the rest.
    const apology = randomUUID();
    await g.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
      await tx.$executeRawUnsafe(
        `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, outcome, outcome_by_kind, outcome_by, outcome_at, created_by_kind, apology_timing)
         values ('${apology}', chat.default_organization_id(), '${s.learnerId}', '${s.teacherId}', 'regular', now() + interval '20 days', now() + interval '20 days 30 minutes', 'student_apology', 'staff', '${s.ownerId}', now(), 'system', 'before_start')`,
      );
    });
    const [{ id: holdId, accountIds, learners }] = (await choice.waiting(tsupId)).decisions;
    expect(accountIds).toEqual([accountId]);
    expect(learners.find((l) => l.id === s.learnerId)!.untaken.upcoming).toBe((await mine(`and starts_at > now() and (outcome is null or outcome = 'student_apology')`)).length);
    // The new times are required for every child, and nothing is deleted without them.
    expect(await code(choice.startNew(tsupId, holdId!, { learners: [] }))).toBe(CommErrorCode.VALIDATION);
    expect((await mine()).length).toBe(old.length + 1);

    const other = await weekdayIn(5);
    const r = await choice.startNew(tsupId, holdId!, { learners: [{ learnerId: s.learnerId, slots: [{ weekday: other, start: '16:00', durationMinutes: 30 }] }, { learnerId: s.secondLearnerId, slots: [] }] });
    expect(r.decision).toBe('new');
    expect(r.deleted).toBe(old.length + 1);
    const left = await mine();
    expect(left).not.toContain(apology);
    for (const id of old) expect(left).not.toContain(id);
    // The new weekly time has its lessons, drawn on the schedule.
    expect(left.length).toBeGreaterThan(0);
    const on = new Set(await drawn());
    expect(left.some((id) => on.has(id))).toBe(true);
    expect(await n(`select count(*) n from chat.learner_schedule_slot where learner_id = '${s.learnerId}'::uuid and valid_to is null and weekday = ${other}`)).toBe(1);
    expect((await choice.waiting(tsupId)).decisions).toEqual([]);
    expect(await n(`select count(*) n from pg_trigger where tgrelid = 'chat.lesson'::regclass and tgenabled = 'D' and not tgisinternal`)).toBe(0);
    expect(await n(`select count(*) n from chat.audit_log where action = 'lessons.untaken_deleted'`)).toBe(1);
  });
});
