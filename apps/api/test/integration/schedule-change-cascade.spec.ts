/**
 * A change of a student's weekly times must reach every place that holds them,
 * from the change onward (production, 2026-12-17: a supervisor changed a
 * student's times and the old ones stayed on the calendars).
 *
 *   - a dropped weekly time loses its open lessons (they become `rescheduled`)
 *   - a new weekly time gets its lessons, also one that is later TODAY
 *   - a changed time is a drop and an add
 *   - a lesson kept across an earlier change (same weekday and time) is still
 *     dropped by a later change: it points at an older, already ended slot
 *   - a paused lesson stays paused; past, held and reported lessons never change
 *   - the family group is told once, and only when the times really changed
 *
 * Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);

const TZ = 'Africa/Cairo';
let s: Scenario;
let groupId: string;
let tsupId: string;

/** ISO weekday of the day `days` ahead in the teacher's zone. Only used 2..6 days ahead: safely in the future. */
async function weekdayIn(days: number): Promise<number> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: number }>>(
    `select extract(isodow from (now() at time zone '${TZ}')::date + ${days})::int as d`,
  );
  return d;
}

const slot = (weekday: number, start: string) => ({ weekday, start, durationMinutes: 30 });
const set = (slots: Array<ReturnType<typeof slot>>) => scheduling.setSchedule(tsupId, s.learnerId, { slots });

type Row = { id: string; local: string; wd: number; outcome: string | null };
/** The learner's lessons from now on, in the teacher's zone. */
async function upcoming(): Promise<Row[]> {
  return g.prisma.$queryRawUnsafe<Row[]>(
    `select id::text, to_char(starts_at at time zone '${TZ}', 'HH24:MI') as local,
            extract(isodow from starts_at at time zone '${TZ}')::int as wd, outcome
       from chat.lesson where learner_id = $1::uuid and starts_at > now() order by starts_at`, s.learnerId,
  );
}
const open = (rows: Row[]) => rows.filter((r) => r.outcome === null);
const times = (rows: Row[]) => [...new Set(rows.map((r) => `${r.wd}@${r.local}`))].sort();

async function cards() {
  return g.prisma.message.findMany({ where: { conversationId: groupId, type: 'card' }, include: { card: true }, orderBy: { seq: 'asc' } });
}

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key like 'lesson.%'`);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key like 'lesson.%'`);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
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

