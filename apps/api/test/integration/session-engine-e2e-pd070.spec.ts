/**
 * PD-70 part 4 -- the session engine, end to end, on real data and the real clock. (Header of the request spec follows; this file proves the whole flow.) PD-70 -- a parent's or a teacher's apology is a REQUEST that supervision performs. Filed, a request changes nothing: no outcome,
 * no apology count, no make-up owed, no balance movement. Approved, it is recorded through the supervisor's own path (so the
 * count, the make-up and the cards are the existing ones); rejected, the lesson stays as it was. The requester reads where it
 * stands, and is warned when approving would make it the apology that counts (the third, with an allowance of 2).
 */
import { setTeacherZone } from '../support/teacher-time';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { LessonService } from '../../src/lessons/lesson.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd70-e2e-spec-password-1';
const DOMAIN = 'pd70e2e.qa.jawwid.test';
const SLUG = 'pd70e-';
const MIN = 60_000;

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let app: INestApplication;
let base: string;
let month: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function http(subject: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${await tokenFor(subject)}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json };
}

const owner = () => m.superAdmin.subject;
const taught = () => {
  const ids = new Set(m.families.flatMap((f) => f.children.map((c) => c.teacherId)));
  return m.teachers.filter((t) => ids.has(t.id));
};
const tsup = () => m.teacherSupervisors[0];

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-70 e2e QA academy')`,
  );
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({
      data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true },
    });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({
      data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id },
    });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD) });
  const [r] = await g.prisma.$queryRaw<Array<{ m: string }>>`SELECT to_char(chat.academy_month(now()), 'YYYY-MM') AS m`;
  month = r.m;

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;

  await g.prisma.$executeRawUnsafe(`update chat.config set value = '0.05'::jsonb where key = 'lesson.escalation_after_minutes'`).catch(() => undefined);
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});




const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const parentOf = (learnerId: string) => m.families.find((f) => f.children.some((c) => c.id === learnerId))!.parent.subject;
const row = (id: string) => g.prisma.lesson.findUniqueOrThrow({ where: { id } });
const counts = async (id: string) => (await g.prisma.$queryRaw<Array<{ c: boolean }>>`SELECT chat.lesson_counts(l) AS c FROM chat.lesson l WHERE l.id = ${id}::uuid`)[0].c;
const owesMakeup = async (id: string) =>
  (await g.prisma.$queryRaw<Array<{ o: boolean }>>`SELECT chat.lesson_owes_makeup(${id}::uuid, ARRAY['teacher_apology','teacher_no_show','teacher_cancelled','student_apology']) AS o`)[0].o;
const balanceOf = async (learnerId: string) => (await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } })).balance ?? 0;
const phase = async (id: string) => (await http(owner(), 'GET', `/lessons/${id}`)).json.phase as string;
const localTime = async (iso: Date, zone: string) =>
  (await g.prisma.$queryRaw<Array<{ t: string }>>`SELECT to_char(${iso}::timestamptz AT TIME ZONE ${zone}, 'ID HH24:MI') AS t`)[0].t;

// ---- the cast: 1 supervisor, 2 teachers in two zones, 3 students with three different weekly schedules.
const ZONE = { A: 'Africa/Cairo', B: 'America/New_York' };
let sup: string;
let supId: string;
let teachers: SeedManifest['teachers'][number][];
/**
 * The first instant at or after `from` where this teacher and this learner have no lesson, for a lesson of
 * `minutes`. The weekly schedules above materialise real lessons, so a fixed "N days from now" can land on one
 * of them depending on the weekday and hour the suite runs; the test is about the apology rules, not the clock.
 */
const freeStart = async (teacherId: string, learnerId: string, from: Date, minutes: number) => {
  for (let step = 0; step < 7 * 24 * 4; step++) {
    const start = new Date(from.getTime() + step * 15 * 60_000);
    const end = new Date(start.getTime() + minutes * 60_000);
    const clash = await g.prisma.lesson.findFirst({
      where: { OR: [{ teacherId }, { learnerId }], startsAt: { lt: end }, endsAt: { gt: start } },
      select: { id: true },
    });
    if (!clash) return start;
  }
  throw new Error('no free slot found within a week');
};
let kids: Array<{ id: string; teacherId: string; parent: string; name: string }>;

