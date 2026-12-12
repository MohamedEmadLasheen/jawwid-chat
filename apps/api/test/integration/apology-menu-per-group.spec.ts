/**
 * The "+" menu's lesson section in a family's group chats: one apology entry per chat -- the next upcoming lesson of THAT chat
 * -- in every group the parent or the teacher belongs to; no "Change lesson time" there; and nothing apology-shaped behind
 * "Other lessons". The server answers per conversation (GET /conversations/:id/lesson-tickets); the phone narrows it
 * (lessonMenu), so both halves are proved: this file the server's answer, test/features/lessons/lesson_menu_test.dart the narrowing.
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
const PASSWORD = 'apmenu-spec-password-1';
const DOMAIN = 'apmenu.qa.jawwid.test';
const SLUG = 'apmenu-';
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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'apology menu QA academy')`,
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


/** The family with the most lesson groups (children under different supervisors are in different groups). */
const richest = () => [...m.families].sort((a, b) => b.groups.length - a.groups.length)[0];

/** Lessons for every child of `fam`, each child in its own hour of the day (one teacher never has two at once). */
async function lessonsFor(fam: SeedManifest['families'][number], days: number[]): Promise<Map<string, Array<{ id: string; at: Date }>>> {
  const lessons = app.get(LessonService);
  const t0 = Date.now();
  const made = new Map<string, Array<{ id: string; at: Date }>>();
  for (const [idx, c] of fam.children.entries()) {
    for (const d of days.map((x) => x + idx)) {
      const start = new Date(t0 + d * 86_400_000);
      start.setUTCHours(6 + idx, 0, 0, 0);
      const l = await addLesson(g, lessons, tsup().id, { learnerId: c.id, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 30 * MIN).toISOString() });
      (made.get(c.id) ?? made.set(c.id, []).get(c.id)!).push({ id: l.id, at: start });
    }
  }
  return made;
}
const tickets = async (subject: string, conversationId: string) =>
  ((await http(subject, 'GET', `/conversations/${conversationId}/lesson-tickets`)).json.tickets ?? []) as Array<{ ticket: string; lessonId: string | null; learner: { id: string }; startsAt: string | null }>;

describe('the "+" menu\'s lesson tickets, group chat by group chat', () => {
  let fam: SeedManifest['families'][number];
  let made: Map<string, Array<{ id: string; at: Date }>>;

  beforeAll(async () => {
    fam = richest();
    made = await lessonsFor(fam, [2, 8, 9]);
  });

  it('the parent belongs to several lesson groups', () => {
    expect(fam.groups.length).toBeGreaterThanOrEqual(3);
  });

  it('EVERY group of the parent offers an apology for the next lesson of its own children, and for no other group\'s child', async () => {
    for (const group of fam.groups) {
      const offered = (await tickets(fam.parent.subject, group.conversationId)).filter((t) => t.ticket === 'apology');
      const own = new Set(group.learnerIds);
      expect(offered.length).toBeGreaterThan(0);
      expect(offered.every((t) => own.has(t.learner.id))).toBe(true);
      // The chat's next upcoming lesson is the earliest of its children's offered lessons.
      const earliest = group.learnerIds.flatMap((id) => made.get(id) ?? []).sort((a, b) => a.at.getTime() - b.at.getTime())[0];
      expect([...offered].sort((a, b) => (a.startsAt ?? '').localeCompare(b.startsAt ?? ''))[0].lessonId).toBe(earliest.id);
      // The server offers each of the children's three lessons inside the 14-day window, as before.
      expect(offered.length).toBe(group.learnerIds.length * 3);
    }
  });

  it('a request waiting on one lesson takes only that lesson out of its own group; the other groups keep theirs', async () => {
    const [first, ...others] = fam.groups;
    const lessonId = [...first.learnerIds.flatMap((id) => made.get(id) ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime())[0].id;
    const before = await Promise.all(others.map(async (gr) => (await tickets(fam.parent.subject, gr.conversationId)).filter((t) => t.ticket === 'apology').length));
    const asked = await http(fam.parent.subject, 'POST', `/lessons/${lessonId}/apology`, { reasonCategory: 'travel' });
    expect(asked.status).toBe(201);
    expect((await tickets(fam.parent.subject, first.conversationId)).some((t) => t.ticket === 'apology' && t.lessonId === lessonId)).toBe(false);
    const after = await Promise.all(others.map(async (gr) => (await tickets(fam.parent.subject, gr.conversationId)).filter((t) => t.ticket === 'apology').length));
    expect(after).toEqual(before);
  });

  it('a teacher\'s group offers "I can\'t teach" per lesson of her own children (the phone shows the next one only)', async () => {
    const group = fam.groups[1];
    const lessonTeacher = m.teachers.find((t) => group.teacherIds.includes(t.id))!;
    const offered = (await tickets(lessonTeacher.subject, group.conversationId)).filter((t) => t.ticket === 'teacher_apology');
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((t) => group.learnerIds.includes(t.learner.id))).toBe(true);
  });
});
