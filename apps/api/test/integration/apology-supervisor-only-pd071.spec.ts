/**
 * Owner, 2026-12-12 -- the apology is raised by supervision ONLY. A parent and a teacher have no apology, no late apology and no
 * "change lesson time" (neither asking for new weekly times nor moving a lesson): the server refuses them and never offers them.
 * Supervision -- the principal and the substitute alike -- raises the apology, is warned before the apology that counts (the
 * third, with an allowance of 2), and still decides any request raised before this rule.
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
const PASSWORD = 'pd71-supervisor-only-password-1';
const DOMAIN = 'pd71sup.qa.jawwid.test';
const SLUG = 'pd71s-';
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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-71 supervisor-only apology QA academy')`,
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

const AUG = (day: number, hourUtc = 10) => `2027-08-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;
const SEP = (day: number, hourUtc = 10) => `2027-09-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;
const outlook = (id: string) => app.get(LessonService).apologyOutlook(id);
const FORBIDDEN_TICKETS = /apology|change_lesson_time|request_schedule_change|move/;
const kindsOf = async (id: string) => (await g.prisma.messageCard.findMany({ where: { lessonId: id } })).map((c) => c.kind).sort();
const requestRows = () => g.prisma.apologyRequest.count();
/** A request filed before the rule: the supervisor's decision on it still works. Inserted directly -- the API no longer files one. */
async function legacyRequest(lessonId: string, side: 'student' | 'teacher'): Promise<string> {
  const l = await g.prisma.lesson.findUniqueOrThrow({ where: { id: lessonId } });
  const o = await outlook(lessonId);
  const r = await g.prisma.apologyRequest.create({
    data: {
      organizationId: orgId, lessonId, side,
      requestedByKind: side === 'student' ? 'contact' : 'teacher',
      requestedBy: side === 'student' ? (await g.prisma.learner.findUniqueOrThrow({ where: { id: l.learnerId! } })).familyId ?? l.learnerId! : l.teacherId,
      reasonCode: side === 'student' ? 'travel' : 'illness', ...(side === 'teacher' ? { reasonNote: 'a hospital visit' } : {}),
      warnedUsed: side === 'student' ? o?.used : undefined, warnedAllowance: side === 'student' ? o?.allowance : undefined, warnedWillCount: side === 'student' ? o?.willCount : undefined,
    },
  });
  return r.id;
}
const decide = (requestId: string, decision: 'approved' | 'rejected', who = owner()) =>
  http(who, 'POST', `/apology-requests/${requestId}/decide`, { decision });

describe('a parent and a teacher have no apology and no change of lesson time', () => {
  let id: string;
  it('the parent and the teacher read no apology act on a lesson, and the same lesson offers supervision both', async () => {
    id = await at(AUG(2));
    const asParent = (await http(parentSubject, 'GET', `/lessons/${id}`)).json;
    const asTeacher = (await http(teacher.subject, 'GET', `/lessons/${id}`)).json;
    for (const dto of [asParent, asTeacher]) {
      for (const act of ['apology', 'teacher_apology', 'late_apology', 'request_schedule_change', 'move_lesson']) expect(dto.acts).not.toContain(act);
      expect(dto.apologyOutlook).toBeUndefined();
    }
    const asOwner = (await http(owner(), 'GET', `/lessons/${id}`)).json;
    expect(asOwner.acts).toEqual(expect.arrayContaining(['apology', 'teacher_apology']));
    const asDept = (await http(tsup().subject, 'GET', `/lessons/${id}`)).json;
    expect(asDept.acts).toEqual(expect.arrayContaining(['apology', 'teacher_apology']));
  });

  it('no ticket offered to a parent or a teacher is an apology or a change of time -- in the chat and in the lessons list', async () => {
    const familyGroup = m.families.find((f) => f.children.some((c) => c.id === learnerId))!.groups[0].conversationId;
    const tickets = (await http(parentSubject, 'GET', `/conversations/${familyGroup}/lesson-tickets`)).json.tickets as Array<{ ticket: string }>;
    expect(tickets.map((t) => t.ticket).filter((t) => FORBIDDEN_TICKETS.test(t))).toEqual([]);
    const teacherTickets = (await http(teacher.subject, 'GET', `/conversations/${familyGroup}/lesson-tickets`)).json;
    expect(((teacherTickets.tickets ?? []) as Array<{ ticket: string }>).map((t) => t.ticket).filter((t) => FORBIDDEN_TICKETS.test(t))).toEqual([]);
  });

  it('every route is refused (403), changes nothing, and files no request', async () => {
    const before = await requestRows();
    const started = await at(new Date(Date.now() - 40 * MIN).toISOString());
    const refused = [
      await http(parentSubject, 'POST', `/lessons/${id}/apology`, { reasonCategory: 'illness' }),
      await http(parentSubject, 'POST', `/lessons/${started}/late-apology`, { reasonCategory: 'illness' }),
      await http(teacher.subject, 'POST', `/lessons/${id}/teacher-apology`, { reason: 'x', reasonCategory: 'illness' }),
      await http(parentSubject, 'POST', `/learners/${learnerId}/schedule-change-requests`, { slots: [{ weekday: 1, start: '09:00' }] }),
      await http(teacher.subject, 'POST', `/learners/${learnerId}/schedule-change-requests`, { slots: [{ weekday: 1, start: '09:00' }] }),
      await http(parentSubject, 'POST', `/lessons/${id}/move`, { startsAt: AUG(20) }),
      await http(teacher.subject, 'POST', `/lessons/${id}/move`, { startsAt: AUG(20) }),
    ];
    expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403, 403]);
    expect(await row(id)).toMatchObject({ outcome: null, absenceBasis: null, startsAt: new Date(AUG(2)) });
    expect(await row(started)).toMatchObject({ outcome: null });
    expect(await requestRows()).toBe(before);
    expect(await kindsOf(id)).toEqual(['lesson_scheduled']);
  });
});

