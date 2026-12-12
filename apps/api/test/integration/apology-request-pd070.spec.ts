/**
 * PD-70 -- a parent's or a teacher's apology is a REQUEST that supervision performs. Filed, a request changes nothing: no outcome,
 * no apology count, no make-up owed, no balance movement. Approved, it is recorded through the supervisor's own path (so the
 * count, the make-up and the cards are the existing ones); rejected, the lesson stays as it was. The requester reads where it
 * stands, and is warned when approving would make it the apology that counts (the third, with an allowance of 2).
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
const PASSWORD = 'pd70-request-spec-password-1';
const DOMAIN = 'pd70req.qa.jawwid.test';
const SLUG = 'pd70r-';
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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-70 request QA academy')`,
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
const row = (id: string) => g.prisma.lesson.findUniqueOrThrow({ where: { id } });
const balance = async () => (await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } })).balance ?? 0;
const counts = async (id: string) => (await g.prisma.$queryRaw<Array<{ c: boolean }>>`SELECT chat.lesson_counts(l) AS c FROM chat.lesson l WHERE l.id = ${id}::uuid`)[0].c;
const owesMakeup = async (id: string) =>
  (await g.prisma.$queryRaw<Array<{ o: boolean }>>`SELECT chat.lesson_owes_makeup(${id}::uuid, ARRAY['teacher_apology','teacher_no_show','teacher_cancelled','student_apology']) AS o`)[0].o;
const ask = (id: string, code = 'illness', extra: Record<string, unknown> = {}) =>
  http(parentSubject, 'POST', `/lessons/${id}/apology`, { reasonCategory: code, ...extra });
const decide = (requestId: string, decision: 'approved' | 'rejected', note?: string, who = owner()) =>
  http(who, 'POST', `/apology-requests/${requestId}/decide`, { decision, ...(note ? { note } : {}) });
const kindsOf = async (id: string) => (await g.prisma.messageCard.findMany({ where: { lessonId: id }, orderBy: { messageId: 'asc' } })).map((c) => c.kind);
const outlook = (id: string) => app.get(LessonService).apologyOutlook(id);
const AUG = (day: number, hourUtc = 10) => `2027-08-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;
const SEP = (day: number, hourUtc = 10) => `2027-09-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;

describe('a request on its own produces nothing', () => {
  let id: string;
  let requestId: string;
  it('is filed by the parent: the lesson is untouched -- no outcome, no basis, no count, no make-up, no balance movement', async () => {
    id = await at(AUG(2));
    const before = await balance();
    const r = await ask(id, 'travel');
    expect(r.status).toBe(201);
    expect(r.json.apologyRequest).toMatchObject({ side: 'student', status: 'pending', canDecide: false });
    requestId = r.json.apologyRequest.id;
    expect(await row(id)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await counts(id)).toBe(false);
    expect(await owesMakeup(id)).toBe(false);
    expect(await balance()).toBe(before);
    // The month's apology count is the lessons that carry an apology basis: none.
    const used = await g.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.lesson WHERE learner_id = ${learnerId}::uuid AND absence_basis IN ('apology_within_allowance','apology_over_allowance')`;
    expect(used[0].n).toBe(0);
    expect((await kindsOf(id)).sort()).toEqual(['lesson_apology_requested', 'lesson_scheduled']);
  });

  it('the request card names the family\'s category and carries no counting data', async () => {
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind: 'lesson_apology_requested' }, include: { message: true } });
    expect(card.payload).toMatchObject({ requestId, side: 'student', status: 'pending', reasonCategory: 'travel', reasonLabelAr: 'سفر' });
    expect(JSON.stringify(card.payload)).not.toMatch(/willCount|allowance|used/);
    expect(card.message.body).toContain('طلب اعتذار');
    expect(card.message.body).toContain('بانتظار موافقة الإدارة');
    expect((card.message.body ?? '').replace(/\S*[A-Za-z]\S*/g, '')).not.toMatch(/[A-Za-z]/); // only the child's name is Latin
  });

  it('the requester reads its status and may not file a second; a parent cannot decide, and nor can a teacher', async () => {
    const mine = await http(parentSubject, 'GET', `/lessons/${id}`);
    expect(mine.json.apologyRequest).toMatchObject({ id: requestId, status: 'pending' });
    expect(mine.json.acts).not.toContain('apology');
    expect((await ask(id)).status).toBe(409);
    expect((await decide(requestId, 'approved', undefined, parentSubject)).status).toBe(403);
    expect((await decide(requestId, 'approved', undefined, teacher.subject)).status).toBe(403);
    expect((await row(id)).outcome).toBeNull();
  });

  it('supervision sees it in the needs-action queue, and reads the request on the lesson with canDecide', async () => {
    const q = await http(owner(), 'GET', '/lessons/needs-action');
    expect(q.status).toBe(200);
    expect(q.json.apologyRequests.map((r: any) => r.id)).toContain(requestId);
    const staffView = await http(owner(), 'GET', `/lessons/${id}`);
    expect(staffView.json.apologyRequest).toMatchObject({ id: requestId, status: 'pending', canDecide: true, reasonCode: 'travel' });
  });

  it('approved: the apology is recorded the supervisor\'s way -- counted by the allowance, a make-up owed, the status approved', async () => {
    const before = await balance();
    const r = await decide(requestId, 'approved', 'seen');
    expect(r.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_within_allowance', apologyTiming: 'before_start' });
    expect(await counts(id)).toBe(false);
    expect(await balance()).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
    expect((await http(parentSubject, 'GET', `/lessons/${id}`)).json.apologyRequest).toMatchObject({ status: 'approved' });
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind: 'lesson_apology' }, include: { message: true } });
    expect(card.payload).toMatchObject({ requestId, madeUp: true, makeupOwed: true, reasonCategory: 'travel' });
    expect(card.message.body).toContain('حصة تعويضية');
    // Decided once.
    expect((await decide(requestId, 'rejected')).status).toBe(409);
    expect((await http(owner(), 'GET', '/lessons/needs-action')).json.apologyRequests.map((x: any) => x.id)).not.toContain(requestId);
  });
});

