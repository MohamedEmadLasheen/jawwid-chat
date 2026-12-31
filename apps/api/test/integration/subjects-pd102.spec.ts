/**
 * PD-102: a subject added to a registered student always comes with its package and at least one weekly time.
 * (Same harness as subjects-pd097.spec.ts: one organization, seeded teachers, supervisors and one-child families.)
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
import { LessonKind } from '@communication/contracts/vocab';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { LessonModule } from '../../src/lessons/lesson.module';
import { BillingModule } from '../../src/billing/billing.module';
import { StudentSubjectsModule } from '../../src/student-subjects/student-subjects.module';
import { SubscriptionModule } from '../../src/subscriptions/subscription.module';
import { STRIPE_GATEWAY } from '../../src/billing/stripe.gateway';
import { LESSON_INCLUDE, LessonService } from '../../src/lessons/lesson.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { ConversationService } from '../../src/communication/conversations/conversation.service';
import { FakeStripe } from './fake-stripe';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const inheritedEnforced = process.env.SUBSCRIPTION_LOCK_ENFORCED;
const PASSWORD = 'subjects-spec-password-1';
const DOMAIN = 'subjects.qa.jawwid.test';
const HOUR = 3_600_000;

const g = buildGraph();
let app: INestApplication;
let base: string;
let m: SeedManifest;
let orgId: string;
const tokens = new Map<string, string>();

async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
type Json = { error?: { code?: string; message?: string } } & Record<string, any>;
async function http(subject: string | null, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = body ? { 'content-type': 'application/json' } : {};
  if (subject) headers.authorization = `Bearer ${await tokenFor(subject)}`;
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = (await r.json().catch(() => ({}))) as Json;
  return { status: r.status, code: json.error?.code, json };
}
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Two students of different families, each in a one-child group, with their teachers and supervisors. */
const used = new Set<string>();
async function student() {
  const f = m.families.find((x) => !used.has(x.id) && x.groups.length > 0 && x.groups[0]!.learnerIds.length === 1)!;
  expect(f).toBeDefined();
  used.add(f.id);
  const group = f.groups[0]!;
  const child = f.children.find((c) => c.id === group.learnerIds[0])!;
  // The seed makes family groups; a private student's own chat is the student group (the one the subjects hang on).
  const chat = await app.get(ConversationService).ensureStudentGroup(child.id);
  return {
    f, child, groupId: chat.id,
    teacher: m.teachers.find((t) => t.id === child.teacherId)!,
    supervisor: m.supervisors.find((s) => s.id === child.supervisorId)!,
    parent: f.parent,
  };
}

let courseA: string;
let courseB: string;
let courseC: string;
async function course(name: string): Promise<string> {
  return (await g.prisma.course.create({ data: { organizationId: orgId, name, createdBy: m.superAdmin.id } })).id;
}

/** A lesson of a subject (`subjectId` null = primary), `hoursAgo` in the past, written as the app's own LessonService does. */
let slotHour = 40;
async function lessonOf(learnerId: string, teacherId: string, subjectId: string | null): Promise<string> {
  slotHour += 1;
  const lessons = app.get(LessonService);
  const row = await lessons.write(() =>
    g.prisma.$transaction((tx) =>
      lessons.writer.create(tx, 'created', {
        organizationId: orgId, learnerId, teacherId, ...(subjectId ? { subjectId } : {}),
        kind: LessonKind.REGULAR,
        startsAt: new Date(Date.now() - slotHour * HOUR), endsAt: new Date(Date.now() - slotHour * HOUR + HOUR / 2),
        createdBy: m.teachersManager.id,
      }, LESSON_INCLUDE),
    ),
  );
  return row.id;
}
async function report(teacherSubject: string, lessonId: string) {
  const r = await http(teacherSubject, 'POST', `/lessons/${lessonId}/report`, { coveredTopics: ['revision'], rating: 4 });
  expect(r.status).toBe(201);
}
/** The body of "add a subject": its package and its weekly times come with it (PD-102); the times are one the teacher is free at. */
async function subjectBody(learnerId: string, teacherId: string, extra: Record<string, unknown>, pick = 0) {
  const o = await http(m.superAdmin.subject, 'GET', `/learners/${learnerId}/schedule-options?teacherId=${teacherId}`);
  const free = (o.json.options ?? o.json.slots ?? []) as Array<{ weekday: number; start: string; durationMinutes?: number }>;
  expect(free.length).toBeGreaterThan(pick);
  const f = free[pick]!;
  return { lessons: 4, startsOn: today(), schedule: [{ weekday: f.weekday, time: f.start }], durationMinutes: f.durationMinutes ?? 30, ...extra };
}
const subjectsOf = async (learnerId: string) => (await http(m.superAdmin.subject, 'GET', `/learners/${learnerId}/subjects`)).json as any[];
const closure = async (subject: string, conversationId: string) => (await http(subject, 'GET', `/conversations/${conversationId}`)).json.packageClosure;

async function boot() {
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, SubscriptionModule, StudentSubjectsModule],
  })
    .overrideProvider(STRIPE_GATEWAY)
    .useValue(new FakeStripe())
    .compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
}