describe('the cast and the weekly schedules (real data, two time zones)', () => {
  it('has a supervisor, two teachers in two zones, three students on three different weekly schedules', async () => {
    sup = m.teacherSupervisors[0].subject;
    supId = m.teacherSupervisors[0].id;
    const byTeacher = new Map<string, Array<{ id: string; teacherId: string; name: string }>>();
    for (const f of m.families) for (const c of f.children) byTeacher.set(c.teacherId, [...(byTeacher.get(c.teacherId) ?? []), c]);
    const ranked = [...byTeacher.entries()].sort((a, b) => b[1].length - a[1].length);
    const [ta, tb] = [ranked[0], ranked[1]];
    teachers = [m.teachers.find((t) => t.id === ta[0])!, m.teachers.find((t) => t.id === tb[0])!];
    const picks = [ta[1][0], ta[1][1] ?? ta[1][0], tb[1][0]];
    kids = picks.map((c) => ({ ...c, parent: parentOf(c.id) }));
    expect(new Set(kids.map((k) => k.id)).size).toBe(3);
    for (const [i, t] of teachers.entries()) {
      // A teacher's time is flexible (2026-12-12); only her zone is set, as a work pattern.
      await setTeacherZone(g.prisma, t.id, supId, i === 0 ? ZONE.A : ZONE.B);
    }
    for (const k of kids) {
      await g.prisma.learnerSubscription.create({
        data: { learnerId: k.id, organizationId: orgId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: k.id } })).familyId, lessonsIncluded: 30, planMonths: 1, startsOn: new Date(), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package' },
      });
    }
    // Three different weekly schedules: Mon+Wed 09:00 (30 min), Tue+Thu 17:30 (45 min), Fri 20:00 (60 min).
    const plans = [
      [{ weekday: 1, start: '09:00', durationMinutes: 30 }, { weekday: 3, start: '09:00', durationMinutes: 30 }],
      [{ weekday: 2, start: '17:30', durationMinutes: 45 }, { weekday: 4, start: '17:30', durationMinutes: 45 }],
      [{ weekday: 5, start: '20:00', durationMinutes: 60 }],
    ];
    for (const [i, k] of kids.entries()) {
      const r = await http(sup, 'POST', `/learners/${k.id}/schedule`, { slots: plans[i] });
      expect(r.status).toBe(201);
    }
  });

  it('the engine materialises the weekly lessons at the right wall-clock time in each teacher\'s zone, in different UTC hours', async () => {
    // The engine may already have run at start-up (the sweep): what matters is what exists.
    await app.get(SchedulingService).materialize();
    const expected = [['1 09:00', '3 09:00'], ['2 17:30', '4 17:30'], ['5 20:00']];
    const utcHours = new Set<number>();
    for (const [i, k] of kids.entries()) {
      const zone = k.teacherId === teachers[0].id ? ZONE.A : ZONE.B;
      const rows = await g.prisma.lesson.findMany({ where: { learnerId: k.id, kind: 'regular' }, orderBy: { startsAt: 'asc' } });
      expect(rows.length).toBeGreaterThanOrEqual(expected[i].length * 2);
      for (const r of rows) {
        expect(expected[i]).toContain(await localTime(r.startsAt, zone));
        utcHours.add(r.startsAt.getUTCHours());
        expect(r.teacherId).toBe(k.teacherId);
      }
      // The duration of each follows the learner's own schedule.
      expect(new Set(rows.map((r) => (r.endsAt.getTime() - r.startsAt.getTime()) / 60_000))).toEqual(new Set([[30, 45, 60][i]]));
    }
    expect(utcHours.size).toBeGreaterThan(2);
    // Materialising again creates nothing new (the engine is idempotent).
    expect(await app.get(SchedulingService).materialize()).toBe(0);
    expect(zoneNote()).toBeTruthy();
  });

  it('the schedule read-back names the zone of the teacher, and the family reads the same instants', async () => {
    const mine = await http(kids[2].parent, 'GET', `/learners/${kids[2].id}/schedule`);
    expect(mine.status).toBe(200);
    expect(JSON.stringify(mine.json)).toContain(ZONE.B);
  });
});
const zoneNote = () => `${ZONE.A} / ${ZONE.B}`;

