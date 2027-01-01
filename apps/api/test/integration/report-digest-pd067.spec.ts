/**
 * PD-67 (lesson management, stage 6) -- the end-of-day digest of unsent reports, and the statistics built from the lesson records.
 *
 * The seeded day: four teachers, each in a different situation, read at fixed instants so the test does not depend on the clock:
 *   T1  academy zone (Cairo)   two lessons ended with no report, one reported, one ahead   -> digest of 2 at 21:30 Cairo, once
 *   T2  New York (work pattern) one lesson ended with no report                           -> not at 21:30 Cairo (14:30 there); at 21:30 New York
 *   T3  all reported                                                                      -> never a digest
 *   T4  no zone at all, one missing                                                       -> the academy's zone
 * Real HTTP for the reports and the statistics; the service itself for the sweep (the worker only calls it on a timer).
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { LessonModule } from '../../src/lessons/lesson.module';
import { LessonService } from '../../src/lessons/lesson.service';
import { ReportDigestService } from '../../src/lessons/report-digest.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd67-digest-spec-password-1';
const DOMAIN = 'pd67digest.qa.jawwid.test';
const HOUR = 3_600_000;

const g = buildGraph();
let app: INestApplication;
let base: string;
let m: SeedManifest;
let orgId: string;
let digest: ReportDigestService;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
type Json = { error?: { code?: string } } & Record<string, any>;
async function http(subject: string, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${await tokenFor(subject)}`, ...(body ? { 'content-type': 'application/json' } : {}) };
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Json };
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
/** 21:30 in Cairo on the academy's day `offset` days from today (UTC 19:30 in winter, 18:30 in summer; either way >= 21 there). */
const CAIRO_EVENING = new Date(`${today()}T19:30:00Z`);
/** The next UTC 02:30: 21:30 (winter) or 22:30 (summer) in New York that evening, 04:30 or 05:30 in Cairo the next morning. */
const NEW_YORK_EVENING = new Date(`${addDays(today(), 1)}T02:30:00Z`);

async function boot() {
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
  digest = app.get(ReportDigestService);
}
async function closeApp() {
  const presence = app.get<Redis>(REDIS_CLIENT);
  await app.close();
  for (let i = 0; i < 40 && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  tokens.clear();
}

let slot = 40;
/** A lesson that ended long ago and has no outcome yet, for the child. */
async function unreported(childId: string): Promise<string> {
  slot += 1;
  // The statistics are for the academy's calendar month, so a lesson "long ago" must still be in this month --
  // on the 1st and 2nd of a month `now - 41h` is last month and the counts read 0. Place them at the start of the month, 20 minutes
  // apart, when that is so.
  const [{ month_start }] = await g.prisma.$queryRawUnsafe<Array<{ month_start: Date }>>(
    `select (date_trunc('month', now() at time zone z.zone) at time zone z.zone) as month_start
       from (select coalesce((select value #>> '{}' from chat.config where key = 'stats.zone'), 'Africa/Cairo') as zone) z`);
  const early = Date.now() - slot * HOUR < month_start.getTime();
  const start = new Date(early ? month_start.getTime() + (slot - 40) * 20 * 60_000 : Date.now() - slot * HOUR);
  return (await addLesson(g, app.get(LessonService), m.teachersManager.id, {
    learnerId: childId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + (early ? HOUR / 4 : HOUR / 2)).toISOString(),
  })).id;
}
async function report(subject: string, lessonId: string) {
  const r = await http(subject, 'POST', `/lessons/${lessonId}/report`, { coveredTopics: ['revision'], rating: 4 });
  expect(r.status).toBe(201);
}
const digestsOf = (teacherId: string) =>
  g.prisma.$queryRawUnsafe<Array<{ local_day: string; missing_count: number }>>(
    `select local_day::text, missing_count from chat.report_digest where teacher_id = $1::uuid order by local_day`, teacherId);