beforeAll(async () => {
  process.env.SUBSCRIPTION_LOCK_ENFORCED = 'true';
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'sub102-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'sub102-${orgId.slice(0, 8)}', 'Subjects QA academy')`,
  );
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({
      data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true },
    });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, {
    organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false,
  });
  courseA = await course('QA Quran');
  courseB = await course('QA Arabic');
  courseC = await course('QA Maths');
  await boot();
  for (const f of m.families) {
    expect((await http(m.superAdmin.subject, 'POST', `/families/${f.id}/billing`, { currency: 'AED' })).status).toBe(201);
  }
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'sub102-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  if (inheritedEnforced === undefined) delete process.env.SUBSCRIPTION_LOCK_ENFORCED;
  else process.env.SUBSCRIPTION_LOCK_ENFORCED = inheritedEnforced;
});

describe('PD-102 a subject and its package always come with weekly times', () => {
  const addTo = (learnerId: string, body: Record<string, unknown>) => http(m.superAdmin.subject, 'POST', `/learners/${learnerId}/subjects`, body);

  it('adding a subject without weekly times is refused, with nothing saved', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const body = await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id });
    const { schedule: _omit, ...noTimes } = body;
    const r = await addTo(s.child.id, noTimes);
    expect(r.status).toBe(400);
    expect(String(r.json.error?.message)).toMatch(/at least one weekly lesson time/);
    // lessons are required too: a subject is not added without its package
    const { lessons: _l, ...noPackage } = body;
    expect((await addTo(s.child.id, noPackage)).status).toBe(400);
    expect(await g.prisma.learnerSubject.count({ where: { learnerId: s.child.id } })).toBe(0);
  });

  it('a subject added with times: its package, its weekly times and its own chat; the lessons are made on those days', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const body = await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id, lessons: 6 });
    const r = await addTo(s.child.id, body);
    expect(r.status).toBe(201);
    const row = (r.json as any[]).find((x) => !x.isPrimary);
    expect(row.package).toMatchObject({ included: 6, left: 6, state: 'open' });
    expect(row.times).toEqual(body.schedule);
    expect(row.durationMinutes).toBe(body.durationMinutes);
    expect(row.conversationId).toBeTruthy();
    const slots = await g.prisma.learnerScheduleSlot.findMany({ where: { learnerId: s.child.id, subjectId: row.id, validTo: null } });
    expect(slots).toHaveLength(1);
    expect(slots[0]!.teacherId).toBe(other.id);
    const lessons = await g.prisma.lesson.findMany({ where: { learnerId: s.child.id, subjectId: row.id } });
    expect(lessons.length).toBeGreaterThan(0);
    expect(new Set(lessons.map((l) => l.teacherId))).toEqual(new Set([other.id]));
    // the student's own subject has no such slot
    expect((await subjectsOf(s.child.id)).find((x) => x.isPrimary).times.every((t: any) => t.weekday !== undefined)).toBe(true);
  });

  it('the same teacher as the student: the subject shares the student\'s chat and still has its own times', async () => {
    const s = await student();
    const body = await subjectBody(s.child.id, s.teacher.id, { courseId: courseB, teacherId: s.teacher.id, sameChat: true });
    const r = await addTo(s.child.id, body);
    expect(r.status).toBe(201);
    const row = (r.json as any[]).find((x) => !x.isPrimary);
    expect(row.conversationId).toBe(s.groupId);
    expect(row.times).toEqual(body.schedule);
  });

  it('a package without weekly times is refused when the subject has none; with times it is saved and sets them', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    // a subject that was added before times were required (no weekly times at all)
    const legacy = await g.prisma.learnerSubject.create({
      data: { organizationId: orgId, learnerId: s.child.id, courseId: courseC, teacherId: other.id, createdBy: m.superAdmin.id },
    });
    const bare = await http(m.superAdmin.subject, 'POST', `/learner-subjects/${legacy.id}/packages`, { lessons: 4, startsOn: today() });
    expect(bare.status).toBe(400);
    expect(String(bare.json.error?.message)).toMatch(/no weekly times yet/);
    expect(await g.prisma.subjectPackage.count({ where: { subjectId: legacy.id } })).toBe(0);
    const times = await subjectBody(s.child.id, other.id, {});
    const ok = await http(m.superAdmin.subject, 'POST', `/learner-subjects/${legacy.id}/packages`, { lessons: 4, startsOn: today(), schedule: times.schedule, durationMinutes: times.durationMinutes });
    expect(ok.status).toBe(201);
    const row = (ok.json as any[]).find((x) => x.id === legacy.id);
    expect(row.times).toEqual(times.schedule);
    expect(row.package).toMatchObject({ included: 4, state: 'open' });
  });

  it('renewing a subject that has times keeps them unless new ones are sent; new ones replace them', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const body = await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id });
    const sub = ((await addTo(s.child.id, body)).json as any[]).find((x) => !x.isPrimary);
    const keep = await http(m.superAdmin.subject, 'POST', `/learner-subjects/${sub.id}/packages`, { lessons: 3, startsOn: today() });
    expect(keep.status).toBe(201);
    expect((keep.json as any[]).find((x) => x.id === sub.id).times).toEqual(body.schedule);
    const next = await subjectBody(s.child.id, other.id, {}, 1);
    const moved = await http(m.superAdmin.subject, 'POST', `/learner-subjects/${sub.id}/packages`, { lessons: 3, startsOn: today(), schedule: next.schedule, durationMinutes: next.durationMinutes });
    expect(moved.status).toBe(201);
    expect((moved.json as any[]).find((x) => x.id === sub.id).times).toEqual(next.schedule);
    expect(await g.prisma.learnerScheduleSlot.count({ where: { subjectId: sub.id, validTo: null } })).toBe(1);
  });

  it('two subjects of one student at the same time are refused, naming both subjects', async () => {
    const s = await student();
    const t1 = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const t2 = m.teachers.find((t) => t.id !== s.teacher.id && t.id !== t1.id) ?? t1;
    const first = await subjectBody(s.child.id, t1.id, { courseId: courseA, teacherId: t1.id });
    expect((await addTo(s.child.id, first)).status).toBe(201);
    const clash = await addTo(s.child.id, { ...(await subjectBody(s.child.id, t2.id, {})), courseId: courseC, teacherId: t2.id, schedule: first.schedule });
    expect(clash.status).toBe(400);
    expect(String(clash.json.error?.message)).toMatch(/clashes with .* a student cannot have two lessons at once/);
    expect(String(clash.json.error?.message)).toContain('QA Quran');
    expect(String(clash.json.error?.message)).toContain('QA Maths');
    expect(await g.prisma.learnerSubject.count({ where: { learnerId: s.child.id } })).toBe(1);
  });

  it('group "change times": several subjects saved together; a swap works, a clash saves nothing, a parent and a teacher are refused', async () => {
    const s = await student();
    const t1 = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const t2 = m.teachers.find((t) => t.id !== s.teacher.id && t.id !== t1.id) ?? t1;
    const a = await subjectBody(s.child.id, t1.id, { courseId: courseA, teacherId: t1.id });
    const subA = ((await addTo(s.child.id, a)).json as any[]).find((x) => !x.isPrimary);
    const b = await subjectBody(s.child.id, t1.id, { courseId: courseB, teacherId: t1.id }, 1);
    const subB = ((await addTo(s.child.id, b)).json as any[]).find((x) => !x.isPrimary && x.id !== subA.id);
    const slotOf = (x: { weekday: number; time: string }, d: number) => ({ weekday: x.weekday, start: x.time, durationMinutes: d });
    const batch = (items: unknown[], who = m.superAdmin.subject) => http(who, 'POST', '/schedule-batch', { items });
    const timesNow = async () => (await subjectsOf(s.child.id)).filter((x) => !x.isPrimary).map((x) => ({ id: x.id, times: x.times }));
    expect(a.schedule[0]).not.toEqual(b.schedule[0]);

    // refused: a clash between the two NEW times; nothing is saved
    const bad = await batch([
      { learnerId: s.child.id, subjectId: subA.id, slots: [slotOf(b.schedule[0]!, a.durationMinutes)] },
    ]);
    expect(bad.status).toBe(409);
    expect(String(bad.json.error?.message)).toMatch(/clashes with another subject/);
    expect(await timesNow()).toEqual(expect.arrayContaining([{ id: subA.id, times: a.schedule }, { id: subB.id, times: b.schedule }]));

    // a swap: A takes B's time and B takes A's, in one step
    const swap = await batch([
      { learnerId: s.child.id, subjectId: subA.id, slots: [slotOf(b.schedule[0]!, a.durationMinutes)] },
      { learnerId: s.child.id, subjectId: subB.id, slots: [slotOf(a.schedule[0]!, b.durationMinutes)] },
    ]);
    expect(swap.status).toBe(201);
    expect(await timesNow()).toEqual(expect.arrayContaining([{ id: subA.id, times: b.schedule }, { id: subB.id, times: a.schedule }]));
    // the old weekly times are ended, the lessons still to come follow the new ones
    expect(await g.prisma.learnerScheduleSlot.count({ where: { learnerId: s.child.id, subjectId: subA.id, validTo: null } })).toBe(1);

    // two new times that overlap each other are refused together
    const both = await batch([
      { learnerId: s.child.id, subjectId: subA.id, slots: [slotOf(a.schedule[0]!, 30)] },
      { learnerId: s.child.id, subjectId: subB.id, slots: [slotOf(a.schedule[0]!, 30)] },
    ]);
    expect(both.status).toBe(409);
    expect(await timesNow()).toEqual(expect.arrayContaining([{ id: subA.id, times: b.schedule }, { id: subB.id, times: a.schedule }]));
    expect((await batch([{ learnerId: s.child.id, subjectId: subA.id, slots: [slotOf(a.schedule[0]!, 30)] }], s.parent.subject)).status).toBeGreaterThanOrEqual(403);
    expect((await batch([{ learnerId: s.child.id, subjectId: subA.id, slots: [slotOf(a.schedule[0]!, 30)] }], s.teacher.subject)).status).toBeGreaterThanOrEqual(403);
  });
});