describe('rejected: the lesson stays as it was', () => {
  it('no outcome, no count, no make-up; a card says so; the requester reads "rejected" and may ask again', async () => {
    const id = await at(AUG(3));
    const before = await balance();
    const r = await ask(id);
    const requestId = r.json.apologyRequest.id;
    const d = await decide(requestId, 'rejected', 'the lesson stays');
    expect(d.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await counts(id)).toBe(false);
    expect(await owesMakeup(id)).toBe(false);
    expect(await balance()).toBe(before);
    expect((await kindsOf(id)).sort()).toEqual(['lesson_apology_rejected', 'lesson_apology_requested', 'lesson_scheduled']);
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind: 'lesson_apology_rejected' }, include: { message: true } });
    expect(card.payload).toMatchObject({ requestId, status: 'rejected', note: 'the lesson stays' });
    expect(card.message.body).toContain('لم يُقبل طلب الاعتذار');
    const mine = await http(parentSubject, 'GET', `/lessons/${id}`);
    expect(mine.json.apologyRequest).toMatchObject({ status: 'rejected', decisionNote: 'the lesson stays' });
    expect(mine.json.acts).toContain('apology');
    // The lesson is still open to a new request, and the old one is kept.
    const again = await ask(id);
    expect(again.status).toBe(201);
    expect(again.json.apologyRequest.id).not.toBe(requestId);
    expect(await g.prisma.apologyRequest.count({ where: { lessonId: id } })).toBe(2);
  });
});