const pushesOf = (teacherId: string) =>
  g.prisma.$queryRawUnsafe<Array<{ dedupe_key: string; template_key: string; variables: any }>>(
    `select dedupe_key, template_key, variables from chat.notification where recipient_id = $1::uuid and event_type = 'report_digest' order by created_at`, teacherId);

let T: Array<{ id: string; subject: string; childId: string }>;

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd67-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd67-${orgId.slice(0, 8)}', 'PD-67 digest QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  await boot();

  // Four teachers that have a child each.
  const childOf = new Map<string, string>();
  for (const f of m.families) for (const c of f.children) if (!childOf.has(c.teacherId)) childOf.set(c.teacherId, c.id);
  T = m.teachers.filter((t) => childOf.has(t.id)).slice(0, 4).map((t) => ({ id: t.id, subject: t.subject, childId: childOf.get(t.id)! }));
  expect(T).toHaveLength(4);
  // T2 works in New York (a work pattern in force today, no availability windows).
  await g.prisma.$executeRawUnsafe(
    `insert into chat.teacher_work_pattern (organization_id, teacher_id, category, timezone, valid_from, created_by)
     values ($1::uuid, $2::uuid, 'full_shift', 'America/New_York', $3::date, $4::uuid)`, orgId, T[1]!.id, addDays(today(), -30), m.teachersManager.id);
  // The seeded day. T1: two missing, one reported, one ahead.
  await unreported(T[0]!.childId);
  await unreported(T[0]!.childId);
  await report(T[0]!.subject, await unreported(T[0]!.childId));
  const ahead = await http(m.teachersManager.subject, 'POST', '/lessons', {
    learnerId: T[0]!.childId, startsAt: new Date(Date.now() + 5 * 24 * HOUR).toISOString(), endsAt: new Date(Date.now() + 5 * 24 * HOUR + HOUR / 2).toISOString(),
  });
  expect(ahead.status).toBe(201);
  await unreported(T[1]!.childId);
  await report(T[2]!.subject, await unreported(T[2]!.childId));
  await unreported(T[3]!.childId);
});