describe('supervision raises the apology, and is warned before the one that counts', () => {
  let a1: string, a2: string, a3: string;
  it('the first and the second are made up; the lesson offers no warning before them', async () => {
    a1 = await at(SEP(6)); a2 = await at(SEP(7)); a3 = await at(SEP(8));
    expect((await http(owner(), 'GET', `/lessons/${a1}`)).json.apologyOutlook).toMatchObject({ used: 0, allowance: 2, willCount: false });
    expect((await http(owner(), 'POST', `/lessons/${a1}/apology`, { reasonCategory: 'travel' })).status).toBe(201);
    expect((await http(owner(), 'GET', `/lessons/${a2}`)).json.apologyOutlook).toMatchObject({ used: 1, allowance: 2, willCount: false });
    expect((await http(owner(), 'POST', `/lessons/${a2}/apology`, { reasonCategory: 'travel' })).status).toBe(201);
    expect(await row(a1)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
    expect(await row(a2)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
  });

  it('the third: the supervisor reads the warning BEFORE recording it, the Teachers department reads the same, and the family never reads it', async () => {
    expect((await http(owner(), 'GET', `/lessons/${a3}`)).json.apologyOutlook).toEqual({ used: 2, allowance: 2, month: '2027-09', willCount: true });
    expect((await http(tsup().subject, 'GET', `/lessons/${a3}`)).json.apologyOutlook).toMatchObject({ willCount: true });
    expect((await http(parentSubject, 'GET', `/lessons/${a3}`)).json.apologyOutlook).toBeUndefined();
    const before = await balance();
    expect((await http(owner(), 'POST', `/lessons/${a3}/apology`, { reasonCategory: 'travel' })).status).toBe(201);
    expect(await row(a3)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_over_allowance' });
    expect(await counts(a3)).toBe(true);
    expect(await balance()).toBe(before - 1);
    expect(await owesMakeup(a3)).toBe(false);
  });

  it('a teacher\'s apology, raised by supervision, owes a make-up and never counts', async () => {
    const id = await at(AUG(10));
    const before = await balance();
    expect((await http(tsup().subject, 'POST', `/lessons/${id}/teacher-apology`, { reason: 'a hospital visit', reasonCategory: 'illness' })).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_apology', absenceBasis: 'teacher_apology' });
    expect(await counts(id)).toBe(false);
    expect(await balance()).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
    const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind: 'lesson_teacher_apology' }, include: { message: true } });
    expect(JSON.stringify(card.payload)).not.toMatch(/hospital|illness/);
  });
});

describe('a request raised before this rule can still be decided by supervision', () => {
  it('approved: recorded the supervisor\'s way; rejected: the lesson stays as it was', async () => {
    const ok = await at(AUG(12));
    const okId = await legacyRequest(ok, 'student');
    expect((await decide(okId, 'approved')).status).toBe(201);
    expect(await row(ok)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_within_allowance' });
    expect((await g.prisma.apologyRequest.findUniqueOrThrow({ where: { id: okId } })).status).toBe('approved');
    expect((await decide(okId, 'rejected')).status).toBe(409);

    const no = await at(AUG(13));
    const noId = await legacyRequest(no, 'student');
    expect((await decide(noId, 'rejected')).status).toBe(201);
    expect(await row(no)).toMatchObject({ outcome: null, absenceBasis: null });
    expect(await owesMakeup(no)).toBe(false);
    // Neither the parent nor the teacher may decide.
    const again = await at(AUG(14));
    const againId = await legacyRequest(again, 'teacher');
    expect((await decide(againId, 'approved', parentSubject)).status).toBe(403);
    expect((await decide(againId, 'approved', teacher.subject)).status).toBe(403);
    expect((await decide(againId, 'approved')).status).toBe(201);
    expect(await row(again)).toMatchObject({ outcome: 'teacher_apology' });
  });
});