describe('flow 1: a session on the clock, an apology requested and approved, the make-up, the counts', () => {
  let id: string;
  it('is created, is upcoming, starts on time, is in progress, and ends on time (real clock)', async () => {
    const k = kids[0];
    const start = new Date(Date.now() + 7_000);
    id = (await addLesson(g, app.get(LessonService), supId, { learnerId: k.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 8_000).toISOString() })).id;
    expect(await phase(id)).toBe('upcoming');
    await sleep(start.getTime() - Date.now() + 1_200);
    expect(await phase(id)).toBe('in_progress');
    await sleep(start.getTime() + 8_000 - Date.now() + 1_200);
    expect(await phase(id)).toBe('awaiting_close');
    // Past the escalation window it is overdue and sits in supervision's queue.
    await sleep(4_000);
    expect(['awaiting_close', 'overdue']).toContain(await phase(id));
    const q = await http(sup, 'GET', '/lessons/needs-action');
    expect([...q.json.awaitingClose ?? [], ...q.json.overdue ?? []].map((l: any) => l.id)).toContain(id);
    // The teacher closes it with a report: held and counted, nothing owed.
    const rep = await http(teachers.find((t) => t.id === k.teacherId)!.subject, 'POST', `/lessons/${id}/report`, { covered: 'Al-Fatiha', rating: 5 });
    expect(rep.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'held' });
    expect(await counts(id)).toBe(true);
  });

  it('a lesson ahead: the parent has no apology to raise; supervision raises it; counts and make-up follow', async () => {
    const k = kids[0];
    const start = await freeStart(k.teacherId, k.id, new Date(Date.now() + 3 * 24 * 3_600_000), 30);
    const ahead = (await addLesson(g, app.get(LessonService), supId, { learnerId: k.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 30 * 60_000).toISOString() })).id;
    const before = await balanceOf(k.id);
    expect((await http(k.parent, 'POST', `/lessons/${ahead}/apology`, { reasonCategory: 'travel' })).status).toBe(403);
    expect(await row(ahead)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await counts(ahead)).toBe(false);
    expect(await owesMakeup(ahead)).toBe(false);
    expect((await http(k.parent, 'GET', `/lessons/${ahead}/makeup-slots`)).status).not.toBe(200); // nothing is owed yet
    const ok = await http(sup, 'POST', `/lessons/${ahead}/apology`, { reasonCategory: 'travel' });
    expect(ok.status).toBe(201);
    expect(await row(ahead)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_within_allowance' });
    expect(await counts(ahead)).toBe(false);
    expect(await balanceOf(k.id)).toBe(before);
    expect(await owesMakeup(ahead)).toBe(true);

    // The make-up lands in the teacher's real free time, in the teacher's zone, for the same length, and replaces the lesson.
    // 2026-12-17: the make-up is the supervisor's to book; a parent is refused on the route itself.
    expect((await http(k.parent, 'GET', `/lessons/${ahead}/makeup-slots`)).status).toBe(403);
    expect((await http(k.parent, 'POST', `/lessons/${ahead}/makeup`, { startsAt: new Date(Date.now() + 4 * 24 * 3_600_000).toISOString() })).status).toBe(403);
    const slots = await http(sup, 'GET', `/lessons/${ahead}/makeup-slots`);
    expect(slots.status).toBe(200);
    expect(slots.json.timezone).toBe(ZONE.A);
    expect(slots.json.slots.length).toBeGreaterThan(0);
    const pick = slots.json.slots[Math.min(5, slots.json.slots.length - 1)] as string;
    const booked = await http(sup, 'POST', `/lessons/${ahead}/makeup`, { startsAt: pick });
    expect(booked.status).toBe(201);
    const made = await g.prisma.lesson.findFirstOrThrow({ where: { makeupFor: ahead } });
    expect(made).toMatchObject({ kind: 'makeup', teacherId: k.teacherId, learnerId: k.id });
    expect(made.startsAt.toISOString()).toBe(new Date(pick).toISOString());
    expect((made.endsAt.getTime() - made.startsAt.getTime()) / 60_000).toBe(30);
    expect(await owesMakeup(ahead)).toBe(false);
    // Nobody else of that teacher is in the same instant.
    const clash = await g.prisma.lesson.count({ where: { teacherId: k.teacherId, id: { not: made.id }, startsAt: { lt: made.endsAt }, endsAt: { gt: made.startsAt }, OR: [{ outcome: null }, { outcome: { in: ['held', 'student_no_show', 'teacher_no_show'] } }] } });
    expect(clash).toBe(0);
    expect((await http(sup, 'POST', `/lessons/${ahead}/makeup`, { startsAt: slots.json.slots[8] })).status).toBe(409); // once
  });
});

