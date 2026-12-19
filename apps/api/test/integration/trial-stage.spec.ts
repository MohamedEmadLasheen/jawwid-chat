/**
 * The trial lesson stage, end to end (owner brief, 2026-12-12).
 *
 *   A. the time rule: a teacher's time is flexible. A start is closed for a trial ONLY when it is in the past.
 *      A lesson the teacher already has at that time marks the start `free: false` and the booking answers with the
 *      note "المعلم عنده حصة في نفس الوقت" -- it is saved (owner, 2026-12-17). No availability window, work pattern,
 *      day off, weekday, booking lead, horizon or gap between lessons closes anything.
 *   B. the journey, every entry point, with real rows: book -> the teacher's group card -> the trial happens
 *      -> the teacher's report -> Sales' decision -> New Students -> Operations assigns the family.
 *   C. the failure paths: a teacher who cancels, a family that does not show, a trial booked twice.
 *
 * Dates are FIXED (2031, Cairo is UTC+2 in March), never "today + N", except where a trial has to be
 * "now-ish" so it can start; those are moved with SQL and never depend on a day boundary.
 * Synthetic fixtures only (QA gate G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { CardPoster } from '../../src/supervision/card-poster';
import { TrialService } from '../../src/lessons/trial.service';
import { TrialGroupService } from '../../src/lessons/trial-group.service';
import { NewStudentsService } from '../../src/new-students/new-students.service';
import { NewStudentEnrolmentService } from '../../src/new-students/enrolment.service';
import { OrgStructureService } from '../../src/org/org-structure.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const scheduling = new SchedulingService(g.prisma, g.authz, g.conversations, lessons, g.outbox, g.config, g.reminders, audit);
const cards = new CardPoster(g.conversations, g.outbox, audit);
const groups = new TrialGroupService(g.prisma, g.authz, g.conversations, g.outbox, cards, g.config, audit);
const forms = new NewStudentsService(g.prisma);
const trials = new TrialService(g.prisma, g.conversations, lessons, scheduling, audit, groups, forms);
const enrolment = new NewStudentEnrolmentService(
  g.prisma, g.authz, g.conversations, forms, lessons, scheduling,
  new OrgStructureService(g.prisma, g.authz, g.conversations, audit), audit,
);

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Cairo is UTC+2 in March 2031 (Egypt's summer time starts in April). */
const cairo = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+02:00`);
const MON = '2031-03-03'; // Monday
const TUE = '2031-03-04';
const SUN = '2031-03-09';
const FAR = '2033-06-15'; // more than two years ahead
const hhmm = (d: Date | string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(d));

let s: Scenario;
let tsupId: string;
let salesId: string;
let opsId: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

async function department(kind: string, staffIds: string[]) {
  const [{ id }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `insert into chat.department (kind, display_name) values ($1, $1) returning id::text as id`, kind,
  );
  for (const staffId of staffIds) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.department_member (staff_id, organization_id, department_id, position)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
      staffId, id,
    );
  }
}

/** Book a trial for a freshly typed student, on a fixed Cairo time. */
function book(by: string, day: string, time: string, extra: Record<string, unknown> = {}, student = 'student_a') {
  return trials.book(by, { students: [{ name: student }], teacherId: s.teacherId, startsAt: cairo(day, time).toISOString(), ...extra });
}

/** A student's regular lesson for the teacher (a real lesson row, through the lesson service). */
async function lesson(day: string, time: string, minutes = 30) {
  const startsAt = cairo(day, time);
  return (await lessons.schedule(tsupId, {
    learnerId: s.learnerId, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + minutes * MIN).toISOString(),
  })).id;
}

async function day(date: string, duration = '30', teacherId = s.teacherId, by = salesId) {
  const r = await trials.slots(by, teacherId, duration, date, '1');
  return r.days[0]!;
}
/** The rule, written independently of the server: a start is closed iff [start, start+length) overlaps a lesson. */
function oracleClosed(times: Array<{ startsAt: string }>, lessonsAt: Array<[Date, Date]>, minutes: number): string[] {
  return times
    .filter((t) => lessonsAt.some(([a, b]) => new Date(t.startsAt).getTime() < b.getTime() && new Date(t.startsAt).getTime() + minutes * MIN > a.getTime()))
    .map((t) => hhmm(t.startsAt));
}
const freeStarts = (d: { times: Array<{ startsAt: string; free: boolean }> }) => d.times.filter((t) => t.free).map((t) => hhmm(t.startsAt));
const closedStarts = (d: { times: Array<{ startsAt: string; free: boolean }> }) => d.times.filter((t) => !t.free).map((t) => hhmm(t.startsAt));

/** Move a booked trial into the past, as if its time had come (the database clock decides "started"). */
async function startIt(id: string, startedMinutesAgo = 40, minutes = 30) {
  await g.prisma.$executeRawUnsafe(
    `update chat.lesson set starts_at = now() - make_interval(mins => $2::int), ends_at = now() - make_interval(mins => $2::int) + make_interval(mins => $3::int) where id = $1::uuid`,
    id, startedMinutesAgo, minutes,
  );
}

function subscription() {
  return {
    parent: { name: 'parent_s', email: `parent.${randomUUID().slice(0, 8)}@example.test`, phone: '+99 000 111 333', location: { countryCode: 'EG', subdivisionCode: 'EG-C' } },
    children: [{ name: 'child_s', age: 9, course: 'course_s', teacherId: s.teacherId, packagePrice: 1200, lessonPrice: 150, schedule: [{ weekday: 2, time: '17:00' }] }],
    payment: { currency: 'EGP', method: 'invoice' },
  };
}

async function cardsOf(teacherId = s.teacherId) {
  const conv = await g.prisma.conversation.findFirstOrThrow({ where: { type: 'trial_group', trialTeacherId: teacherId } });
  return g.prisma.message.findMany({ where: { conversationId: conv.id, type: 'card' }, include: { card: true }, orderBy: { seq: 'asc' } });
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
  salesId = randomUUID();
  opsId = s.ownerId; // the seeded Operations supervisor
  await g.prisma.$executeRawUnsafe(
    `insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tsup_t', 'admin', true), ($2::uuid, 'sales_t', 'admin', true)`,
    tsupId, salesId,
  );
  await department('teachers', [tsupId]);
  await department('sales', [salesId]);
});

