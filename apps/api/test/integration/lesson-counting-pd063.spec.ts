/**
 * PD-63 stage 1 -- ONE definition of "this lesson counts", over the real HTTP routes on the synthetic PD-8 organization.
 *
 * A held lesson is un-counted by a supervisor, and then, from the same one rule (chat.lesson_counts):
 *   - the package balance rises by one,
 *   - the teacher's pay for that lesson drops,
 *   - the statistics move (consumed), while what happened (conducted) does not,
 *   - the group card carries the reason,
 *   - the audit row exists,
 *   - nothing was deleted: the lesson, its report and every decision are still there, and the database refuses to edit them.
 * Counting it again reverses all of it; a correction of the outcome after a decision returns the lesson to the default.
 */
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
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd63-counting-spec-password-1';
const DOMAIN = 'pd63count.qa.jawwid.test';
const SLUG = 'pd63-';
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
let teacher: SeedManifest['teachers'][number];
let learnerId: string;
let lessonId: string;

const balance = async () => (await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } })).balance;
const paidMinutes = async () => (await http(owner(), 'GET', `/teacher-files/${teacher.id}/finance?month=${month}`)).json.summary[0].paidMinutes as number;
async function stat() {
  const t = await http(owner(), 'GET', `/stats/teachers?month=${month}`);
  return t.json.teachers.find((x: any) => x.teacher.id === teacher.id) as { consumed: { lessons: number }; summary: { conducted: number; consumed: number } };
}
const decisions = () => g.prisma.lessonCountDecision.findMany({ where: { lessonId }, orderBy: { decidedAt: 'asc' } });

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-63 QA academy')`,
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

  // An hourly teacher with one held lesson inside a package of 8.
  teacher = taught()[0];
  learnerId = m.families.flatMap((f) => f.children).find((c) => c.teacherId === teacher.id)!.id;
  await http(owner(), 'POST', `/teacher-files/${teacher.id}/finance/terms`, {
    effectiveMonth: month, salaryType: 'hourly', currency: 'USD', hourlyRate: '12.00', reason: 'hourly contract',
  });
  await g.prisma.learnerSubscription.create({
    data: { learnerId, organizationId: orgId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).familyId, lessonsIncluded: 8, planMonths: 1, startsOn: new Date(), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package' },
  });
  const start = Date.now() - 40 * MIN;
  const lesson = await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, {
    learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
  });
  lessonId = lesson.id;
  expect((await http(teacher.subject, 'POST', `/lessons/${lessonId}/report`, { covered: 'Al-Fatiha', rating: 5 })).status).toBe(201);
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

describe('a held lesson counts by default', () => {
  it('is taken from the package, paid, and consumed in the statistics', async () => {
    expect(await balance()).toBe(7);
    expect(await paidMinutes()).toBe(30);
    expect((await stat()).consumed.lessons).toBe(1);
  });
});

