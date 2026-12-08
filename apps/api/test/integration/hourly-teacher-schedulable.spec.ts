/**
 * A teacher with a work pattern but no availability windows must be schedulable (owner, 2026-12-07).
 *
 * Production case: an hourly teacher, onboarded with a work pattern and no availability windows, could not be given
 * a single weekly time ("set the teacher's availability first"), while her set-up checklist said `availability: true`.
 *
 * The rule under test (chat.teacher_bookable_windows):
 *   1. any availability window  -> exactly those windows, nothing else (they take precedence);
 *   2. else the pattern in force -> EVERY teacher, shift or hourly: every day, all day in the pattern's zone (shift
 *      hours are internal planning and never bound booking; the old text follows): the
 *      whole week in the pattern's zone (day offs and booked time still apply);
 *   3. else nothing: a refusal that says what to set.
 * and the checklist's `availability` is that same rule, so it can never say true when scheduling would refuse.
 *
 * Every date is relative to the academy's today but every assertion is about weekday + wall-clock, so no assertion
 * depends on the day the suite runs. Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { CalendarService } from '../../src/calendar/calendar.service';
import { WorkPatternService } from '../../src/calendar/work-pattern.service';
import { buildGraph, seed, truncate, withAssignmentGate, Scenario } from './harness';

jest.setTimeout(240_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const calendar = new CalendarService(g.prisma, g.conversations, lessons, g.config);
const patterns = new WorkPatternService(g.prisma, g.conversations, lessons, scheduling, calendar, g.config, audit);

const TZ = 'Africa/Cairo';
const MON = 1;
const TUE = 2;
const FRI = 5;

let s: Scenario;
let tmgrId: string;
let tsupId: string;

async function refusal(p: Promise<unknown>): Promise<CommError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

async function academyDay(offset = 0): Promise<string> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: string }>>(
    `select to_char((now() at time zone '${TZ}')::date + $1::int, 'YYYY-MM-DD') as d`,
    offset,
  );
  return d;
}

/** The pattern in force today, written through the service (an hourly pattern carries no windows). */
async function hourlyPattern(timezone = TZ) {
  await patterns.setPattern(tmgrId, s.teacherId, { category: 'hourly', timezone, validFrom: await academyDay() });
}

/** A full shift Saturday-Thursday 12:00-19:00 in force from `from`, written as data (it is NOT applied to availability). */
async function shiftFrom(from: string) {
  const id = randomUUID();
  // The database refuses a window written apart from its pattern: one transaction.
  await g.prisma.$transaction([
    g.prisma.$executeRawUnsafe(
      `insert into chat.teacher_work_pattern (id, organization_id, teacher_id, category, timezone, valid_from, created_by)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, 'full_shift', '${TZ}', $3::date, $4::uuid)`,
      id, s.teacherId, from, tmgrId,
    ),
    g.prisma.$executeRawUnsafe(
      `insert into chat.teacher_work_window (organization_id, pattern_id, weekday, start_minute, end_minute)
       select chat.default_organization_id(), $1::uuid, d, 720, 1140 from unnest(array[6, 7, 1, 2, 3, 4]) d`,
      id,
    ),
  ]);
}

const slot = (weekday: number, start: string, durationMinutes = 30) => ({ slots: [{ weekday, start, durationMinutes }] });

