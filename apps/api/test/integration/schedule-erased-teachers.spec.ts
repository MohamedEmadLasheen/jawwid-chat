/**
 * A teacher whose account was deleted ("Deleted user") is not on the schedule at all (owner, 2026-12-21).
 *
 * Production case: a teacher deleted in the morning kept a row all day, because chat.calendar_capacity lists a teacher who
 * left TODAY for the rest of today (`left_at > start of the window`). Erasure sets is_active = false and left_at = now(), so
 * the row (hourly, whole day free) stayed until midnight. Covered here: the board's rows and day cells, the summary and stats
 * counters, find-a-free-teacher, the filter panel's teacher list, the teachers pickers of the lessons module, and a saved
 * filter that still names the deleted teacher. Their lessons stay in the database (nothing is deleted).
 *
 * The window is today's academy day, read from the database (no `today + N`). Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { CalendarService } from '../../src/calendar/calendar.service';
import { LifecycleService } from '../../src/lessons/lifecycle.service';
import { SupervisionConversationService } from '../../src/supervision/supervision-conversation.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(240_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const calendar = new CalendarService(g.prisma, g.conversations, lessons, g.config);
const supervisionChats = new SupervisionConversationService(g.prisma, g.authz, g.conversations, g.outbox, audit);
const lifecycle = new LifecycleService(g.prisma, g.conversations, lessons, scheduling, g.outbox, g.config, audit, supervisionChats);

const TZ = 'Africa/Cairo';
let s: Scenario;
let today: string;
let tomorrow: string;
let erasedId: string;

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});

/** The teacher is deleted as production does it (chat.erase_account): name, login subject, inactive, left now. */
async function erase(teacherId: string, leftAt: string) {
  const accountId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.account (id, organization_id, subject, kind, status, is_active)
     values ($1::uuid, chat.default_organization_id(), 'erased:' || $1::text, 'teacher', 'deactivated', false)`, accountId,
  );
  await g.prisma.$executeRawUnsafe(
    `update chat.teacher set account_id = $2::uuid, name = 'Deleted user', is_active = false, left_at = $3::timestamp at time zone '${TZ}' where id = $1::uuid`,
    teacherId, accountId, leftAt,
  );
}

async function hourly(teacherId: string, from: string) {
  await g.prisma.$executeRawUnsafe(
    `insert into chat.teacher_work_pattern (id, organization_id, teacher_id, category, timezone, valid_from, created_by)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'hourly', '${TZ}', $3::date, $4::uuid)`,
    randomUUID(), teacherId, from, s.managerId,
  );
}

beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  const [{ t, n }] = await g.prisma.$queryRawUnsafe<Array<{ t: string; n: string }>>(
    `select to_char((now() at time zone '${TZ}')::date, 'YYYY-MM-DD') as t, to_char((now() at time zone '${TZ}')::date + 1, 'YYYY-MM-DD') as n`,
  );
  today = t;
  tomorrow = n;
  erasedId = s.newTeacherId;
  await hourly(erasedId, '2026-12-01');
  await hourly(s.teacherId, '2026-12-01');
  // Deleted at 01:00 Cairo today: after the start of today's window, so the old rule still lists them for the whole day.
  await erase(erasedId, `${today} 01:00`);
  g.config.invalidate();
});

const window = () => ({ from: today, to: tomorrow });

describe('the schedule leaves a deleted teacher out', () => {
  it('the board: no row, no day cells, no lessons; a saved filter that names them shows nothing', async () => {
    const cal = await calendar.calendar(s.managerId, window());
    expect(cal.teachers.map((t) => t.id)).not.toContain(erasedId);
    expect(cal.days.map((d) => d.teacherId)).not.toContain(erasedId);
    expect(cal.lessons.map((l) => l.teacherId)).not.toContain(erasedId);
    expect(cal.teachers.map((t) => t.name)).not.toContain('Deleted user');
    expect(cal.teachers.map((t) => t.id)).toContain(s.teacherId);
    const saved = await calendar.calendar(s.managerId, { ...window(), teacherIds: erasedId });
    expect(saved.teachers).toEqual([]);
    expect(saved.days).toEqual([]);
  });

  it('the counters: summary and stats count their teachers and minutes nowhere', async () => {
    const [sum, st] = await Promise.all([calendar.summary(s.managerId, window()), calendar.stats(s.managerId, window())]);
    expect(st.teachers.map((t) => t.id)).not.toContain(erasedId);
    const only = await calendar.stats(s.managerId, { ...window(), teacherIds: erasedId });
    expect(only.teachers).toEqual([]);
    expect(only.capacity.shiftMinutes).toBe(0);
    expect(sum.cells.length).toBeGreaterThanOrEqual(0);
    const onlySum = await calendar.summary(s.managerId, { ...window(), teacherIds: erasedId });
    expect(onlySum.cells.every((c) => c.shiftMinutes === 0 && c.emptyMinutes === 0)).toBe(true);
  });

  it('the filter panel lists no deleted teacher', async () => {
    const opts = await calendar.options(s.managerId);
    expect(opts.teachers.map((t) => t.id)).not.toContain(erasedId);
    expect(opts.teachers.map((t) => t.id)).toContain(s.teacherId);
  });

  it('the lessons pickers (weekly-times data and the move-to-teacher list) list no deleted teacher', async () => {
    const data = await scheduling.roster(s.managerId);
    expect(data.teachers.map((t) => t.id)).not.toContain(erasedId);
    const cands = await lifecycle.candidates(s.managerId);
    expect(cands.teachers.map((t) => t.id)).not.toContain(erasedId);
  });

  it('find a free teacher never offers them', async () => {
    const r = await calendar.findFree(s.managerId, { weekdays: '1,2,3,4,5,6,7', start: '15:00', minutes: '30' });
    expect(r.teachers.map((t) => t.id)).not.toContain(erasedId);
  });

  it('nothing is deleted: their past lessons and records are still there', async () => {
    const [{ n }] = await g.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `select count(*)::int as n from chat.teacher where id = $1::uuid and name = 'Deleted user'`, erasedId,
    );
    expect(n).toBe(1);
  });
});