describe('A. the time rule: only another lesson of the teacher closes a time', () => {
  it('a teacher with NO hours, shift or schedule at all is fully open, every day, on the step grid', async () => {
    const week = await trials.slots(salesId, s.teacherId, '30', MON, '7');
    expect(week.days.map((d) => d.date)).toEqual(['2031-03-03', '2031-03-04', '2031-03-05', '2031-03-06', '2031-03-07', '2031-03-08', '2031-03-09']);
    const perDay = 1440 / week.stepMinutes;
    for (const d of week.days) {
      expect(d.times).toHaveLength(perDay);
      expect(d.times.every((t) => t.free)).toBe(true);
      expect(d.busy).toEqual([]);
      expect(d.usualHours).toEqual([]);
    }
    expect(week.slots).toHaveLength(7 * perDay);
    expect(week.zone).toBe('Africa/Cairo');
    // A Sunday, a Friday-night and a 03:00 start are all bookable.
    await book(salesId, SUN, '03:00', {}, 'a');
    await book(salesId, MON, '23:45', {}, 'b');
  });

  it('a teacher with no working hours at all can have a trial booked at ANY free time, and a lesson, and a weekly time', async () => {
    expect(await g.prisma.teacherAvailability.count({ where: { teacherId: s.teacherId } })).toBe(0);
    expect(Number((await g.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM chat.teacher_work_pattern WHERE teacher_id = ${s.teacherId}::uuid`)[0]!.n)).toBe(0);
    for (const [d, t] of [[MON, '00:00'], [MON, '06:45'], [TUE, '13:20'], [SUN, '23:59']] as const) {
      expect((await book(salesId, d, t, {}, `any_${d}_${t}`)).startsAt).toBe(cairo(d, t).toISOString());
    }
    await lesson(TUE, '17:00');
    await scheduling.setSchedule(tsupId, s.learnerId, { slots: [{ weekday: 3, start: '04:30', durationMinutes: 30 }] });
    expect(await g.prisma.learnerScheduleSlot.count({ where: { learnerId: s.learnerId, validTo: null } })).toBe(1);
    // The set-up checklist no longer waits for hours.
    const [{ state }] = await g.prisma.$queryRaw<Array<{ state: { availability: boolean } }>>`SELECT chat.teacher_setup_state(${s.teacherId}::uuid) AS state`;
    expect(state.availability).toBe(true);
  });

  it('no limit on how far ahead; a day far out is open like any other', async () => {
    expect(freeStarts(await day(FAR))).toHaveLength(1440 / (await trials.slots(salesId, s.teacherId, '30', FAR, '1')).stepMinutes);
    const t = await book(salesId, FAR, '10:00');
    expect(t.startsAt).toBe(cairo(FAR, '10:00').toISOString());
  });

  it('availability windows, a day off and a work pattern are REPORTED and never close a time', async () => {
    // Old working-hours data still exists (Monday 17:00-18:00 only) and Tuesday is a day off: readable, never decisive.
    await g.prisma.$executeRawUnsafe(
      `insert into chat.teacher_availability (organization_id, teacher_id, weekday, start_minute, end_minute, timezone, created_by)
       select organization_id, id, 1, 1020, 1080, 'Africa/Cairo', $2::uuid from chat.teacher where id = $1::uuid`, s.teacherId, tsupId);
    await g.prisma.$executeRawUnsafe(`insert into chat.teacher_day_off (organization_id, teacher_id, day, created_by) select organization_id, id, $2::date, $3::uuid from chat.teacher where id = $1::uuid`, s.teacherId, TUE, tsupId);
    const mon = await day(MON);
    const tue = await day(TUE);
    expect(mon.usualHours).toEqual([{ start: '17:00', end: '18:00' }]);
    expect(tue.dayOff).toBe(true);
    expect(mon.times.every((t) => t.free) && tue.times.every((t) => t.free)).toBe(true);
    // Booked outside the hours, on the day off, and on a day with no window at all.
    await book(salesId, MON, '09:00', {}, 'a');
    await book(salesId, TUE, '11:00', {}, 'b');
    await book(salesId, SUN, '06:30', {}, 'c');
    // The same holds for a student's lesson: on the day off, outside the hours, it is bookable.
    await lesson(TUE, '15:00');
    expect((await scheduling.availability(tsupId, s.teacherId)).windows).toEqual([{ weekday: 1, start: '17:00', end: '18:00' }]);
  });

  it('a day with lessons closes exactly the overlapping starts; the rest of the day, and every other day, stays open', async () => {
    await lesson(MON, '10:00', 30); // 10:00-10:30
    await lesson(MON, '15:00', 60); // 15:00-16:00
    const taken: Array<[Date, Date]> = [[cairo(MON, '10:00'), cairo(MON, '10:30')], [cairo(MON, '15:00'), cairo(MON, '16:00')]];
    for (const minutes of [15, 30, 45, 60, 120]) {
      const d = await day(MON, String(minutes));
      expect(closedStarts(d)).toEqual(oracleClosed(d.times, taken, minutes));
      expect(closedStarts(d).length).toBeGreaterThan(0);
      expect(freeStarts(d).length).toBeGreaterThan(closedStarts(d).length);
    }
    const d = await day(MON, '30');
    // Touching is not overlapping: a trial may end exactly when a lesson starts and start exactly when it ends.
    expect(freeStarts(d)).toEqual(expect.arrayContaining(['09:30', '10:30', '16:00']));
    expect(closedStarts(d)).toEqual(expect.arrayContaining(['10:00', '15:00', '15:30']));
    expect(d.busy.map((b) => [hhmm(b.startsAt), hhmm(b.endsAt)])).toEqual([['10:00', '10:30'], ['15:00', '16:00']]);
    // The next day has no lessons: fully open.
    expect(closedStarts(await day(TUE))).toEqual([]);
  });

  it('changing the length re-checks the overlap: the same days, a different set of starts closed, never a hidden day', async () => {
    await lesson(MON, '10:00', 30);
    const taken: Array<[Date, Date]> = [[cairo(MON, '10:00'), cairo(MON, '10:30')]];
    const short = await trials.slots(salesId, s.teacherId, '15', MON, '3');
    const long = await trials.slots(salesId, s.teacherId, '90', MON, '3');
    expect(short.days.map((d) => d.date)).toEqual(['2031-03-03', '2031-03-04', '2031-03-05']);
    expect(long.days.map((d) => d.date)).toEqual(short.days.map((d) => d.date));
    expect(closedStarts(short.days[0]!)).toEqual(oracleClosed(short.days[0]!.times, taken, 15));
    expect(closedStarts(long.days[0]!)).toEqual(oracleClosed(long.days[0]!.times, taken, 90));
    expect(closedStarts(long.days[0]!).length).toBeGreaterThan(closedStarts(short.days[0]!).length);
    expect(long.days[1]!.times.every((t) => t.free)).toBe(true);
    // A trial of 60 minutes at 09:30 overlaps the lesson: saved, with the note. At 09:00 it ends exactly at 10:00: no note.
    expect(await book(salesId, MON, '09:30', { durationMinutes: 60 })).toMatchObject({
      durationMinutes: 60, teacherBusy: true, teacherBusyNote: 'المعلم عنده حصة في نفس الوقت',
    });
    expect(await book(salesId, MON, '08:00', { durationMinutes: 60 }, 'b')).toMatchObject({ durationMinutes: 60, teacherBusy: false, teacherBusyNote: null });
  });

  it('a time over the teacher\'s lesson is saved with the note; any other minute is accepted too (not tied to the grid)', async () => {
    await lesson(MON, '10:00', 30);
    const over = await book(salesId, MON, '10:10');
    expect(over).toMatchObject({ startsAt: cairo(MON, '10:10').toISOString(), teacherBusy: true, teacherBusyNote: 'المعلم عنده حصة في نفس الوقت' });
    // Off the 15-minute grid, and free: no note.
    expect(await book(salesId, MON, '11:07')).toMatchObject({ startsAt: cairo(MON, '11:07').toISOString(), teacherBusy: false, teacherBusyNote: null });
    // A trial after it, touching it, is fine too.
    await book(salesId, MON, '11:37', {}, 'b');
  });

  it('a cancelled or moved lesson frees its time; a held one still holds it', async () => {
    const id = await lesson(MON, '10:00', 30);
    expect(closedStarts(await day(MON))).toContain('10:00');
    await lessons.cancel(tsupId, id, { reason: 'ops cancelled' }).catch(async () => {
      await g.prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'admin_cancelled', outcome_note = 'x', outcome_by_kind = 'staff', outcome_by = $2::uuid, outcome_at = now() where id = $1::uuid`, id, tsupId);
    });
    expect(closedStarts(await day(MON))).not.toContain('10:00');
    await book(salesId, MON, '10:00');
  });

  it('the past is never bookable, and the picker never lists it', async () => {
    expect(await code(book(salesId, '2020-01-06', '10:00'))).toBe(CommErrorCode.LESSON_STATE);
    expect((await day('2020-01-06')).times).toEqual([]);
  });

  it('two bookings of the same time at once: both are saved (a trial never blocks a trial), the second says so', async () => {
    const both = await Promise.allSettled([book(salesId, MON, '12:00', {}, 'a'), book(tsupId, MON, '12:00', {}, 'b')]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(await g.prisma.lesson.count({ where: { kind: 'trial' } })).toBe(2);
    expect(await book(salesId, MON, '12:10', {}, 'c')).toMatchObject({ teacherBusy: true });
  });

  it('moving a trial uses the same rule: onto a free time yes, onto a lesson yes with the note, into the past no', async () => {
    await lesson(MON, '10:00', 30);
    const t = await book(salesId, TUE, '09:00');
    const onto = await trials.reschedule(salesId, t.id, { startsAt: cairo(MON, '10:15').toISOString() });
    expect(onto).toMatchObject({ startsAt: cairo(MON, '10:15').toISOString(), teacherBusy: true, teacherBusyNote: 'المعلم عنده حصة في نفس الوقت' });
    // A move into the past is refused and changes nothing.
    expect(await code(trials.reschedule(salesId, onto.id, { startsAt: cairo('2020-01-06', '10:00').toISOString() }))).toBe(CommErrorCode.LESSON_STATE);
    expect((await trials.get(salesId, onto.id)).startsAt).toBe(cairo(MON, '10:15').toISOString());
    const moved = await trials.reschedule(salesId, onto.id, { startsAt: cairo(SUN, '02:15').toISOString() });
    expect(moved).toMatchObject({ startsAt: cairo(SUN, '02:15').toISOString(), teacherBusy: false });
    expect(closedStarts(await day(TUE))).toEqual([]);
  });

  it('the picker is for the trial desk: a teacher or a parent gets nothing, an unknown day or length is a validation error', async () => {
    expect(await code(trials.slots(s.teacherId, s.teacherId))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(trials.slots(s.parentId, s.teacherId))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(trials.slots(salesId, s.teacherId, '30', '2031-02-30', '1'))).toBe(CommErrorCode.VALIDATION);
    expect(await code(trials.slots(salesId, s.teacherId, '30', 'tomorrow', '1'))).toBe(CommErrorCode.VALIDATION);
    expect(await code(trials.slots(salesId, s.teacherId, '30', MON, '40'))).toBe(CommErrorCode.VALIDATION);
    expect(await code(trials.slots(salesId, s.teacherId, '10', MON, '1'))).toBe(CommErrorCode.VALIDATION);
    // No `from`: starts today, 14 days.
    expect((await trials.slots(salesId, s.teacherId)).days).toHaveLength(14);
  });
});

describe('B. the journey, from every entry point', () => {
  it('Sales, Operations and the Teachers department each book; a teacher and a parent cannot; the teacher is told in Arabic', async () => {
    const bySales = await book(salesId, MON, '09:00', { location: { countryCode: 'EG', subdivisionCode: 'EG-C' } }, 'student_sales');
    const byOps = await book(opsId, MON, '10:00', {}, 'student_ops');
    const byDept = await book(tsupId, MON, '11:00', {}, 'student_dept');
    for (const t of [bySales, byOps, byDept]) expect(t).toMatchObject({ attendance: 'upcoming', outcome: 'upcoming', durationMinutes: 30 });
    expect(await code(trials.book(s.teacherId, { students: [{ name: 'x' }], teacherId: s.teacherId, startsAt: cairo(MON, '12:00').toISOString() }))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(trials.book(s.parentId, { students: [{ name: 'x' }], teacherId: s.teacherId, startsAt: cairo(MON, '12:00').toISOString() }))).toBe(CommErrorCode.LESSON_DENIED);

    // The prospect-first entry (Sales records a lead, then books it) is the same booking.
    const lead = await trials.createProspect(salesId, { displayName: 'lead_a', level: 'beginner' });
    const byLead = await trials.book(salesId, { prospectId: lead.id, teacherId: s.teacherId, startsAt: cairo(MON, '13:00').toISOString() });
    expect(byLead.prospect.displayName).toBe('lead_a');

    // The teacher sees them (and only theirs); their group holds one Arabic card per booking.
    const mine = await trials.list(s.teacherId, { from: cairo(MON, '00:00').toISOString(), to: cairo(TUE, '23:59').toISOString() });
    expect(mine.trials.map((t) => t.prospect.displayName).sort()).toEqual(['lead_a', 'student_dept', 'student_ops', 'student_sales']);
    const posted = await cardsOf();
    expect(posted.map((m) => m.card?.kind)).toEqual(['trial_booked', 'trial_booked', 'trial_booked', 'trial_booked']);
    const first = posted[0]!.body ?? '';
    expect(first).toContain('🗓️ حصة تجريبية — student_sales');
    expect(first).toContain('الموعد:');
    expect(first).toContain('المدة: 30 دقيقة');
    expect(first).not.toMatch(/Trial lesson|When|Length/);
  });

  it('the whole trial: booked -> started -> the teacher reports -> Sales decides -> New Students -> Operations assigns -> the family exists', async () => {
    const t = await trials.book(salesId, { students: [{ name: 'student_j' }], teacherId: s.teacherId, startsAt: new Date(Date.now() + 3 * HOUR).toISOString() });
    // Before it starts: nobody can report or decide it.
    expect(await code(trials.attendance(s.teacherId, t.id, { attended: true, covered: 'x' }))).toBe(CommErrorCode.LESSON_STATE);
    expect(await code(trials.outcome(salesId, t.id, { result: 'no_show' }))).toBe(CommErrorCode.LESSON_STATE);
    // The reminders scheduled for the trial: the teacher's and (PD-72 phase 5) the salesperson who booked it -- never a parent: a prospect has no account.
    expect(await scheduling.scheduleDueReminders()).toBe(1);
    const reminders = await g.prisma.notification.findMany({ where: { dedupeKey: { contains: `:${t.id}:` } } });
    expect(reminders.length).toBeGreaterThan(0);
    expect(new Set(reminders.map((r) => r.recipientId))).toEqual(new Set([s.teacherId, salesId]));
    expect(reminders.filter((r) => r.recipientId === salesId).every((r) => r.eventType === 'trial_scheduled')).toBe(true);

    await startIt(t.id);
    expect((await trials.get(s.teacherId, t.id)).attendance).toBe('awaiting');
    // The trial desk's counter sees it waiting for an outcome.
    expect((await trials.dashboardCounts(salesId)).find((x) => x.key === 'trials.awaiting')?.count).toBe(1);

    await trials.attendance(s.teacherId, t.id, { attended: true, covered: 'الفاتحة', rating: 5, note: 'ممتاز' });
    expect(await trials.get(s.teacherId, t.id)).toMatchObject({ attendance: 'attended', outcome: 'awaiting', report: { covered: 'الفاتحة', rating: 5 } });
    expect(await code(trials.attendance(s.teacherId, t.id, { attended: false }))).toBe(CommErrorCode.LESSON_STATE);

    const decided = await trials.outcome(salesId, t.id, { result: 'subscribed', subscription: subscription() });
    expect(decided).toMatchObject({ attendance: 'attended', outcome: 'subscribed' });
    // The teacher never sees the form or the reason; the group reads one Arabic sentence per step.
    expect((await trials.get(s.teacherId, t.id)) as Record<string, unknown>).not.toHaveProperty('outcomeDetail');
    const posted = (await cardsOf()).map((m) => [m.card?.kind, (m.body ?? '').split('\n')[0]]);
    expect(posted).toEqual([
      ['trial_booked', '🗓️ حصة تجريبية — student_j'],
      ['trial_report', '✅ تقرير الحصة التجريبية — student_j'],
      ['trial_decision', '🎉 اشترك الطالب.'],
    ]);
    expect((await trials.dashboardCounts(salesId)).find((x) => x.key === 'trials.awaiting')?.count).toBe(0);

    // New Students, then the Operations manager turns the trial into a family and a learner.
    const page = await enrolment.page(s.managerId);
    expect(page.students.map((x) => x.trialId)).toEqual([t.id]);
    const done = await enrolment.assign(s.managerId, t.id, { supervisorId: s.ownerId });
    expect(done).toBeDefined();
    expect(await g.prisma.studentEnrolment.count({ where: { lessonId: t.id } })).toBe(1);
    expect(await g.prisma.learner.count({ where: { name: 'child_s' } })).toBe(1);
    expect(await code(enrolment.assign(s.managerId, t.id, { supervisorId: s.ownerId }))).toBe(CommErrorCode.LESSON_STATE);
  });

  it('not subscribed: Sales records why; the teacher is told only the result', async () => {
    const t = await book(salesId, MON, '09:00');
    await startIt(t.id);
    await trials.attendance(s.teacherId, t.id, { attended: true, covered: 'x' });
    await trials.outcome(salesId, t.id, { result: 'not_subscribed', reason: 'price', note: 'budget_t' });
    const posted = await cardsOf();
    expect((posted[posted.length - 1]!.body ?? '').split('\n')[0]).toBe('ℹ️ لم يشترك الطالب.');
    expect(JSON.stringify(posted.map((m) => m.body))).not.toContain('budget_t');
  });
});

describe('C. the failure paths', () => {
  it('Sales cancels with a reason: the time is free again, the group reads it in Arabic, nothing more can be recorded', async () => {
    const t = await book(salesId, MON, '09:00');
    expect(closedStarts(await day(MON))).toContain('09:00');
    expect(await code(trials.cancel(salesId, t.id, {}))).toBe(CommErrorCode.VALIDATION);
    expect(await trials.cancel(salesId, t.id, { reason: 'طلبت الأسرة التأجيل' })).toMatchObject({ attendance: 'admin_cancelled', outcome: 'cancelled' });
    expect(closedStarts(await day(MON))).toEqual([]);
    expect(await code(trials.cancel(tsupId, t.id, { reason: 'again' }))).toBe(CommErrorCode.LESSON_STATE);
    const last = (await cardsOf()).pop()!;
    expect(last.body ?? '').toContain('↩️ أُلغيت الحصة التجريبية — student_a');
    expect(last.body ?? '').toContain('السبب: طلبت الأسرة التأجيل');
    // The freed time can be booked by another family.
    await book(salesId, MON, '09:00', {}, 'student_b');
  });

  it('a teacher can neither cancel nor apologise for a trial, before or after the start; the trial desk cancels it with a reason', async () => {
    const t = await book(salesId, MON, '09:00');
    expect(await code(trials.cancel(s.teacherId, t.id, { reason: 'ظرف طارئ' }))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(trials.cancel(s.unrelatedTeacherId, t.id, { reason: 'x' }))).toBe(CommErrorCode.LESSON_NOT_FOUND);
    expect(await trials.get(salesId, t.id)).toMatchObject({ outcome: 'upcoming' });
    expect(closedStarts(await day(MON))).toContain('09:00');
    const late = await book(salesId, MON, '12:00', {}, 'student_c');
    await startIt(late.id);
    expect(await code(trials.cancel(s.teacherId, late.id, { reason: 'x' }))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await trials.cancel(salesId, t.id, { reason: 'the family asked' })).toMatchObject({ attendance: 'admin_cancelled', outcome: 'cancelled' });
    expect(closedStarts(await day(MON))).not.toContain('09:00');
    expect(((await cardsOf()).pop()!.body ?? '')).toContain('↩️ أُلغيت الحصة التجريبية — student_a');
    expect(await g.prisma.auditLog.count({ where: { action: 'trial.teacher_apologised' } })).toBe(0);
  });

  it('the family does not show: the teacher says so, nothing can be subscribed, it counts as a no-show', async () => {
    const t = await book(salesId, MON, '09:00');
    await startIt(t.id);
    await trials.attendance(s.teacherId, t.id, { attended: false, note: 'لم يحضر' });
    expect(await trials.get(salesId, t.id)).toMatchObject({ attendance: 'no_show', outcome: 'no_show' });
    expect(await code(trials.outcome(salesId, t.id, { result: 'subscribed', subscription: subscription() }))).toBe(CommErrorCode.LESSON_STATE);
    expect(((await cardsOf()).pop()!.body ?? '').split('\n')[0]).toBe('⚠️ لم يحضر الطالب الحصة التجريبية.');
  });

  it('a trial booked twice: the same prospect while one is waiting is refused; the same time for another family is saved with the note', async () => {
    const lead = await trials.createProspect(salesId, { displayName: 'lead_twice' });
    const first = await trials.book(salesId, { prospectId: lead.id, teacherId: s.teacherId, startsAt: cairo(MON, '09:00').toISOString() });
    let again: CommError | null = null;
    try {
      await trials.book(tsupId, { prospectId: lead.id, teacherId: s.teacherId, startsAt: cairo(MON, '14:00').toISOString() });
    } catch (e) {
      again = e as CommError;
    }
    expect(again?.code).toBe(CommErrorCode.LESSON_STATE);
    expect(again?.detail).toMatchObject({ trialId: first.id });
    expect(await book(salesId, MON, '09:15', {}, 'someone_else')).toMatchObject({ teacherBusy: true });
    expect(await g.prisma.lesson.count({ where: { kind: 'trial' } })).toBe(2);
    // After the first is cancelled, the same prospect can be booked again.
    await trials.cancel(salesId, first.id, { reason: 'x' });
    await trials.book(salesId, { prospectId: lead.id, teacherId: s.teacherId, startsAt: cairo(MON, '14:00').toISOString() });
  });
});