describe('a change of weekly times follows everywhere', () => {
  it('drops a slot: its open lessons close, the kept ones stay the same lessons', async () => {
    const [a, b] = [await weekdayIn(2), await weekdayIn(3)];
    await set([slot(a, '18:00'), slot(b, '18:00')]);
    const before = await upcoming();
    expect(times(open(before))).toEqual([`${a}@18:00`, `${b}@18:00`].sort());
    const keptIds = before.filter((r) => r.wd === a).map((r) => r.id);

    await set([slot(a, '18:00')]);
    const after = await upcoming();
    expect(times(open(after))).toEqual([`${a}@18:00`]);
    expect(open(after).map((r) => r.id).sort()).toEqual(keptIds.sort()); // not closed and re-created
    expect(after.filter((r) => r.wd === b).every((r) => r.outcome === 'rescheduled')).toBe(true);
  });

  it('adds a slot: its lessons are created', async () => {
    const [a, b] = [await weekdayIn(2), await weekdayIn(3)];
    await set([slot(a, '18:00')]);
    await set([slot(a, '18:00'), slot(b, '19:30')]);
    expect(times(open(await upcoming()))).toEqual([`${a}@18:00`, `${b}@19:30`].sort());
  });

  it('changes a time: the old time closes, the new one is created', async () => {
    const a = await weekdayIn(2);
    await set([slot(a, '18:00')]);
    await set([slot(a, '19:00')]);
    const rows = await upcoming();
    expect(times(open(rows))).toEqual([`${a}@19:00`]);
    expect(rows.filter((r) => r.local === '18:00').every((r) => r.outcome === 'rescheduled')).toBe(true);
  });

  it('a lesson kept across an earlier change is still dropped by a later one', async () => {
    const [a, b, c] = [await weekdayIn(2), await weekdayIn(3), await weekdayIn(4)];
    await set([slot(a, '18:00'), slot(b, '18:00')]);
    await set([slot(a, '18:00'), slot(c, '18:00')]); // a is kept: its lessons still point at the FIRST slot
    await set([slot(c, '18:00')]); // a is dropped
    const rows = await upcoming();
    expect(times(open(rows))).toEqual([`${c}@18:00`]);
    expect(rows.filter((r) => r.wd === a).every((r) => r.outcome === 'rescheduled')).toBe(true);
  });

  it('adds a slot later TODAY: today\'s lesson is created (a teacher can then report it)', async () => {
    const [{ mod, day, wd }] = await g.prisma.$queryRawUnsafe<Array<{ mod: number; day: string; wd: number }>>(
      `select (extract(hour from now() at time zone '${TZ}') * 60 + extract(minute from now() at time zone '${TZ}'))::int as mod,
              to_char(now() at time zone '${TZ}', 'YYYY-MM-DD') as day,
              extract(isodow from now() at time zone '${TZ}')::int as wd`,
    );
    // "Later today" does not exist in the last hours of the day: that window cannot run this case.
    if (mod > 22 * 60) return;
    const start = Math.ceil((mod + 60) / 15) * 15;
    const hhmm = `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`;
    await set([slot(await weekdayIn(3), '18:00')]);
    await set([slot(await weekdayIn(3), '18:00'), slot(wd, hhmm)]);
    const today = await g.prisma.$queryRawUnsafe<Array<{ outcome: string | null }>>(
      `select outcome from chat.lesson where learner_id = $1::uuid
          and to_char(starts_at at time zone '${TZ}', 'YYYY-MM-DD') = $2 and to_char(starts_at at time zone '${TZ}', 'HH24:MI') = $3`,
      s.learnerId, day, hhmm,
    );
    expect(today).toEqual([{ outcome: null }]);
  });

  it('a paused lesson stays paused when the times change', async () => {
    const [a, b] = [await weekdayIn(2), await weekdayIn(3)];
    await set([slot(a, '18:00'), slot(b, '18:00')]);
    const next = (await upcoming()).find((r) => r.wd === b)!;
    await g.prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'suspended' where id = $1::uuid`, next.id);
    await set([slot(a, '18:00')]);
    const row = (await upcoming()).find((r) => r.id === next.id)!;
    expect(row.outcome).toBe('suspended');
  });

  it('past, held and reported lessons are never touched', async () => {
    const [a, b] = [await weekdayIn(2), await weekdayIn(3)];
    await set([slot(a, '18:00'), slot(b, '18:00')]);
    const slotB = await g.prisma.learnerScheduleSlot.findFirstOrThrow({ where: { learnerId: s.learnerId, weekday: b, validTo: null } });
    // A lesson of the dropped slot, yesterday: held; and one two days ago that nobody closed.
    for (const [days, outcome] of [[1, 'held'], [2, null]] as const) {
      await g.prisma.$executeRawUnsafe(
        `insert into chat.lesson (organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, schedule_slot_id, outcome)
         values (chat.default_organization_id(), $1::uuid, $2::uuid, 'regular', now() - make_interval(days => $3::int), now() - make_interval(days => $3::int) + interval '30 minutes',
                 'system', $4::uuid, $5)`,
        s.learnerId, s.teacherId, days, slotB.id, outcome,
      );
    }
    const snap = () => g.prisma.$queryRawUnsafe<Array<{ id: string; outcome: string | null; revision: number }>>(
      `select id::text, outcome, revision from chat.lesson where learner_id = $1::uuid and starts_at < now() order by starts_at`, s.learnerId);
    const before = await snap();
    expect(before).toHaveLength(2);
    await set([slot(a, '18:00')]);
    expect(await snap()).toEqual(before);
  });

  it('tells the family group once, and not when the times are unchanged', async () => {
    const [a, b] = [await weekdayIn(2), await weekdayIn(3)];
    await set([slot(a, '18:00')]);
    await set([slot(a, '18:00'), slot(b, '18:00')]);
    await set([slot(a, '18:00'), slot(b, '18:00')]); // the same times again
    const kinds = (await cards()).map((c) => c.card?.kind);
    expect(kinds.filter((k) => k === 'schedule_change_decided')).toHaveLength(2);
  });
});
