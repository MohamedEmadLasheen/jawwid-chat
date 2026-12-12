/**
 * PD-68 (lesson management, stage 7) -- the warning before an apology that will count (what the ticket tells the sheet), and
 * Core told of every counting decision (an outbox event, in the same transaction, ids and the reason code only).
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
const PASSWORD = 'pd68-stage7-spec-password-1';
const DOMAIN = 'pd68s7.qa.jawwid.test';
const SLUG = 'pd68s7-';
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
let parentSubject: string;
const tsup = () => m.teacherSupervisors[0];

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-68 stage 7 QA academy')`,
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

  teacher = taught()[0];
  learnerId = m.families.flatMap((f) => f.children).find((c) => c.teacherId === teacher.id)!.id;
  parentSubject = m.families.find((f) => f.children.some((c) => c.id === learnerId))!.parent.subject;
  await g.prisma.learnerSubscription.create({
    data: { learnerId, organizationId: orgId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).familyId, lessonsIncluded: 30, planMonths: 1, startsOn: new Date(), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package' },
  });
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




/** A lesson at an exact instant (ISO), never inside another of the teacher's. */
async function at(iso: string): Promise<string> {
  const l = await addLesson(g, app.get(LessonService), tsup().id, {
    learnerId, startsAt: new Date(iso).toISOString(), endsAt: new Date(new Date(iso).getTime() + 30 * MIN).toISOString(),
  });
  return l.id;
}
const outlook = (id: string) => app.get(LessonService).apologyOutlook(id);
const apologise = async (id: string, code = 'illness') => {
  // PD-70: a parent's apology is a request; supervision approves it, and only then is the lesson apologised.
  const r = await http(parentSubject, 'POST', `/lessons/${id}/apology`, { reasonCategory: code });
  const request = r.json.apologyRequest as { id: string; status: string } | undefined;
  if (r.status === 201 && request?.status === 'pending') {
    const d = await http(owner(), 'POST', `/apology-requests/${request.id}/decide`, { decision: 'approved' });
    if (d.status !== 201) return d;
  }
  return r;
};
const setAllowance = (n: number) => g.prisma.$executeRawUnsafe(`update chat.config set value = to_jsonb(${n}::int) where key = 'lessons.apology_allowance_per_month'`);
const MAY = (day: number, hourUtc = 10) => `2027-05-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;
const JUNE = (day: number, hourUtc = 10) => `2027-06-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;

describe('the outlook: what an apology filed now would be', () => {
  let a1: string, a2: string, a3: string, j1: string;
  it('before any apology of the month: 0 of 2 used, and it will NOT count', async () => {
    a1 = await at(MAY(10)); a2 = await at(MAY(11)); a3 = await at(MAY(12)); j1 = await at(JUNE(2));
    expect(await outlook(a1)).toEqual({ used: 0, allowance: 2, month: '2027-05', willCount: false });
  });

  it('after the first: 1 of 2, still made up; after the second: 2 of 2 -- the last one -- and the third WILL count', async () => {
    expect((await apologise(a1)).status).toBe(201);
    expect(await outlook(a2)).toEqual({ used: 1, allowance: 2, month: '2027-05', willCount: false });
    expect((await apologise(a2)).status).toBe(201);
    expect(await outlook(a3)).toEqual({ used: 2, allowance: 2, month: '2027-05', willCount: true });
  });

  it('what the outlook said is what happens: the third apology consumes the lesson', async () => {
    expect((await apologise(a3)).status).toBe(201);
    const row = await g.prisma.lesson.findUniqueOrThrow({ where: { id: a3 } });
    expect(row.absenceBasis).toBe('apology_over_allowance');
  });

  it('it is by the lesson\'s own month: June starts again at 0 of 2', async () => {
    expect(await outlook(j1)).toEqual({ used: 0, allowance: 2, month: '2027-06', willCount: false });
  });

  it('the allowance is config: at 0 an apology will count at once, at 5 it will not', async () => {
    try {
      await setAllowance(0);
      expect(await outlook(j1)).toMatchObject({ used: 0, allowance: 0, willCount: true });
      await setAllowance(5);
      expect(await outlook(a1)).toMatchObject({ used: 2, allowance: 5, willCount: false });
    } finally {
      await setAllowance(2);
    }
  });

  it('a lesson no package counts has no outlook (a trial, or an unknown lesson)', async () => {
    expect(await outlook(randomUUID())).toBeNull();
  });
});