describe('the third request: the warning is shown to the requester when the request is sent', () => {
  let a1: string, a2: string, a3: string, a4: string;
  it('the first and the second are not warned about, and approving each moves the month\'s count by one', async () => {
    a1 = await at(SEP(6)); a2 = await at(SEP(7)); a3 = await at(SEP(8)); a4 = await at(SEP(9));
    const r1 = await ask(a1);
    expect(r1.json.apologyRequest.warning).toEqual({ used: 0, allowance: 2, willCount: false });
    expect(await outlook(a1)).toMatchObject({ used: 0, willCount: false });
    expect((await decide(r1.json.apologyRequest.id, 'approved')).status).toBe(201);
    const r2 = await ask(a2);
    expect(r2.json.apologyRequest.warning).toEqual({ used: 1, allowance: 2, willCount: false });
    expect((await decide(r2.json.apologyRequest.id, 'approved')).status).toBe(201);
    expect(await row(a1)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
    expect(await row(a2)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
  });

  it('the third: the warning is on the sheet before it is sent, in the answer when it is sent, and on the request supervision reads', async () => {
    // Before sending: the lesson's outlook, which the sheet draws.
    const sheet = await http(parentSubject, 'GET', `/lessons/${a3}`);
    expect(sheet.json.apologyOutlook).toMatchObject({ used: 2, allowance: 2, willCount: true });
    const r3 = await ask(a3);
    expect(r3.status).toBe(201);
    expect(r3.json.apologyRequest.warning).toEqual({ used: 2, allowance: 2, willCount: true });
    // Sent, not approved: nothing counts yet.
    const before = await balance();
    expect(await row(a3)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await counts(a3)).toBe(false);
    expect(await balance()).toBe(before);
    // Supervision sees the same warning before it decides, in the queue and on the lesson.
    const queue = (await http(owner(), 'GET', '/lessons/needs-action')).json.apologyRequests.find((x: any) => x.id === r3.json.apologyRequest.id);
    expect(queue.warning).toEqual({ used: 2, allowance: 2, willCount: true });
    expect((await http(owner(), 'GET', `/lessons/${a3}`)).json.apologyRequest.warning.willCount).toBe(true);
    // The card in the group carries no count (the teacher reads it too).
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: a3, kind: 'lesson_apology_requested' } });
    expect(JSON.stringify(card.payload)).not.toMatch(/willCount|allowance/);
  });

  it('approving the third counts the lesson: the balance falls by one and no make-up is owed; the warning was true', async () => {
    const pending = (await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: a3, status: 'pending' } })).id;
    const before = await balance();
    expect((await decide(pending, 'approved')).status).toBe(201);
    expect(await row(a3)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_over_allowance' });
    expect(await counts(a3)).toBe(true);
    expect(await balance()).toBe(before - 1);
    expect(await owesMakeup(a3)).toBe(false);
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: a3, kind: 'lesson_apology' }, include: { message: true } });
    expect(card.payload).toMatchObject({ madeUp: false, makeupOwed: false });
    expect(card.message.body).toContain('احتُسبت هذه الحصة من الباقة ولن تُعوَّض');
  });

  it('requests waiting for other lessons count toward the warning: two waiting, so the next is warned', async () => {
    // a4 is August's 4th... use a fresh month: three lessons in October, requested before any is approved.
    const [o1, o2, o3] = [await at('2027-10-04T10:00:00Z'), await at('2027-10-05T10:00:00Z'), await at('2027-10-06T10:00:00Z')];
    const w1 = (await ask(o1)).json.apologyRequest.warning;
    const w2 = (await ask(o2)).json.apologyRequest.warning;
    const w3 = (await ask(o3)).json.apologyRequest.warning;
    expect([w1.willCount, w2.willCount, w3.willCount]).toEqual([false, false, true]);
    expect(w3).toMatchObject({ used: 2, allowance: 2 });
    // None of them has counted: three requests are no apologies.
    const n = await g.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.lesson WHERE id IN (${o1}::uuid, ${o2}::uuid, ${o3}::uuid) AND absence_basis IS NOT NULL`;
    expect(n[0].n).toBe(0);
    // A rejected one frees its place: reject the first, and the third's true position is the second.
    const first = await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: o1, status: 'pending' } });
    await decide(first.id, 'rejected');
    expect(await outlook(o3)).toMatchObject({ used: 1, willCount: false });
  });
});

describe('a teacher\'s request', () => {
  it('is filed by the teacher, carries no counting warning, shows no reason on the family\'s card, and approval owes a make-up that never counts', async () => {
    const id = await at(AUG(10));
    const r = await http(teacher.subject, 'POST', `/lessons/${id}/teacher-apology`, { reason: 'a hospital visit', reasonCategory: 'illness' });
    expect(r.status).toBe(201);
    expect(r.json.apologyRequest).toMatchObject({ side: 'teacher', status: 'pending' });
    expect(r.json.apologyRequest.warning).toBeUndefined();
    expect(await row(id)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await owesMakeup(id)).toBe(false);
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind: 'lesson_apology_requested' }, include: { message: true } });
    expect(JSON.stringify(card.payload)).not.toMatch(/hospital|illness/);
    expect(card.message.body).not.toContain('hospital');
    // The family does not read a teacher's request on the lesson.
    expect((await http(parentSubject, 'GET', `/lessons/${id}`)).json.apologyRequest).toBeNull();
    const staffRead = await http(owner(), 'GET', `/lessons/${id}`);
    expect(staffRead.json.apologyRequest).toMatchObject({ side: 'teacher', reason: 'a hospital visit', reasonCode: 'illness' });
    expect((await decide(r.json.apologyRequest.id, 'approved')).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_apology', absenceBasis: 'teacher_apology' });
    expect(await counts(id)).toBe(false);
    expect(await owesMakeup(id)).toBe(true);
    expect((await http(teacher.subject, 'GET', `/lessons/${id}`)).json.apologyRequest).toMatchObject({ status: 'approved' });
  });

  it('a teacher\'s request needs words; it cannot be filed once the lesson has started', async () => {
    const id = await at(AUG(11));
    expect((await http(teacher.subject, 'POST', `/lessons/${id}/teacher-apology`, { reasonCategory: 'illness' })).status).toBe(400);
    const started = await at(new Date(Date.now() - 40 * MIN).toISOString());
    expect((await http(teacher.subject, 'POST', `/lessons/${started}/teacher-apology`, { reason: 'x' })).status).toBe(409);
    expect((await http(parentSubject, 'POST', `/lessons/${started}/apology`, { reasonCategory: 'illness' })).status).toBe(409);
  });
});

describe('the other ways a lesson ends settle a waiting request', () => {
  it('supervision recording the apology herself approves the waiting request', async () => {
    const id = await at(AUG(12));
    const r = await ask(id);
    const direct = await http(owner(), 'POST', `/lessons/${id}/apology`, { reasonCategory: 'travel' });
    expect(direct.status).toBe(201);
    expect(direct.json.outcome).toBe('student_apology');
    expect((await g.prisma.apologyRequest.findUniqueOrThrow({ where: { id: r.json.apologyRequest.id } })).status).toBe('approved');
  });

  it('a lesson cancelled meanwhile: the request is rejected, with the reason it was recorded another way', async () => {
    const id = await at(AUG(13));
    const r = await ask(id);
    expect((await http(owner(), 'POST', `/lessons/${id}/cancel`, { reason: 'holiday' })).status).toBe(201);
    const stored = await g.prisma.apologyRequest.findUniqueOrThrow({ where: { id: r.json.apologyRequest.id } });
    expect(stored).toMatchObject({ status: 'rejected', decidedBy: null, decisionNote: 'the lesson was recorded another way' });
    expect((await decide(stored.id, 'approved')).status).toBe(409);
  });
});

describe('approved after the start', () => {
  it('a student\'s request still waiting when the lesson starts is approved as an excuse after the start', async () => {
    const start = new Date(Date.now() + 6_000);
    const id = (await addLesson(g, app.get(LessonService), tsup().id, { learnerId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 30 * MIN).toISOString() })).id;
    const r = await ask(id);
    expect(r.status).toBe(201);
    await new Promise((res) => setTimeout(res, Math.max(0, start.getTime() - Date.now()) + 800));
    expect((await ask(id)).status).toBe(409); // too late for a new request: a late apology instead
    const d = await decide(r.json.apologyRequest.id, 'approved');
    expect(d.status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'student_apology', apologyTiming: 'after_start' });
    expect((await g.prisma.apologyRequest.findUniqueOrThrow({ where: { id: r.json.apologyRequest.id } })).status).toBe('approved');
  });
});