describe('a supervisor sets it to "not counted"', () => {
  let lessonRowsBefore: number;
  it('refuses a reason outside the fixed list, an "other" with no note, and anyone who is not a supervisor', async () => {
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'not_count', reasonCode: 'because' })).status).toBe(400);
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'not_count', reasonCode: 'other' })).status).toBe(400);
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'count', reasonCode: 'technical_problem' })).status).toBe(400);
    for (const who of [teacher.subject, m.families[0].parent.subject]) {
      expect([403, 404]).toContain((await http(who, 'POST', `/lessons/${lessonId}/counting`, { action: 'not_count', reasonCode: 'technical_problem' })).status);
    }
    expect(await decisions()).toHaveLength(0);
  });

  it('the balance rises by one, the pay drops, the statistics move, and what happened does not change', async () => {
    lessonRowsBefore = await g.prisma.lesson.count();
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'not_count', reasonCode: 'technical_problem', note: 'The call dropped for twenty minutes' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ lessonId, counts: false, wasCounted: true });

    expect(await balance()).toBe(8);
    expect(await paidMinutes()).toBe(0);
    const s = await stat();
    expect(s.consumed.lessons).toBe(0);
    expect(s.summary.consumed).toBe(0);
    // It still took place: the outcome lines do not move.
    expect(s.summary.conducted).toBe(1);
    const lesson = await g.prisma.lesson.findUniqueOrThrow({ where: { id: lessonId }, include: { report: true } });
    expect(lesson.outcome).toBe('held');
    expect(lesson.report?.deletedAt).toBeNull();
  });

  it('the group card carries the reason, and the audit row exists', async () => {
    const cards = await g.prisma.messageCard.findMany({ where: { lessonId, kind: 'lesson_count_changed' }, include: { message: true } });
    expect(cards).toHaveLength(1);
    expect(cards[0].payload).toMatchObject({ counted: false, wasCounted: true, reasonCode: 'technical_problem', reason: 'The call dropped for twenty minutes' });
    const body = cards[0].message.body as string;
    // The family's language (Arabic here): the new state, the fixed reason, the supervisor's own words, and the package line.
    expect(body).toContain('لم تُحتسب');
    expect(body).toContain('مشكلة تقنية');
    expect(body).toContain('The call dropped for twenty minutes');
    expect(body).toContain('أُعيدت حصة واحدة إلى الباقة');

    const audit = await g.prisma.auditLog.findMany({ where: { action: 'lesson.counting_decided', entityId: lessonId } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: m.superAdmin.id, before: { counts: true }, reason: 'The call dropped for twenty minutes' });
    expect(audit[0].after).toMatchObject({ counts: false, reasonCode: 'technical_problem' });
  });

  it('nothing was deleted, and the database refuses to edit or delete a decision', async () => {
    expect(await g.prisma.lesson.count()).toBe(lessonRowsBefore);
    const [d] = await decisions();
    expect(d).toMatchObject({ decision: 'not_counted', reasonCode: 'technical_problem', decidedBy: m.superAdmin.id, lessonOutcome: 'held' });
    await expect(g.prisma.$executeRawUnsafe(`update chat.lesson_count_decision set decision = 'counted'`)).rejects.toThrow(/never edited or deleted/);
    await expect(g.prisma.$executeRawUnsafe(`delete from chat.lesson_count_decision`)).rejects.toThrow(/never edited or deleted/);
    expect(await decisions()).toHaveLength(1);
  });

  it('setting it to the state it is already in is refused (API and database)', async () => {
    const again = await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'not_count', reasonCode: 'goodwill' });
    expect(again.status).toBe(409);
    await expect(g.prisma.lessonCountDecision.create({
      data: { organizationId: orgId, lessonId, decision: 'not_counted', reasonCode: 'goodwill', lessonOutcome: 'held', decidedBy: m.superAdmin.id },
    })).rejects.toThrow(/already does not count/);
  });
});

describe('counting it again reverses all of it', () => {
  it('balance, pay and statistics return; a second card says why', async () => {
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'count', reasonCode: 'lesson_was_given' });
    expect(r.status).toBe(201);
    expect(await balance()).toBe(7);
    expect(await paidMinutes()).toBe(30);
    expect((await stat()).consumed.lessons).toBe(1);
    const cards = await g.prisma.messageCard.findMany({ where: { lessonId, kind: 'lesson_count_changed' }, include: { message: true }, orderBy: { message: { seq: 'asc' } } });
    expect(cards).toHaveLength(2);
    expect(cards[1].message.body).toContain('حُسبت');
    expect(cards[1].message.body).toContain('خُصمت حصة واحدة من الباقة');
    expect(await decisions()).toHaveLength(2);
  });
});

describe('"have the report written again" asks the teacher, and changes no counting', () => {
  it('goes through the existing report correction request', async () => {
    const before = await g.prisma.lessonCountDecision.count();
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action: 'rewrite', reasonCode: 'report_incomplete', note: 'No topics were written' });
    expect(r.status).toBe(201);
    expect(r.json.action).toBe('rewrite');
    expect(await g.prisma.lessonCountDecision.count()).toBe(before);
    const asked = await g.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.report_correction_request WHERE lesson_id = ${lessonId}::uuid`;
    expect(asked[0].n).toBe(1);
  });
});

describe('a decision belongs to the outcome it was made for', () => {
  it('correcting the outcome afterwards returns the lesson to the default for the new outcome', async () => {
    // The latest decision says "counted". The outcome becomes a student apology, which costs nothing by default.
    const fixed = await http(owner(), 'POST', `/lessons/${lessonId}/correction`, { outcome: 'student_apology', apologyTiming: 'before_start', reason: 'The family had excused it' });
    expect(fixed.status).toBe(201);
    expect(await balance()).toBe(8);
    expect(await paidMinutes()).toBe(0);
    expect(await decisions()).toHaveLength(2);
  });

  it('a lesson with no report has nothing to count', async () => {
    const start = Date.now() - 35 * MIN;
    const open = await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, {
      learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
    });
    const r = await http(owner(), 'POST', `/lessons/${open.id}/counting`, { action: 'count', reasonCode: 'lesson_was_given' });
    expect(r.status).toBe(409);
    expect(await g.prisma.lessonCountDecision.count({ where: { lessonId: open.id } })).toBe(0);
  });
});