afterAll(async () => {
  await closeApp().catch(() => undefined);
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd67-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('PD-67 the end-of-day digest', () => {
  it('before the hour nobody is due: 15:00 in Cairo', async () => {
    expect(await digest.due(new Date(`${today()}T13:00:00Z`))).toEqual([]);
  });

  it('at 21:30 in Cairo: the teachers whose own clock has reached the hour and who have a report missing -- not the one in New York, not the one who is up to date', async () => {
    const due = await digest.due(CAIRO_EVENING);
    expect(due.map((d) => [d.teacher_id, d.missing]).sort()).toEqual([[T[0]!.id, 2], [T[3]!.id, 1]].sort());
    expect(due.find((d) => d.teacher_id === T[1]!.id)).toBeUndefined();
    expect(due.find((d) => d.teacher_id === T[2]!.id)).toBeUndefined();
  });

  it('the sweep sends each one digest, counting the missing reports, and writes the day down', async () => {
    expect(await digest.sweep(CAIRO_EVENING)).toBe(2);
    const p = await pushesOf(T[0]!.id);
    expect(p).toHaveLength(1);
    expect(p[0]!.variables).toMatchObject({ count: 2 });
    expect(p[0]!.dedupe_key).toBe(`report_digest:${T[0]!.id}:${today()}`);
    expect(await digestsOf(T[0]!.id)).toEqual([{ local_day: today(), missing_count: 2 }]);
    expect(await pushesOf(T[2]!.id)).toEqual([]);
  });

  it('never twice for the same day: a second pass, and a restart, send nothing', async () => {
    expect(await digest.sweep(CAIRO_EVENING)).toBe(0);
    await closeApp();
    await boot();
    expect(await digest.sweep(new Date(CAIRO_EVENING.getTime() + HOUR))).toBe(0);
    expect(await pushesOf(T[0]!.id)).toHaveLength(1);
  });

  it('the teacher in New York is due at her own 21:30, with her one missing report; the Cairo teachers are not (their next morning)', async () => {
    const due = await digest.due(NEW_YORK_EVENING);
    expect(due.map((d) => [d.teacher_id, d.missing])).toEqual([[T[1]!.id, 1]]);
    expect(await digest.sweep(NEW_YORK_EVENING)).toBe(1);
    expect(await pushesOf(T[1]!.id)).toHaveLength(1);
  });

  it('a report written after the digest leaves the next day\'s list: the next evening lists only what is still missing', async () => {
    const open = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `select id::text from chat.lesson where teacher_id = $1::uuid and outcome is null and ends_at < now() order by ends_at limit 1`, T[0]!.id);
    await report(T[0]!.subject, open[0]!.id);
    const nextEvening = new Date(CAIRO_EVENING.getTime() + 24 * HOUR);
    const due = await digest.due(nextEvening);
    expect(due.find((d) => d.teacher_id === T[0]!.id)?.missing).toBe(1);
    expect(await digest.sweep(nextEvening)).toBeGreaterThanOrEqual(1);
    expect((await digestsOf(T[0]!.id)).map((r) => r.missing_count)).toEqual([2, 1]);
  });

  it('a teacher whose last report is written gets no digest that day', async () => {
    const open = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `select id::text from chat.lesson where teacher_id = $1::uuid and outcome is null and ends_at < now()`, T[0]!.id);
    for (const l of open) await report(T[0]!.subject, l.id);
    const dayAfter = new Date(CAIRO_EVENING.getTime() + 48 * HOUR);
    expect((await digest.due(dayAfter)).find((d) => d.teacher_id === T[0]!.id)).toBeUndefined();
  });

  it('the hour is data: outside 0-23 switches the digest off, and it is the manager\'s to edit', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.config set value = '99'::jsonb where key = 'lessons.report_digest_hour'`);
    expect(await digest.due(new Date(CAIRO_EVENING.getTime() + 72 * HOUR))).toEqual([]);
    await g.prisma.$executeRawUnsafe(`update chat.config set value = '21'::jsonb where key = 'lessons.report_digest_hour'`);
  });
});

describe('PD-67 statistics from the lesson records', () => {
  it('per teacher: scheduled, reported, missing, apologies, and why lessons were missed', async () => {
    const t = T[3]!;
    const l1 = await unreported(t.childId);
    const l2 = await unreported(t.childId);
    expect((await http(t.subject, 'POST', `/lessons/${l1}/absence`, { reasonCategory: 'illness' })).status).toBe(201);
    expect((await http(t.subject, 'POST', `/lessons/${l2}/absence`, { reasonCategory: 'illness' })).status).toBe(201);
    const r = await http(m.teachersManager.subject, 'GET', `/stats/teachers/${t.id}`);
    expect(r.status).toBe(200);
    expect(r.json.reportsMissing).toBe(1); // the digest's own lesson is still unreported
    expect(r.json.scheduled).toBeGreaterThanOrEqual(3);
    expect(r.json.absenceReasons).toEqual(expect.arrayContaining([expect.objectContaining({ outcome: 'student_no_show', reason: 'illness', lessons: 2 })]));
    const mine = await http(t.subject, 'GET', '/stats/me');
    expect(mine.json.reportsMissing).toBe(1);
    // T1 has reported; its missing count fell with the reports.
    const t1 = await http(m.teachersManager.subject, 'GET', `/stats/teachers/${T[0]!.id}`);
    expect(t1.json.reportsMissing).toBe(0);
    expect(t1.json.reports.reports).toBe(3);
  });

  it('per student: attended, apologies used against the allowance, make-ups, what remains in the package', async () => {
    const child = T[3]!.childId;
    const f = m.families.find((x) => x.children.some((c) => c.id === child))!;
    const r = await http(m.superAdmin.subject, 'GET', `/learners/${child}/progress`);
    expect(r.status).toBe(200);
    expect(r.json.apologies).toEqual({ used: 0, allowance: 2 });
    expect(r.json.makeups).toEqual({ given: 0, pending: expect.any(Number) });
    expect(r.json.package).toBeNull(); // no package on this child
    expect(f.id).toBeTruthy();
  });
});
