/**
 * An hourly teacher with shift hours set: the shift bounds her bookable hours (owner, 2026-12-08).
 *
 *   * no shift hours      -> every day, all day (students abroad take 3 am slots) -- unchanged;
 *   * shift hours set     -> only those hours; a time outside them is refused and never offered;
 *   * shift + availability -> the overlap of the two (availability still narrows; the shift bounds);
 *   * the set-up checklist and the pattern read-back tell the same truth.
 *
 * Synthetic fixtures only (QA gate G-16).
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
const FRI = 5;
let s: Scenario;
let tmgrId: string;
let tsupId: string;

async function refusal(p: Promise<unknown>): Promise<CommError> {
  try { await p; } catch (e) { if (e instanceof CommError) return e; throw e; }
  throw new Error('expected a refusal, got success');
}
async function academyDay(): Promise<string> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: string }>>(`select to_char((now() at time zone '${TZ}')::date, 'YYYY-MM-DD') as d`);
  return d;
}
/** Monday-Thursday 12:00-16:00 shift hours on an hourly pattern. */
async function hourlyWithShift() {
  await patterns.setPattern(tmgrId, s.teacherId, {
    category: 'hourly', timezone: TZ, validFrom: await academyDay(),
    windows: [1, 2, 3, 4].map((weekday) => ({ weekday, start: '12:00', end: '16:00' })),
  });
}
const slot = (weekday: number, start: string) => ({ slots: [{ weekday, start, durationMinutes: 30 }] });

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  tmgrId = randomUUID();
  tsupId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tmgr_a', 'manager', true), ($2::uuid, 'tsup_a', 'admin', true)`, tmgrId, tsupId);
  const [{ id: dept }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.department (kind, display_name, manager_id) values ('teachers', 'teachers', $1::uuid) returning id::text as id`, tmgrId);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`, tsupId, dept);
  g.config.invalidate();
});

describe('an hourly teacher without shift hours', () => {
  it('stays bookable every day, all day (a 3 am slot for a student abroad)', async () => {
    await patterns.setPattern(tmgrId, s.teacherId, { category: 'hourly', timezone: TZ, validFrom: await academyDay() });
    const dto = await scheduling.setSchedule(tsupId, s.learnerId, slot(FRI, '03:00'));
    expect(dto.slots).toHaveLength(1);
  });
});

describe('an hourly teacher with shift hours set', () => {
  beforeEach(hourlyWithShift);

  it('keeps the shift hours with the pattern', async () => {
    const read = await patterns.pattern(tmgrId, s.teacherId);
    const cur = read.patterns[0];
    expect(cur.category).toBe('hourly');
    expect(cur.windows).toHaveLength(4);
  });

  it('is schedulable inside the shift only', async () => {
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '13:00'))).slots).toHaveLength(1);
    expect((await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '03:00')))).code).toBe(CommErrorCode.LESSON_STATE);
    expect((await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(FRI, '13:00')))).code).toBe(CommErrorCode.LESSON_STATE);
  });

  it('is offered only the times of her shift', async () => {
    const options = await scheduling.scheduleOptions(tsupId, s.learnerId);
    expect(options.options.length).toBeGreaterThan(0);
    expect(options.options.every((o) => o.weekday <= 4 && o.start >= '12:00' && o.start < '16:00')).toBe(true);
  });

  it('the set-up checklist says availability is set', async () => {
    const [{ state }] = await g.prisma.$queryRawUnsafe<Array<{ state: Record<string, boolean> }>>(`select chat.teacher_setup_state($1::uuid) as state`, s.teacherId);
    expect(state.availability).toBe(true);
  });

  it('availability narrows within the shift; outside the shift it adds nothing', async () => {
    await scheduling.setAvailability(tsupId, s.teacherId, {
      timezone: TZ,
      windows: [{ weekday: MON, start: '10:00', end: '14:00' }, { weekday: FRI, start: '10:00', end: '14:00' }],
    });
    // Monday: the overlap 12:00-14:00 only. Friday: no shift hours that day, so nothing.
    expect((await scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '12:30'))).slots).toHaveLength(1);
    expect((await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '10:30')))).code).toBe(CommErrorCode.LESSON_STATE);
    expect((await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(MON, '15:00')))).code).toBe(CommErrorCode.LESSON_STATE);
    expect((await refusal(scheduling.setSchedule(tsupId, s.learnerId, slot(FRI, '11:00')))).code).toBe(CommErrorCode.LESSON_STATE);
  });
});

describe('every offered time carries the family\'s own zone, so it can be shown in it', () => {
  beforeEach(async () => {
    await patterns.setPattern(tmgrId, s.teacherId, { category: 'hourly', timezone: TZ, validFrom: await academyDay() });
    await g.prisma.$executeRawUnsafe(
      `insert into chat.actor_time_zone (actor_id, organization_id, time_zone, automatic) values ($1::uuid, chat.default_organization_id(), 'Asia/Riyadh', false)`,
      s.parentId,
    );
  });

  it('free one-off times and weekly options', async () => {
    expect((await scheduling.learnerFreeSlots(tsupId, s.learnerId)).familyTimeZone).toBe('Asia/Riyadh');
    expect((await scheduling.scheduleOptions(tsupId, s.learnerId)).familyTimeZone).toBe('Asia/Riyadh');
  });

  it('is null when the family has no zone yet', async () => {
    await g.prisma.$executeRawUnsafe(`delete from chat.actor_time_zone`);
    expect((await scheduling.learnerFreeSlots(tsupId, s.learnerId)).familyTimeZone).toBeNull();
  });
});