async function setupState(): Promise<Record<string, boolean>> {
  const [{ state }] = await g.prisma.$queryRawUnsafe<Array<{ state: Record<string, boolean> }>>(
    `select chat.teacher_setup_state($1::uuid) as state`, s.teacherId,
  );
  return state;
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
  tmgrId = randomUUID();
  tsupId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tmgr_a', 'manager', true), ($2::uuid, 'tsup_a', 'admin', true)`,
    tmgrId, tsupId,
  );
  const [{ id: dept }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.department (kind, display_name, manager_id) values ('teachers', 'teachers', $1::uuid) returning id::text as id`,
    tmgrId,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
    tsupId, dept,
  );
  g.config.invalidate();
});

describe('an hourly teacher with a work pattern and no availability windows', () => {
  beforeEach(hourlyPattern);

  it('has no availability windows (the precondition of the production case)', async () => {
    expect(await g.prisma.teacherAvailability.count({ where: { teacherId: s.teacherId } })).toBe(0);
  });

  it('can be given a weekly time: it is saved in the pattern zone and its lessons are created', async () => {
    const dto = await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30'));
    expect(dto.slots).toHaveLength(1);
    expect(dto.slots[0]).toMatchObject({ weekday: MON, start: '13:30', durationMinutes: 30 });
    expect(dto.timezone).toBe(TZ);
    expect(await g.prisma.lesson.count({ where: { learnerId: s.learnerId, teacherId: s.teacherId } })).toBeGreaterThan(0);
  });

  it('shows those lessons on her own schedule', async () => {
    await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30'));
    const mine = await calendar.mine(s.teacherId, { from: await academyDay(), to: await academyDay(28) });
    expect(mine.lessons.length).toBeGreaterThan(0);
    expect(mine.lessons.every((l) => l.learner?.id === s.learnerId)).toBe(true);
  });

  it('is offered free times (weekly options and one-off free slots), in the pattern zone', async () => {
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.options.length).toBeGreaterThan(0);
    expect(options.timezone).toBe(TZ);
    expect(options.reason).toBeNull();
    const free = await scheduling.learnerFreeSlots(tsupId, s.learnerId);
    expect(free.slots.length).toBeGreaterThan(0);
    expect(free.timezone).toBe(TZ);
  });

  it('is still refused a time another child of hers already holds', async () => {
    const sibling = randomUUID();
    await withAssignmentGate(
      g.prisma,
      `insert into chat.learner (id, family_id, name, teacher_id) values ('${sibling}'::uuid, '${s.familyId}'::uuid, 'learner_n', '${s.teacherId}'::uuid)`,
    );
    await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30'));
    const taken = await refusal(scheduling.setSchedule(tsupId, sibling, slot(MON, '13:30')));
    expect(taken.code).toBe(CommErrorCode.LESSON_STATE);
    expect(taken.message).toMatch(/not a free time/);
  });
});

describe('an hourly pattern in another zone', () => {
  it('puts her weekly times in the pattern zone', async () => {
    await hourlyPattern('Asia/Karachi');
    const dto = await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30'));
    expect(dto.timezone).toBe('Asia/Karachi');
  });
});

describe('a shift teacher with no availability windows (shift hours never bound booking, owner 2026-12-08)', () => {
  beforeEach(async () => {
    await shiftFrom(await academyDay());
  });

  it('is schedulable outside her shift too: make-ups are booked outside it', async () => {
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:00'))).slots).toHaveLength(1);
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '20:00'))).slots.length).toBeGreaterThan(0);
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(FRI, '03:00'))).slots.length).toBeGreaterThan(0);
  });

  it('is offered every day, all day, in her own zone', async () => {
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.timezone).toBe(TZ);
    expect(options.options.some((o) => o.weekday === FRI)).toBe(true);
    expect(options.options.some((o) => o.start < '12:00')).toBe(true);
    expect(options.options.some((o) => o.start >= '19:00')).toBe(true);
  });
});

describe('availability windows still take precedence', () => {
  beforeEach(async () => {
    await hourlyPattern();
    await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: MON, start: '10:00', end: '12:00' }] });
  });

  it('offers and accepts only the windows, even though an open hourly pattern exists', async () => {
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.options.every((o) => o.weekday === MON && o.start >= '10:00' && o.start < '12:00')).toBe(true);
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '10:30'))).slots).toHaveLength(1);
    const outside = await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30')));
    expect(outside.code).toBe(CommErrorCode.LESSON_STATE);
    const otherDay = await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(TUE, '10:30')));
    expect(otherDay.code).toBe(CommErrorCode.LESSON_STATE);
  });
});

describe('a teacher with neither windows nor a pattern in force', () => {
  it('is refused with a reason that says what to set', async () => {
    const e = await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30')));
    expect(e.code).toBe(CommErrorCode.LESSON_STATE);
    expect(e.message).toMatch(/working hours/i);
    expect(e.message).toMatch(/work pattern/i);
    expect(await g.prisma.learnerScheduleSlot.count({ where: { learnerId: s.learnerId } })).toBe(0);
  });

  it('is told why in the options too, never a silent empty list', async () => {
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.options).toHaveLength(0);
    expect(options.reason).toBe('no_hours');
  });
});

describe('the set-up checklist tells the truth: availability is true exactly when a weekly time can be set', () => {
  // The probe, Monday 12:30, lies inside every scenario that can schedule at all .
  const cases: Array<[string, () => Promise<void>, boolean]> = [
    ['nothing set', async () => undefined, false],
    ['an hourly pattern in force', async () => hourlyPattern(), true],
    ['a shift in force, no windows', async () => shiftFrom(await academyDay()), true],
    ['a shift that only begins tomorrow (shift hours never matter; only its zone is read)', async () => shiftFrom(await academyDay(1)), true],
    [
      'availability windows only',
      async () => {
        await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: MON, start: '12:00', end: '14:00' }] });
      },
      true,
    ],
  ];

  it.each(cases)('%s', async (_name, arrange, expected) => {
    await arrange();
    expect((await setupState()).availability).toBe(expected);
    const attempt = scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '12:30'));
    if (expected) {
      expect((await attempt).slots).toHaveLength(1);
    } else {
      expect((await refusal(attempt)).code).toBe(CommErrorCode.LESSON_STATE);
    }
  });
});

describe('weekly times that were waiting are set once the teacher can be scheduled', () => {
  it('saving an hourly work pattern applies the times the registration asked for, and clears the request', async () => {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } });
    await scheduling.saveRequestedTimes(learner, tsupId, [{ weekday: MON, startMinute: 810, durationMinutes: 30 }], "set the teacher's availability first");
    expect(await g.prisma.learnerRequestedTime.count({ where: { learnerId: s.learnerId } })).toBe(1);

    await hourlyPattern();

    expect(await g.prisma.learnerRequestedTime.count({ where: { learnerId: s.learnerId } })).toBe(0);
    const slots = await g.prisma.learnerScheduleSlot.findMany({ where: { learnerId: s.learnerId, validTo: null } });
    expect(slots.map((x) => [x.weekday, x.startMinute])).toEqual([[MON, 810]]);
  });
});

describe('a schedule that cannot be applied says why, in the places Admin reads', () => {
  it('the weekly-time options carry the reason of each waiting time', async () => {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } });
    await scheduling.saveRequestedTimes(learner, tsupId, [{ weekday: MON, startMinute: 810, durationMinutes: 30 }], 'Monday 13:30 is not a free time for this teacher');
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.requestedTimes).toEqual([
      { weekday: MON, start: '13:30', durationMinutes: 30, reason: 'Monday 13:30 is not a free time for this teacher' },
    ]);
  });

  it('a time outside her availability windows is refused with the reason "outside her working hours"', async () => {
    await scheduling.setAvailability(tsupId, s.teacherId, { timezone: TZ, windows: [{ weekday: MON, start: '10:00', end: '12:00' }] });
    const e = await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '20:00')));
    expect(e.message).toMatch(/outside/i);
  });

  it('a time already held by another child is refused with that reason', async () => {
    await hourlyPattern();
    const sibling = randomUUID();
    await withAssignmentGate(
      g.prisma,
      `insert into chat.learner (id, family_id, name, teacher_id) values ('${sibling}'::uuid, '${s.familyId}'::uuid, 'learner_n', '${s.teacherId}'::uuid)`,
    );
    await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:30'));
    const e = await refusal(scheduling.setSchedule(tsupId, sibling, slot(MON, '13:30')));
    expect(e.message).toMatch(/already (taken|booked|held)/i);
  });
});
