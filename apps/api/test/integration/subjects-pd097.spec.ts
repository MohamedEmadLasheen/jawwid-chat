/**
 * PD-97: several subjects per private student -- the API layer.
 * Real HTTP, real logins, the database's own guards. SUBSCRIPTION_LOCK_ENFORCED / PACKAGE_LOCK_ENFORCED on. Synthetic people only.
 *
 * The owner's scenarios:
 *   0  a student with ONE subject: payloads and behaviour as before (no `subject`, no `packages`, one row in GET /subjects)
 *   1  case A: a second subject with ANOTHER teacher gets its own chat (conversation.subject_id), members = that teacher,
 *      the family's contacts and the supervisor
 *   2  case B: sameChat with the student's own teacher links the student's existing chat; sameChat with another teacher is refused
 *   3  a lesson / weekly time of the subject is taught by the subject's teacher; the student's own teacher cannot take it
 *   4  schedule: replacing one subject's times leaves the other's alone; no subjectId = the primary subject's only
 *   5  closing: one subject's package used up closes ONLY that subject (its chat, its lessons); the primary one stays open;
 *      the chat that holds two subjects (case B) closes only when both are closed
 *   6  extra lessons reopen that subject only; a renewal (package) reopens it
 *   7  numbering is per subject; permissions as for adding a package
 *   8  teacher pay: a student whose added subject is taught by another teacher counts once for that teacher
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'sub97-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'sub97-${orgId.slice(0, 8)}', 'Subjects QA academy')`,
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'sub97-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  if (inheritedEnforced === undefined) delete process.env.SUBSCRIPTION_LOCK_ENFORCED;
  else process.env.SUBSCRIPTION_LOCK_ENFORCED = inheritedEnforced;
});

describe('PD-97 a student with one subject is unchanged', () => {
  it('GET /subjects lists the primary subject only; lessons, /me/billing and the schedule carry no subject', async () => {
    const s = await student();
    const rows = await subjectsOf(s.child.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: null, isPrimary: true, teacher: { id: s.teacher.id } });
    const id = await lessonOf(s.child.id, s.teacher.id, null);
    const lesson = await http(m.teachersManager.subject, 'GET', `/lessons/${id}`);
    expect(lesson.json).not.toHaveProperty('subject');
    const billing = await http(s.parent.subject, 'GET', '/me/billing');
    for (const sub of billing.json.subscriptions) expect(sub).not.toHaveProperty('packages');
    const schedule = await http(m.superAdmin.subject, 'GET', `/learners/${s.child.id}/schedule`);
    for (const slot of schedule.json.slots) expect(slot).not.toHaveProperty('subject');
  });
});

describe('PD-97 adding a subject', () => {
  it('case A: another teacher -> its own chat with that teacher, the family and the supervisor', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    await g.prisma.learnerEnrollment.upsert({
      where: { learnerId: s.child.id }, update: { courseId: courseA },
      create: { learnerId: s.child.id, organizationId: orgId, courseId: courseA, updatedBy: m.superAdmin.id },
    });
    const listed = async (who: string) =>
      ((await http(who, 'GET', '/conversations')).json.conversations as any[]).filter((c) => c.learnerId === s.child.id && c.type === 'student_group');
    // One subject: the chat carries no subject (as today).
    expect((await listed(s.parent.subject)).map((c) => c.subject)).toEqual([undefined]);
    const r = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseB, teacherId: other.id }));
    expect(r.status).toBe(201);
    const row = (r.json as any[]).find((x) => !x.isPrimary);
    // The chat list names the subject of EVERY chat of a student with added subjects, the primary subject's too.
    for (const who of [s.parent.subject, s.supervisor.subject]) {
      const byId = new Map((await listed(who)).map((c) => [c.id, c.subject]));
      expect(byId.get(s.groupId)).toEqual({ id: null, name: 'QA Quran' });
      expect(byId.get(row.conversationId)).toEqual({ id: row.id, name: 'QA Arabic' });
    }
    expect(new Map((await listed(s.teacher.subject)).map((c) => [c.id, c.subject])).get(s.groupId)).toEqual({ id: null, name: 'QA Quran' });
    expect(new Map((await listed(other.subject)).map((c) => [c.id, c.subject])).get(row.conversationId)).toEqual({ id: row.id, name: 'QA Arabic' });
    expect((await http(s.parent.subject, 'GET', `/conversations/${s.groupId}`)).json.subject).toEqual({ id: null, name: 'QA Quran' });
    expect(row).toMatchObject({ isPrimary: false, teacher: { id: other.id }, course: { id: courseB } });
    expect(row.conversationId).toBeTruthy();
    expect(row.conversationId).not.toBe(s.groupId);
    const conv = await g.prisma.conversation.findUniqueOrThrow({ where: { id: row.conversationId }, include: { members: true } });
    expect(conv.subjectId).toBe(row.id);
    expect(conv.type).toBe('student_group');
    const ids = conv.members.filter((x) => x.leftAt === null).map((x) => x.actorId);
    expect(ids).toEqual(expect.arrayContaining([other.id, s.supervisor.id, s.parent.id]));
    expect(ids).not.toContain(s.teacher.id);
    // The student's own chat is still the student's group (the subject chat is not "the group").
    const primary = (await subjectsOf(s.child.id)).find((x) => x.isPrimary);
    expect(primary.conversationId).toBe(s.groupId);
  });

  it('case B: sameChat with the student\'s own teacher links the existing chat; with another teacher it is refused', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const refused = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseB, teacherId: other.id, sameChat: true }));
    expect(refused.status).toBe(400);
    const r = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, s.teacher.id, { courseId: courseB, teacherId: s.teacher.id, sameChat: true }));
    expect(r.status).toBe(201);
    const row = (r.json as any[]).find((x) => !x.isPrimary);
    expect(row.conversationId).toBe(s.groupId);
    expect(await g.prisma.conversation.count({ where: { learnerId: s.child.id, type: 'student_group', archivedAt: null } })).toBe(1);
    // The same subject twice is refused.
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, s.teacher.id, { courseId: courseB, teacherId: s.teacher.id }))).status).toBe(409);
  });

  it('permissions are those of adding a package: a teacher and a parent are refused', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    expect((await http(s.teacher.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseC, teacherId: other.id }))).status).toBeGreaterThanOrEqual(403);
    expect((await http(s.parent.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseC, teacherId: other.id }))).status).toBeGreaterThanOrEqual(403);
    expect(await subjectsOf(s.child.id)).toHaveLength(1);
  });
});

describe('PD-97 lessons, times and closing are per subject', () => {
  it('a subject is taught by its teacher; closing one subject leaves the other open', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseC, teacherId: other.id, lessons: 2, planMonths: 1, startsOn: addDays(today(), -6) }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    // The student's own teacher cannot take a lesson of the added subject (the database refuses).
    await expect(lessonOf(s.child.id, s.teacher.id, sub.id)).rejects.toThrow();
    expect(added.status).toBe(201);
    expect((added.json as any[]).find((x) => x.id === sub.id).package).toMatchObject({ included: 2, left: 2, state: 'open' });
    // The primary subject has its own package, untouched by the subject's.
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subscriptions`, {
      lessonsIncluded: 8, planMonths: 1, startsOn: addDays(today(), -6), reason: 'QA',
    })).status).toBe(201);

    const first = await lessonOf(s.child.id, other.id, sub.id);
    const second = await lessonOf(s.child.id, other.id, sub.id);
    const shown = await http(m.teachersManager.subject, 'GET', `/lessons/${first}`);
    expect(shown.json.subject).toMatchObject({ id: sub.id });
    // Numbering is per subject: the first report of the subject is lesson 1 of 2, whatever the primary subject has taught.
    await report(other.subject, first);
    const next = await http(other.subject, 'GET', `/lessons/${second}`);
    expect(next.json.suggestedLessonNumber ?? next.json.numbering?.suggestedLessonNumber).toBe(2);
    await report(other.subject, second);

    const after = await subjectsOf(s.child.id);
    expect(after.find((x) => x.id === sub.id).package).toMatchObject({ used: 2, left: 0, state: 'closed' });
    expect(after.find((x) => x.isPrimary).package.state).toBe('open');
    // Its own chat is closed; the student's own chat is not.
    expect(await closure(s.parent.subject, sub.conversationId)).toMatchObject({ closed: true });
    expect(await closure(s.parent.subject, s.groupId)).toBeNull();
    // The parent's push names the subject; the group did lock for it, so the teacher's push is the plain one with the subject in the name.
    const parentPush = await g.prisma.notification.findMany({ where: { recipientId: s.parent.id, eventType: 'package_closed' } });
    expect(parentPush.map((n) => [n.templateKey, n.variables])).toEqual([['package_closed_parent_subject', { subject: 'QA Maths' }]]);
    const teacherPush = await g.prisma.notification.findMany({ where: { recipientId: other.id, eventType: 'package_stopped' } });
    expect((teacherPush[0]!.variables as any).learner).toBe(`${s.child.name} · QA Maths`);
    // The closing notice names the subject and goes to the subject's chat only.
    const events = await g.prisma.$queryRawUnsafe<Array<{ kind: string }>>(`select kind from chat.package_event where subject_id = $1::uuid`, sub.id);
    expect(events.map((e) => e.kind)).toEqual(['closed']);

    // Extra lessons reopen that subject only.
    const extra = await http(m.superAdmin.subject, 'POST', `/learner-subjects/${sub.id}/extra-lessons`, { lessons: 1, reason: 'QA grace' });
    expect(extra.status).toBe(201);
    expect((await subjectsOf(s.child.id)).find((x) => x.id === sub.id).package.state).toBe('open');
  });

  it('weekly times: replacing one subject\'s times leaves the other\'s; no subjectId = the primary subject only', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    const from = addDays(today(), 7);
    const set = (body: Record<string, unknown>) => http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/schedule`, { effectiveFrom: from, ...body });
    // Pick weekly times the sample teachers' work windows allow: the options of the teacher.
    const options = await http(m.superAdmin.subject, 'GET', `/learners/${s.child.id}/schedule-options?teacherId=${other.id}`);
    const free = (options.json.options ?? options.json.slots ?? []) as Array<{ weekday: number; start: string; durationMinutes?: number }>;
    if (free.length < 2) return; // the seed gave this teacher no free window: nothing to schedule here
    const slotBody = (o: (typeof free)[number]) => [{ weekday: o.weekday, start: o.start, durationMinutes: o.durationMinutes ?? 30 }];
    expect((await set({ subjectId: sub.id, slots: slotBody(free[0]!) })).status).toBe(201);
    const subjectSlots = () => g.prisma.learnerScheduleSlot.findMany({ where: { learnerId: s.child.id, subjectId: sub.id, validTo: null } });
    const primarySlots = () => g.prisma.learnerScheduleSlot.findMany({ where: { learnerId: s.child.id, subjectId: null, validTo: null } });
    expect(await subjectSlots()).toHaveLength(1);
    const primaryBefore = (await primarySlots()).length;
    // Replacing the subject's times again ends only the subject's slot.
    expect((await set({ subjectId: sub.id, slots: slotBody(free[1]!) })).status).toBe(201);
    expect(await subjectSlots()).toHaveLength(1);
    expect(await primarySlots()).toHaveLength(primaryBefore);
    // No subjectId: the primary subject's times are replaced; the subject's stay.
    await set({ slots: [] });
    expect(await primarySlots()).toHaveLength(0);
    expect(await subjectSlots()).toHaveLength(1);
  });
});

describe('PD-97 a chat that holds two subjects closes only when both are closed (case B)', () => {
  it('the primary subject closed alone does not close the shared chat while the added subject has lessons left', async () => {
    const s = await student();
    await g.prisma.learnerEnrollment.upsert({
      where: { learnerId: s.child.id }, update: { courseId: courseA },
      create: { learnerId: s.child.id, organizationId: orgId, courseId: courseA, updatedBy: m.superAdmin.id },
    });
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, s.teacher.id, { lessons: 5, startsOn: addDays(today(), -6), courseId: courseB, teacherId: s.teacher.id, sameChat: true }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subscriptions`, {
      lessonsIncluded: 1, planMonths: 1, startsOn: addDays(today(), -6), reason: 'QA',
    })).status).toBe(201);
    await report(s.teacher.subject, await lessonOf(s.child.id, s.teacher.id, null));
    const rows = await subjectsOf(s.child.id);
    expect(rows.find((x) => x.isPrimary).package.state).toBe('closed');
    expect(rows.find((x) => x.id === sub.id).package.state).toBe('open');
    expect(await closure(s.parent.subject, s.groupId)).toBeNull();
    // The card posted for the finished subject says the chat stays open (it never says "read only").
    const cards = await g.prisma.message.findMany({ where: { conversationId: s.groupId, body: { contains: '🔒' } }, select: { body: true } });
    expect(cards).toHaveLength(1);
    expect(cards[0]!.body).toContain('تبقى المحادثة مفتوحة');
    expect(cards[0]!.body).not.toContain('للقراءة فقط');
    // The pushes name the subject: the parent's ("QA Quran" ended), the teacher's only that subject stopped (the student is not).
    const parentPush = await g.prisma.notification.findMany({ where: { recipientId: s.parent.id, eventType: 'package_closed' } });
    expect(parentPush).toHaveLength(1);
    expect(parentPush[0]).toMatchObject({ templateKey: 'package_closed_parent_subject', variables: { subject: 'QA Quran' } });
    const teacherPush = await g.prisma.notification.findMany({ where: { recipientId: s.teacher.id, eventType: 'package_stopped' } });
    expect(teacherPush).toHaveLength(1);
    expect((teacherPush[0]!.variables as any).learner).toBe(`${s.child.name} (حصص QA Quran فقط)`);
  });
});

describe('PD-97 QA fixes', () => {
  const optionsOf = async (learnerId: string, q: string) =>
    ((await http(m.superAdmin.subject, 'GET', `/learners/${learnerId}/schedule-options${q}`)).json) as any;

  it('a primary subject without an enrolment course lists with course null (the API contract)', async () => {
    const s = await student();
    await g.prisma.learnerEnrollment.updateMany({ where: { learnerId: s.child.id }, data: { courseId: null } });
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, m.teachers.find((t) => t.id !== s.teacher.id)!.id, { courseId: courseA, teacherId: m.teachers.find((t) => t.id !== s.teacher.id)!.id }))).status).toBe(201);
    const rows = await subjectsOf(s.child.id);
    expect(rows.find((x) => x.isPrimary).course).toBeNull();
    expect(rows.find((x) => !x.isPrimary).course).toMatchObject({ id: courseA });
  });

  it('schedule-options `current` holds only the chosen subject\'s own times; a clash with the other subject says so; the profile tags each time', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    const from = addDays(today(), 7);
    const set = (body: Record<string, unknown>) => http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/schedule`, { effectiveFrom: from, ...body });
    const mine = (await optionsOf(s.child.id, '')).options as Array<{ weekday: number; start: string }>;
    const theirs = (await optionsOf(s.child.id, `?subjectId=${sub.id}`)).options as Array<{ weekday: number; start: string }>;
    expect(mine.length).toBeGreaterThan(0);
    expect(theirs.length).toBeGreaterThan(0);
    const primarySlot = { weekday: mine[0]!.weekday, start: mine[0]!.start, durationMinutes: 30 };
    const pick = theirs.find((o) => o.weekday !== primarySlot.weekday) ?? theirs[theirs.length - 1]!;
    expect((await set({ slots: [primarySlot] })).status).toBe(201);
    expect((await set({ subjectId: sub.id, slots: [{ weekday: pick.weekday, start: pick.start, durationMinutes: 30 }] })).status).toBe(201);
    const forPrimary = await optionsOf(s.child.id, '');
    const forSubject = await optionsOf(s.child.id, `?subjectId=${sub.id}`);
    expect(forPrimary.current.map((c: any) => `${c.weekday}@${c.start}`)).toEqual([`${primarySlot.weekday}@${primarySlot.start}`]);
    expect(forSubject.current.map((c: any) => `${c.weekday}@${c.start}`)).toEqual([`${pick.weekday}@${pick.start}`]);
    // Saving the subject's own current set back is accepted (the dialog sends back what it was given).
    const again = await set({ subjectId: sub.id, slots: forSubject.current.map((c: any) => ({ weekday: c.weekday, start: c.start, durationMinutes: c.durationMinutes })) });
    expect(again.status).toBe(201);
    // A time that overlaps the student's other subject (even with another teacher) is refused with its own words.
    const clash = await set({ subjectId: sub.id, slots: [{ weekday: primarySlot.weekday, start: primarySlot.start, durationMinutes: 30 }] });
    expect(clash.status).toBe(409);
    expect((clash.json as any).error.message).toMatch(/another subject of the same student/);
    expect((clash.json as any).error.message).not.toMatch(/not a free time for this teacher/);
    // The student page tags every weekly time with its subject.
    const profile = await http(m.superAdmin.subject, 'GET', `/learners/${s.child.id}/profile`);
    expect(profile.json.schedule).toHaveLength(2);
    for (const slot of profile.json.schedule) expect(slot.subject).toBeDefined();
    expect(profile.json.schedule.map((x: any) => x.subject.id).sort()).toEqual([null, sub.id].sort());
  });

  it('a shared chat whose two subjects are both closed names each subject in packageClosure and in the notice', async () => {
    const s = await student();
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, s.teacher.id, { lessons: 1, startsOn: addDays(today(), -6), courseId: courseB, teacherId: s.teacher.id, sameChat: true }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    await g.prisma.$executeRawUnsafe(
      `insert into chat.learner_enrollment (learner_id, organization_id, course_id, updated_by) values ($1::uuid, $2::uuid, $3::uuid, $4::uuid)
       on conflict (learner_id) do update set course_id = excluded.course_id`,
      s.child.id, orgId, courseA, m.superAdmin.id,
    );
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subscriptions`, {
      lessonsIncluded: 1, planMonths: 1, startsOn: addDays(today(), -6), reason: 'QA',
    })).status).toBe(201);
    await report(s.teacher.subject, await lessonOf(s.child.id, s.teacher.id, null));
    await report(s.teacher.subject, await lessonOf(s.child.id, s.teacher.id, sub.id));
    const staff = await closure(m.superAdmin.subject, s.groupId);
    expect(staff.children).toHaveLength(2);
    expect(staff.children.map((c: any) => c.subject?.name).sort()).toEqual(['QA Arabic', 'QA Quran']);
    const parent = await closure(s.parent.subject, s.groupId);
    expect(parent.notice.en).toContain('QA Quran');
    expect(parent.notice.en).toContain('QA Arabic');
    expect(parent.notice.ar).toContain('QA Arabic');
    const teacher = await closure(s.teacher.subject, s.groupId);
    expect(teacher.notice.en).toContain('(QA Arabic)');
  });

  it('a student with one subject keeps the old closure payload and notice (no subject names)', async () => {
    const s = await student();
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subscriptions`, {
      lessonsIncluded: 1, planMonths: 1, startsOn: addDays(today(), -6), reason: 'QA',
    })).status).toBe(201);
    await report(s.teacher.subject, await lessonOf(s.child.id, s.teacher.id, null));
    const parent = await closure(s.parent.subject, s.groupId);
    expect(parent.notice.en).toMatch(/^Your package has ended\./);
    const staff = await closure(m.superAdmin.subject, s.groupId);
    for (const c of staff.children) expect(c).not.toHaveProperty('subject');
  });
});

describe('PD-97 teacher pay counts a student once for the teacher of an added subject', () => {
  it('chat.teacher_student_days: the added subject\'s teacher has the student, with distinct days', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    expect((await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { courseId: courseA, teacherId: other.id }))).status).toBe(201);
    const first = `${today().slice(0, 7)}-01`;
    const rows = await g.prisma.$queryRawUnsafe<Array<{ teacher_id: string; learner_id: string; days: number }>>(
      `select teacher_id::text, learner_id::text, days from chat.teacher_student_days(array[$1::uuid, $2::uuid], $3::date) where learner_id = $4::uuid`,
      s.teacher.id, other.id, first, s.child.id,
    );
    expect(rows.filter((r) => r.teacher_id === other.id)).toHaveLength(1);
    expect(rows.filter((r) => r.teacher_id === s.teacher.id)).toHaveLength(1);
    // A teacher who has the student through both subjects counts the student once, and never more days than the month has.
    const both = await g.prisma.$queryRawUnsafe<Array<{ days: number }>>(
      `select days from chat.teacher_student_days(array[$1::uuid], $2::date) where learner_id = $3::uuid`, s.teacher.id, first, s.child.id,
    );
    expect(both).toHaveLength(1);
    expect(both[0]!.days).toBeLessThanOrEqual(31);
  });
});

describe('PD-97 deleting a family completely (PD-73) that has added subjects', () => {
  it('chat.account_purge removes the subjects, their packages, lessons and own chat with the family', async () => {
    const s = await student();
    const other = m.teachers.find((t) => t.id !== s.teacher.id)!;
    const added = await http(m.superAdmin.subject, 'POST', `/learners/${s.child.id}/subjects`, await subjectBody(s.child.id, other.id, { lessons: 3, startsOn: addDays(today(), -6), courseId: courseB, teacherId: other.id }));
    const sub = (added.json as any[]).find((x) => !x.isPrimary);
    await lessonOf(s.child.id, other.id, sub.id);
    const contact = await g.prisma.contact.findFirst({ where: { familyId: s.f.id } });
    const out = (await g.prisma.$queryRawUnsafe<Array<{ r: { deleted: boolean } }>>(
      `select chat.account_purge($1::uuid, $2::uuid, 'test account') as r`, contact!.accountId, m.superAdmin.id,
    ))[0]!.r;
    expect(out.deleted).toBe(true);
    const n = async (q: string) => Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(q))[0]!.n);
    expect(await n(`select count(*) n from chat.learner_subject where learner_id = '${s.child.id}'`)).toBe(0);
    expect(await n(`select count(*) n from chat.subject_package where learner_id = '${s.child.id}'`)).toBe(0);
    expect(await n(`select count(*) n from chat.lesson where learner_id = '${s.child.id}'`)).toBe(0);
    expect(await n(`select count(*) n from chat.conversation where subject_id = '${sub.id}'`)).toBe(0);
  });
});
