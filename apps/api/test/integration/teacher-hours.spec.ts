/**
 * Teacher working hours, end to end (owner, 2026-12-04).
 *
 *   1. a teacher enters their OWN hours; the Teachers supervisor enters them for a teacher; nobody else may
 *   2. free times come only from those hours (nothing outside them is ever offered)
 *   3. a teacher with no hours gets a CLEAR reason (no_hours), never a silent empty list
 *   4. the weekly times typed at registration are KEPT when setting them fails, and applied when the hours arrive
 *
 * Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);

const TZ = 'Africa/Cairo';
let s: Scenario;
let tsupId: string;

async function refused(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

/** ISO weekday and minute-of-day of an instant in the teacher's zone. */
function inZone(iso: string): { weekday: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  return { weekday, minute: Number(get('hour')) * 60 + Number(get('minute')) };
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
  tsupId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tsup_a', 'admin', true)`, tsupId);
  const [{ id: dept }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.department (kind, display_name) values ('teachers', 'teachers') returning id::text as id`,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
    tsupId, dept,
  );
});

describe('1. who may enter a teacher\'s hours', () => {
  it('the teacher enters their own ("me"); the row records the teacher as its writer', async () => {
    const dto = await scheduling.setAvailability(s.teacherId, 'me', {
      timezone: TZ,
      windows: [{ weekday: 2, start: '16:00', end: '20:00' }],
    });
    expect(dto.windows).toEqual([{ weekday: 2, start: '16:00', end: '20:00' }]);
    const rows = await g.prisma.$queryRawUnsafe<Array<{ created_by: string | null; created_by_teacher: string | null }>>(
      `select created_by::text, created_by_teacher::text from chat.teacher_availability where teacher_id = '${s.teacherId}'::uuid`,
    );
    expect(rows).toEqual([{ created_by: null, created_by_teacher: s.teacherId }]);
  });

  it('the Teachers supervisor enters them for the teacher; the writer is the staff member', async () => {
    await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: 3, start: '09:00', end: '12:00' }] });
    const rows = await g.prisma.$queryRawUnsafe<Array<{ created_by: string | null; created_by_teacher: string | null }>>(
      `select created_by::text, created_by_teacher::text from chat.teacher_availability where teacher_id = '${s.teacherId}'::uuid`,
    );
    expect(rows).toEqual([{ created_by: tsupId, created_by_teacher: null }]);
  });

  it('a teacher cannot enter ANOTHER teacher\'s hours, and a person outside the Teachers department cannot either', async () => {
    const other = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.teacher (id, name) values ($1::uuid, 'teacher_other')`, other);
    expect(await refused(scheduling.setAvailability(s.teacherId, other, { timezone: TZ, windows: [] }))).toBeDefined();
    expect(await refused(scheduling.setAvailability(s.ownerId, s.teacherId, { timezone: TZ, windows: [] }))).toBeDefined();
  });

  it('the database itself refuses a teacher writing someone else\'s window', async () => {
    const other = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.teacher (id, name) values ($1::uuid, 'teacher_other')`, other);
    await expect(
      g.prisma.$executeRawUnsafe(
        `insert into chat.teacher_availability (organization_id, teacher_id, weekday, start_minute, end_minute, timezone, created_by_teacher)
         values (chat.default_organization_id(), '${other}'::uuid, 1, 600, 700, '${TZ}', '${s.teacherId}'::uuid)`,
      ),
    ).rejects.toThrow();
  });

  it('replacing hours replaces them as a whole, and a teacher can change their own again', async () => {
    await scheduling.setAvailability(s.teacherId, 'me', { timezone: TZ, windows: [{ weekday: 1, start: '10:00', end: '12:00' }] });
    const dto = await scheduling.setAvailability(s.teacherId, s.teacherId, {
      timezone: TZ,
      windows: [{ weekday: 4, start: '14:00', end: '18:00' }],
    });
    expect(dto.windows).toEqual([{ weekday: 4, start: '14:00', end: '18:00' }]);
  });
});

describe('2. free times come only from the hours', () => {
  it('a teacher with hours gets bookable slots, every one inside a window, none outside', async () => {
    await scheduling.setAvailability(s.teacherId, 'me', {
      timezone: TZ,
      windows: [{ weekday: 2, start: '16:00', end: '20:00' }, { weekday: 5, start: '09:00', end: '11:00' }],
    });
    const slots = await scheduling.freeSlots(s.teacherId, 30);
    expect(slots.length).toBeGreaterThan(0);
    for (const at of slots) {
      const { weekday, minute } = inZone(at.toISOString());
      const inside =
        (weekday === 2 && minute >= 16 * 60 && minute + 30 <= 20 * 60) ||
        (weekday === 5 && minute >= 9 * 60 && minute + 30 <= 11 * 60);
      expect({ at: at.toISOString(), weekday, minute, inside }).toMatchObject({ inside: true });
    }
  });

  it('the lesson picker (staff adding a lesson) offers the same real times, with no reason', async () => {
    await scheduling.setAvailability(s.teacherId, 'me', { timezone: TZ, windows: [{ weekday: 2, start: '16:00', end: '20:00' }] });
    const dto = await scheduling.learnerFreeSlots(s.ownerId, s.learnerId, '30');
    expect(dto.slots.length).toBeGreaterThan(0);
    expect(dto.reason).toBeNull();
    for (const iso of dto.slots) expect(inZone(iso).weekday).toBe(2);
  });
});

describe('3. a teacher with no hours gets a clear message, not a silent empty picker', () => {
  it('no hours: the trial/lesson explanation says no_hours and offers nothing', async () => {
    expect(await scheduling.freeSlots(s.teacherId, 30)).toEqual([]);
    expect(await scheduling.explainNoFreeTime(s.teacherId, 30)).toEqual({ reason: 'no_hours', later: [] });
  });

  it('the lesson picker answers reason no_hours for that teacher\'s child', async () => {
    const dto = await scheduling.learnerFreeSlots(s.ownerId, s.learnerId, '30');
    expect(dto.slots).toEqual([]);
    expect(dto.reason).toBe('no_hours');
  });

  it('the weekly-time options answer the same reason', async () => {
    const dto = await scheduling.scheduleOptions(s.ownerId, s.learnerId);
    expect(dto.options).toEqual([]);
    expect(dto.reason).toBe('no_hours');
  });

  it('hours that start only far ahead say booked_up/no_free_time rather than no_hours', async () => {
    await scheduling.setAvailability(s.teacherId, 'me', { timezone: TZ, windows: [{ weekday: 2, start: '16:00', end: '16:30' }] });
    const why = await scheduling.explainNoFreeTime(s.teacherId, 120); // a 2 h lesson never fits a 30 min window
    expect(why.reason).toBe('no_free_time');
  });
});

describe('4. the weekly times typed at registration are kept, then applied when the hours arrive', () => {
  const wanted = (weekday: number, minute: number) => ({ weekday, startMinute: minute, durationMinutes: 30 });

  it('with no hours the times are kept, shown on the child, and set the moment the teacher saves hours', async () => {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } });
    const actor = await g.conversations.requireActor(tsupId);
    // What the registration does when applySchedule refuses.
    await expect(scheduling.applySchedule(actor, learner, [wanted(2, 17 * 60)], null, null)).rejects.toBeInstanceOf(CommError);
    await scheduling.saveRequestedTimes(learner, tsupId, [wanted(2, 17 * 60)], 'set the teacher\'s availability first');

    const before = await scheduling.schedule(tsupId, s.learnerId);
    expect(before.slots).toEqual([]);
    expect(before.requestedTimes).toEqual([{ weekday: 2, start: '17:00', durationMinutes: 30, reason: 'set the teacher\'s availability first' }]);

    const dto = await scheduling.setAvailability(s.teacherId, 'me', { timezone: TZ, windows: [{ weekday: 2, start: '16:00', end: '20:00' }] });
    expect(dto.appliedRequestedTimes).toBe(1);

    const after = await scheduling.schedule(tsupId, s.learnerId);
    expect(after.slots.map((x) => ({ weekday: x.weekday, start: x.start }))).toEqual([{ weekday: 2, start: '17:00' }]);
    expect(after.requestedTimes).toEqual([]);
  });

  it('a time outside the new hours stays requested, with the reason, and is not lost', async () => {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } });
    await scheduling.saveRequestedTimes(learner, tsupId, [wanted(2, 9 * 60)], 'set the teacher\'s availability first');
    const dto = await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: 2, start: '16:00', end: '20:00' }] });
    expect(dto.appliedRequestedTimes).toBe(0);
    const after = await scheduling.schedule(tsupId, s.learnerId);
    expect(after.slots).toEqual([]);
    expect(after.requestedTimes).toHaveLength(1);
    expect(after.requestedTimes[0]!.reason).toMatch(/free time|teacher/i);

    // Widening the hours later sets them.
    const wider = await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: 2, start: '08:00', end: '20:00' }] });
    expect(wider.appliedRequestedTimes).toBe(1);
    expect((await scheduling.schedule(tsupId, s.learnerId)).requestedTimes).toEqual([]);
  });

  it('a second registration attempt replaces the request instead of stacking it', async () => {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } });
    await scheduling.saveRequestedTimes(learner, tsupId, [wanted(2, 17 * 60)], 'r1');
    await scheduling.saveRequestedTimes(learner, tsupId, [wanted(3, 18 * 60)], 'r2');
    const rows = (await scheduling.schedule(tsupId, s.learnerId)).requestedTimes;
    expect(rows).toEqual([{ weekday: 3, start: '18:00', durationMinutes: 30, reason: 'r2' }]);
  });
});