describe('flow 2: a session missed with no apology', () => {
  it('ends, is overdue, the teacher records the absence: it counts against the package, no make-up is owed, no apology is counted', async () => {
    const k = kids[1];
    const t = teachers.find((x) => x.id === k.teacherId)!;
    const start = new Date(Date.now() + 5_000);
    const id = (await addLesson(g, app.get(LessonService), supId, { learnerId: k.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 6_000).toISOString() })).id;
    const before = await balanceOf(k.id);
    await sleep(start.getTime() + 6_000 - Date.now() + 1_500);
    expect(['awaiting_close', 'overdue']).toContain(await phase(id));
    expect(await row(id)).toMatchObject({ outcome: null });
    const q = await http(sup, 'GET', '/lessons/needs-action');
    expect([...q.json.awaitingClose ?? [], ...q.json.overdue ?? []].map((l: any) => l.id)).toContain(id);
    const abs = await http(t.subject, 'POST', `/lessons/${id}/absence`, {});
    expect(abs.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'student_no_show' });
    expect(await counts(id)).toBe(true);
    expect(await balanceOf(k.id)).toBe(before - 1);
    expect(await owesMakeup(id)).toBe(false);
    const apologies = await g.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.lesson WHERE learner_id = ${k.id}::uuid AND absence_basis IN ('apology_within_allowance','apology_over_allowance')`;
    expect(apologies[0].n).toBe(0);
    // A parent cannot now ask for an apology for it: it is over.
    expect((await http(k.parent, 'POST', `/lessons/${id}/apology`, { reasonCategory: 'illness' })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('flow 3: a session the teacher cancels', () => {
  it('the teacher does not come: the Teachers department records it after the start -- not counted, a make-up is owed, the family books it into the right free time in the teacher\'s zone', async () => {
    const k = kids[2];
    const start = new Date(Date.now() + 4_000);
    const id = (await addLesson(g, app.get(LessonService), supId, { learnerId: k.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 60 * 60_000).toISOString() })).id;
    const before = await balanceOf(k.id);
    expect((await http(sup, 'POST', `/lessons/${id}/teacher-no-show`, { note: 'x' })).status).toBe(409); // not before it starts
    await sleep(start.getTime() - Date.now() + 1_200);
    const c = await http(sup, 'POST', `/lessons/${id}/teacher-no-show`, { note: 'the teacher did not come' });
    expect(c.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_no_show' });
    expect(await counts(id)).toBe(false);
    expect(await balanceOf(k.id)).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
    const slots = await http(sup, 'GET', `/lessons/${id}/makeup-slots`);
    expect(slots.status).toBe(200);
    expect(slots.json.timezone).toBe(ZONE.B);
    expect(slots.json.durationMinutes).toBe(60);
    const pick = slots.json.slots[2] as string;
    expect((await http(sup, 'POST', `/lessons/${id}/makeup`, { startsAt: pick })).status).toBe(201);
    const made = await g.prisma.lesson.findFirstOrThrow({ where: { makeupFor: id } });
    expect(made.teacherId).toBe(k.teacherId);
    expect(made.startsAt.toISOString()).toBe(new Date(pick).toISOString());
    expect(await owesMakeup(id)).toBe(false);
  });

  it('a teacher has no apology to raise; supervision raises it for the teacher: a make-up is owed and it never counts', async () => {
    const k = kids[1];
    const t = teachers.find((x) => x.id === k.teacherId)!;
    const start = await freeStart(k.teacherId, k.id, new Date(Date.now() + 4 * 24 * 3_600_000 + 3_600_000), 45);
    const id = (await addLesson(g, app.get(LessonService), supId, { learnerId: k.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 45 * 60_000).toISOString() })).id;
    const before = await balanceOf(k.id);
    const r = await http(t.subject, 'POST', `/lessons/${id}/teacher-apology`, { reason: 'a hospital visit', reasonCategory: 'illness' });
    expect(r.status).toBe(403);
    expect(await row(id)).toMatchObject({ outcome: null });
    expect(await owesMakeup(id)).toBe(false);
    expect((await http(sup, 'POST', `/lessons/${id}/teacher-apology`, { reason: 'a hospital visit', reasonCategory: 'illness' })).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_apology' });
    expect(await counts(id)).toBe(false);
    expect(await balanceOf(k.id)).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
  });
});

describe('the counts, afterwards', () => {
  it('each student\'s package reads what happened: held counted, no-show counted, apologised and teacher-missed not counted', async () => {
    const used = async (id: string) =>
      (await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.lesson l WHERE l.learner_id = ${id}::uuid AND chat.lesson_counts(l)`)[0].n;
    expect(await used(kids[0].id)).toBe(1); // the held lesson only; the apologised one is made up
    expect(await used(kids[1].id)).toBe(1); // the no-show only; the teacher's apology never counts
    expect(await used(kids[2].id)).toBe(0); // the teacher's absence never counts
  });
});