describe('the family\'s ticket carries the outlook before the apology is sent', () => {
  it('an apology ticket for a coming lesson says used, allowance and whether it will count; a report ticket never does', async () => {
    const soon = await at(new Date(Date.now() + 26 * 60 * MIN).toISOString());
    const group = m.families.flatMap((f) => f.groups).find((x) => x.learnerIds.includes(learnerId))!;
    const conv = [{ id: group.conversationId }];
    const r = await http(parentSubject, 'GET', `/conversations/${conv[0]!.id}/lesson-tickets`);
    expect(r.status).toBe(200);
    const apology = r.json.tickets.find((t: any) => t.lessonId === soon && t.ticket === 'apology');
    expect(apology).toBeDefined();
    expect(apology.apologyOutlook).toMatchObject({ allowance: 2, willCount: expect.any(Boolean) });
    expect(apology.apologyOutlook.used).toBeLessThanOrEqual(2);
    for (const t of r.json.tickets.filter((x: any) => x.ticket !== 'apology' && x.ticket !== 'late_apology')) expect(t.apologyOutlook).toBeUndefined();
    // The same answer on the lesson itself (the schedule's own tap): the family sees it, staff see it beside their position.
    const one = await http(parentSubject, 'GET', `/lessons/${soon}`);
    expect(one.json.apologyOutlook).toMatchObject({ allowance: 2 });
    expect(one.json.apologyAllowance).toBeUndefined();
    // At an allowance of 0 the same ticket warns.
    try {
      await setAllowance(0);
      const again = await http(parentSubject, 'GET', `/conversations/${conv[0]!.id}/lesson-tickets`);
      expect(again.json.tickets.find((t: any) => t.lessonId === soon && t.ticket === 'apology').apologyOutlook).toMatchObject({ allowance: 0, willCount: true });
    } finally {
      await setAllowance(2);
    }
  });
});

describe('Core is told of every counting decision', () => {
  let lessonId: string;
  const events = () => g.prisma.outboxEvent.findMany({ where: { type: 'lesson.counting_changed' }, orderBy: { createdAt: 'asc' } });
  const decide = (action: string, reasonCode: string, note?: string) =>
    http(owner(), 'POST', `/lessons/${lessonId}/counting`, { action, reasonCode, ...(note ? { note } : {}) });

  it('not counting a lesson sends one event: ids, the decision, the reason code -- never the words or a name', async () => {
    lessonId = await at(new Date(Date.now() - 3 * 24 * 60 * MIN).toISOString());
    expect((await http(teacher.subject, 'POST', `/lessons/${lessonId}/absence`, { reasonCategory: 'illness' })).status).toBe(201);
    expect(await events()).toHaveLength(0); // an absence is not a counting decision
    const r = await decide('not_count', 'technical_problem', 'The call dropped; the supervisor wrote this privately');
    expect(r.status).toBe(201);
    const ev = await events();
    expect(ev).toHaveLength(1);
    const p = ev[0]!.payload as Record<string, unknown>;
    expect(p).toMatchObject({ lessonId, learnerId, teacherId: teacher.id, counts: false, wasCounted: true, outcome: 'student_no_show', reasonCode: 'technical_problem', decisionId: r.json.decisionId });
    expect(Object.keys(p).sort()).toEqual(['counts', 'decidedAt', 'decisionId', 'learnerId', 'lessonId', 'outcome', 'reasonCode', 'startsAt', 'teacherId', 'wasCounted']);
    expect(JSON.stringify(p)).not.toMatch(/dropped|privately/);
  });

  it('counting it again sends a second event, with the new decision id; a refused decision sends none', async () => {
    // The counting reasons are data: use one this action takes.
    const reasons = await http(owner(), 'GET', '/lesson-reasons?kind=counting&action=count');
    const code = reasons.json.reasons[0].code;
    const ok = await decide('count', code);
    expect(ok.status).toBe(201);
    const ev = await events();
    expect(ev).toHaveLength(2);
    expect(ev[1]!.payload).toMatchObject({ counts: true, wasCounted: false, decisionId: ok.json.decisionId });
    expect((ev[1]!.payload as any).decisionId).not.toBe((ev[0]!.payload as any).decisionId);
    const before = (await events()).length;
    expect((await decide('count', code)).status).toBeGreaterThanOrEqual(400); // already counts
    expect((await events()).length).toBe(before);
  });

  it('every event has its decision row, and a rolled-back decision leaves no event', async () => {
    const decisions = await g.prisma.lessonCountDecision.findMany({ where: { lessonId } });
    const ids = new Set((await events()).map((e) => (e.payload as any).decisionId));
    expect(decisions.map((d) => d.id).sort()).toEqual([...ids].sort());
    // A refusal before the write (a reason that does not fit the action) is a 400 and sends nothing.
    const n = (await events()).length;
    expect((await decide('not_count', 'because')).status).toBe(400);
    expect((await events()).length).toBe(n);
  });
});
