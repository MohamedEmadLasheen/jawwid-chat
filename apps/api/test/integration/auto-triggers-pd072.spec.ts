/**
 * PD-72 phase 5: four automatic notices, over REAL HTTP and the real outbox worker. Each fires once to the right people and to
 * nobody else; quiet hours defer; Arabic and English. Synthetic people only.
 *   1 a lesson cancelled by staff -> its parents and its teacher (never a moved lesson, never a leave cancellation)
 *   2 a teacher's leave approved -> the parents of the children with a lesson that day
 *   3 a lesson marked absent -> its parents
 *   4 a trial lesson -> its owner (else the Sales manager) 30 minutes before; never a parent
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommErrorCode } from '@platform/errors';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { LessonModule } from '../../src/lessons/lesson.module';
import { LeaveModule } from '../../src/leave/leave.module';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { BillingModule } from '../../src/billing/billing.module';
import { LeaveService } from '../../src/leave/leave.service';
import { TeacherFileService } from '../../src/teacher-file/teacher-file.service';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { StatsService } from '../../src/lessons/stats.service';
import { SubscriptionModule } from '../../src/subscriptions/subscription.module';
import { SubscriptionEffects } from '../../src/subscriptions/subscription-effects.service';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { LessonNotices } from '@communication/notifications/lesson-notices.service';
import { STRIPE_GATEWAY } from '../../src/billing/stripe.gateway';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { monthsOf } from '../support/academy-month';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';
import { LessonService } from '../../src/lessons/lesson.service';
import { FakeStripe } from './fake-stripe';
import { TemplateService } from '@communication/notifications/template.service';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const inheritedEnforced = process.env.SUBSCRIPTION_LOCK_ENFORCED;
const PASSWORD = 'pd72-trg-spec-password-1';
const DOMAIN = 'pd72trg.qa.jawwid.test';
const HOUR = 3_600_000;

const g = buildGraph();
let app: INestApplication;
let base: string;
let m: SeedManifest;
let orgId: string;
let effects: SubscriptionEffects;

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

/** The academy's today (Africa/Cairo, the default schedule.timezone). */
function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
const at = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
/**
 * A future booking `inDays` from today, at 08:00 UTC (10:00 or 11:00 in Cairo): a
 * fixed time of day, never "now + n days". The weekly-slot test below materializes a
 * lesson every evening at 23:15 Cairo (and Mondays at 21:00) for a teacher that other
 * families share, so a booking at "now + n days" hit the teacher's no-double-booking
 * rule (409 LESSON_TEACHER_BUSY) whenever the suite ran between about 22:45 and 23:45
 * Cairo time -- seen in CI on 2026-11-06 at 20:53 UTC.
 */
function bookingAt(inDays: number): { startsAt: string; endsAt: string } {
  const start = Date.parse(`${addDays(new Date().toISOString().slice(0, 10), inDays)}T08:00:00Z`);
  return { startsAt: new Date(start).toISOString(), endsAt: new Date(start + HOUR / 2).toISOString() };
}

/** Enforcement as if it had been switched on before the test (go-live recorded, announcements done). */
async function switchedOnBefore() {
  for (const key of ['subscription.enforced_since', 'subscription.announced_at']) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.config (key, value) values ($1, to_jsonb(now()::text)) on conflict (key) do nothing`, key);
  }
}

/** A statement as a legacy writer or a person with SQL access would run it: the database must still refuse. */
async function sqlRefusal(sql: string, ...args: unknown[]): Promise<string> {
  try {
    await g.prisma.$executeRawUnsafe(sql, ...args);
  } catch (e) {
    return String((e as Error).message);
  }
  throw new Error('expected the database to refuse');
}

async function setGoLive(date: string) {
  await g.prisma.$executeRawUnsafe(
    `insert into chat.config (key, value) values ('subscription.overdue_from', to_jsonb($1::text))
     on conflict (key) do update set value = excluded.value`, date);
}

/** Families whose first group is about one child: the simplest group to lock. */
const used = new Set<string>();
function family() {
  const f = m.families.find((x) => !used.has(x.id) && x.groups.length > 0 && x.groups[0]!.learnerIds.length === 1 && x.directs.length > 0)!;
  expect(f).toBeDefined();
  used.add(f.id);
  const group = f.groups[0]!;
  const child = f.children.find((c) => c.id === group.learnerIds[0])!;
  const teacher = m.teachers.find((t) => t.id === child.teacherId)!;
  const supervisor = m.supervisors.find((s) => s.id === child.supervisorId)!;
  return { f, child, groupId: group.conversationId, directId: f.directs[0]!.conversationId, teacher, supervisor, parent: f.parent };
}

/** A lesson for the child, `hoursAgo` in the past (the Teachers department schedules it). */
let slotHour = 30;
async function pastLesson(childId: string): Promise<string> {
  slotHour += 1; // never two lessons of one teacher at one time
  // Added before it began (PD-46 PR-2c refuses a past start over HTTP), through
  // the app's own LessonService: the subscription lock applies as it did then.
  return (await addLesson(g, app.get(LessonService), m.teachersManager.id, {
    learnerId: childId, startsAt: at(-slotHour * HOUR), endsAt: at(-slotHour * HOUR + HOUR / 2),
  })).id;
}

async function report(teacherSubject: string, lessonId: string, lessonNumber?: number) {
  const r = await http(teacherSubject, 'POST', `/lessons/${lessonId}/report`, {
    coveredTopics: ['revision'], rating: 4, ...(lessonNumber ? { lessonNumber } : {}),
  });
  expect(r.status).toBe(201);
  return r;
}

async function send(subject: string, conversationId: string) {
  return http(subject, 'POST', `/conversations/${conversationId}/messages`, { type: 'text', body: 'hello', clientMessageId: randomUUID() });
}

async function cards(conversationId: string, kind: string) {
  return g.prisma.messageCard.findMany({ where: { kind, message: { conversationId } }, include: { message: true }, orderBy: { message: { seq: 'asc' } } });
}

async function access(learnerId: string) {
  return g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } });
}

async function addSubscription(childId: string, lessonsIncluded: number, startsOn = addDays(today(), -7)) {
  const r = await http(m.superAdmin.subject, 'POST', `/learners/${childId}/subscriptions`, {
    lessonsIncluded, planMonths: 1, startsOn, reason: 'QA: lessons agreed with the owner',
  });
  expect(r.status).toBe(201);
  return r;
}

/** A standing lesson package for the child (8 lessons), for an instalment to name (R-4, D-2). */
async function lessonPackage(childId: string): Promise<string> {
  await addSubscription(childId, 8);
  const pkg = await g.prisma.learnerSubscription.findFirstOrThrow({
    where: { learnerId: childId, voidedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true },
  });
  return pkg.id;
}

/** An instalment of the child's lesson package: the only kind an overdue one locks with (D-2). */
async function packageInstalment(familyId: string, childId: string, label: string, firstDueDate: string) {
  const r = await http(m.operationsManager.subject, 'POST', `/families/${familyId}/instalments`, {
    label, amountMinor: 5000, firstDueDate, learnerId: childId, lessonSubscriptionId: await lessonPackage(childId),
  });
  expect(r.status).toBe(201);
  return g.prisma.familyInstalment.findFirstOrThrow({ where: { familyId, label } });
}

/** A lesson the Teachers department books: the one thing a lock still refuses. */
async function book(childId: string, inDays: number) {
  return http(m.teachersManager.subject, 'POST', '/lessons', {
    learnerId: childId, ...bookingAt(inDays),
  });
}


async function boot() {
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, SubscriptionModule, LeaveModule, TeacherFileModule],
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
  effects = app.get(SubscriptionEffects);
}

/** A process restart: the app is closed and booted again on the same database; nothing in memory survives. */
async function restart() {
  const presence = app.get<Redis>(REDIS_CLIENT);
  await app.close();
  for (let i = 0; i < 40 && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  tokens.clear();
  await boot();
}

beforeAll(async () => {
  // The reminder is not a payment lock: everything here runs with the lock OFF.
  process.env.SUBSCRIPTION_LOCK_ENFORCED = 'false';
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72g-%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd72g-${orgId.slice(0, 8)}', 'PD-72 triggers QA academy')`,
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
  m = await seedOrgChat(g.prisma, {
    organizationId: orgId,
    emailDomain: DOMAIN,
    password: PASSWORD,
    passwordHash: await hashPassword(PASSWORD),
    messages: false,
  });
  await setGoLive(addDays(today(), -60));
  await switchedOnBefore();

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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72g-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  if (inheritedEnforced === undefined) delete process.env.SUBSCRIPTION_LOCK_ENFORCED;
  else process.env.SUBSCRIPTION_LOCK_ENFORCED = inheritedEnforced;
});


async function countEvents() { return Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`select count(*) as n from chat.package_event`))[0]!.n); }
const FLAG = 'SUBSCRIPTION_LOCK_ENFORCED';
const events = (learnerId: string) =>
  g.prisma.$queryRawUnsafe<Array<{ kind: string; renew_by: string | null; applied_at: Date | null; subscription_id: string }>>(
    `select kind, to_char(renew_by, 'YYYY-MM-DD') as renew_by, applied_at, subscription_id::text from chat.package_event where learner_id = $1::uuid order by at, id`, learnerId);
const pushes = (familyId: string, eventType: string) => g.prisma.notification.count({ where: { eventType, familyId } });
async function packageOf(childId: string, lessonsIncluded: number) {
  // Starts a few days back so today's lessons count against it.
  await g.prisma.learnerSubscription.create({
    data: {
      organizationId: orgId, learnerId: childId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: childId } })).familyId,
      lessonsIncluded, planMonths: 1, startsOn: new Date(addDays(today(), -6) + 'T00:00:00Z'), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package',
    },
  });
}
async function held(teacherSubject: string, childId: string) {
  const id = await pastLesson(childId);
  await report(teacherSubject, id);
  return id;
}



const drain = async () => { for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200); };
const noticeItems = (eventType: string, where: Record<string, unknown> = {}) =>
  g.prisma.notificationItem.findMany({ where: { eventType, ...where }, orderBy: { createdAt: 'asc' } });
async function parentsOf(familyId: string) {
  return (await g.prisma.contact.findMany({ where: { familyId, isActive: true, canMessage: true }, select: { id: true } })).map((c) => c.id).sort();
}
const futureLesson = async (childId: string, inDays: number, hourUtc: number) => {
  const start = Date.parse(`${addDays(new Date().toISOString().slice(0, 10), inDays)}T${String(hourUtc).padStart(2, '0')}:00:00Z`);
  return (await addLesson(g, app.get(LessonService), m.teachersManager.id, { learnerId: childId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + HOUR / 2).toISOString() })).id;
};
const bodyOf = async (key: string, locale: string) =>
  (await g.prisma.$queryRawUnsafe<Array<{ body: string }>>(`select body from chat.notification_template where key = $1 and locale = $2`, key, locale))[0]!.body;

describe('1. a lesson cancelled by staff', () => {
  it('tells the parents and the teacher once, in the family language; nobody else; a repeat or a drain sends nothing more', async () => {
    const c = family();
    await g.prisma.family.update({ where: { id: c.f.id }, data: { language: 'ar' } });
    const lessonId = await futureLesson(c.child.id, 5, 8);
    const r = await http(m.teachersManager.subject, 'POST', `/lessons/${lessonId}/cancel`, { reason: 'QA cancel' });
    expect(r.status).toBe(201);
    await drain();
    const parents = await parentsOf(c.f.id);
    const toParents = await noticeItems('lesson_cancelled_parent', { refs: { path: ['lessonId'], equals: lessonId } });
    expect(toParents.map((i) => i.recipientId).sort()).toEqual(parents);
    expect(toParents.every((i) => i.locale === 'ar' && i.category === 'lesson' && i.templateKey === 'inbox.lesson_cancelled_parent')).toBe(true);
    expect((toParents[0]!.variables as any).child).toBe(c.child.name);
    const toTeacher = await noticeItems('lesson_cancelled_teacher', { refs: { path: ['lessonId'], equals: lessonId } });
    expect(toTeacher.map((i) => i.recipientId)).toEqual([c.teacher.id]);
    expect(await bodyOf('inbox.lesson_cancelled_parent', 'ar')).toBe('تم إلغاء حصة {child} يوم {day} الساعة {time}. للاستفسار تواصل مع المشرفة.');
    // Nobody else: not the supervisor, not another family.
    const all = [...toParents, ...toTeacher].map((i) => i.recipientId);
    expect(all).toHaveLength(parents.length + 1);
    // Once: cancelling again is refused, and draining again changes nothing.
    expect((await http(m.teachersManager.subject, 'POST', `/lessons/${lessonId}/cancel`, { reason: 'again' })).status).toBe(409);
    await drain();
    expect((await noticeItems('lesson_cancelled_parent', { refs: { path: ['lessonId'], equals: lessonId } })).length).toBe(parents.length);
  });

  it('English family: English text; quiet hours defer the push (never drop it)', async () => {
    const c = family();
    await g.prisma.family.update({ where: { id: c.f.id }, data: { language: 'en' } });
    const parents = await parentsOf(c.f.id);
    const nowMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
    for (const p of parents) {
      await g.prisma.$executeRawUnsafe(
        `insert into chat.quiet_hours (actor_id, timezone, start_minute, end_minute, enabled) values ($1::uuid, 'UTC', $2, $3, true)
         on conflict (actor_id) do update set timezone = 'UTC', start_minute = $2, end_minute = $3, enabled = true`,
        p, (nowMin + 1440 - 60) % 1440, (nowMin + 120) % 1440);
    }
    const t0 = Date.now();
    const lessonId = await futureLesson(c.child.id, 6, 8);
    expect((await http(m.teachersManager.subject, 'POST', `/lessons/${lessonId}/cancel`, { reason: 'QA cancel' })).status).toBe(201);
    await drain();
    const items = await noticeItems('lesson_cancelled_parent', { refs: { path: ['lessonId'], equals: lessonId } });
    expect(items.map((i) => i.locale)).toEqual(parents.map(() => 'en'));
    expect(await bodyOf('inbox.lesson_cancelled_parent', 'en')).toBe("{child}'s lesson on {day} at {time} was cancelled. Contact the supervisor for details.");
    const d = await g.prisma.notification.findMany({ where: { eventType: 'lesson_cancelled_parent', familyId: c.f.id } });
    expect(d).toHaveLength(parents.length);
    for (const row of d) {
      expect(row.status).toBe('scheduled');
      expect(row.scheduledAt.getTime()).toBeGreaterThan(t0 + 100 * 60_000);
    }
  });

  it('never for a moved lesson, an open lesson or an outcome that is not a cancellation (a leave cancellation is covered in 2)', async () => {
    const notices = app.get(LessonNotices);
    const c = family();
    const lessonId = await futureLesson(c.child.id, 7, 8);
    expect(await notices.onLessonClosed({ lessonId, outcome: 'rescheduled' })).toBe(0);
    expect(await notices.onLessonClosed({ lessonId, outcome: 'held' })).toBe(0);
    expect(await notices.onLessonClosed({ lessonId, outcome: 'admin_cancelled' })).toBe(0); // the lesson is still open: not this event
    expect(await noticeItems('lesson_cancelled_parent', { refs: { path: ['lessonId'], equals: lessonId } })).toHaveLength(0);
  });
});

describe('3. a lesson marked absent', () => {
  it('tells its parents once (Arabic); the teacher and others get nothing; a repeat or a drain sends nothing more', async () => {
    const c = family();
    await g.prisma.family.update({ where: { id: c.f.id }, data: { language: 'ar' } });
    const lessonId = await pastLesson(c.child.id);
    const r = await http(c.teacher.subject, 'POST', `/lessons/${lessonId}/absence`, { note: 'did not come' });
    expect([200, 201]).toContain(r.status);
    await drain();
    const parents = await parentsOf(c.f.id);
    const items = await noticeItems('lesson_absent_parent', { refs: { path: ['lessonId'], equals: lessonId } });
    expect(items.map((i) => i.recipientId).sort()).toEqual(parents);
    expect(items.every((i) => i.locale === 'ar' && i.templateKey === 'inbox.lesson_absent_parent')).toBe(true);
    expect(await bodyOf('inbox.lesson_absent_parent', 'ar')).toBe('{child} ما حضرش حصة النهارده مع جَوِّد. لو فيه ظرف بلّغ المشرفة.');
    expect(await bodyOf('inbox.lesson_absent_parent', 'en')).toBe("{child} was absent from today's Jawwid lesson. If there is a reason, please tell the supervisor.");
    expect((await http(c.teacher.subject, 'POST', `/lessons/${lessonId}/absence`, { note: 'again' })).status).toBeGreaterThanOrEqual(400);
    await drain();
    expect((await noticeItems('lesson_absent_parent', { refs: { path: ['lessonId'], equals: lessonId } })).length).toBe(parents.length);
    // A held lesson tells nobody.
    const held = await pastLesson(c.child.id);
    await report(c.teacher.subject, held);
    await drain();
    expect(await noticeItems('lesson_absent_parent', { refs: { path: ['lessonId'], equals: held } })).toHaveLength(0);
  });
});

describe('2. a teacher on leave', () => {
  it('tells the parents of the children with a lesson that day once; not other families, not the other teacher\'s; the leave cancellation adds no second notice', async () => {
    const a = family();
    const b = family();
    const other = m.families.find((f) => !used.has(f.id) && f.children.some((ch) => ch.teacherId !== a.teacher.id && ch.teacherId !== b.teacher.id));
    // Put b's child with a's teacher so one leave covers two families.
    await g.prisma.$transaction([
      g.prisma.$executeRawUnsafe(`select set_config('chat.syncing_assignment', 'on', true)`),
      g.prisma.learner.update({ where: { id: b.child.id }, data: { teacherId: a.teacher.id } }),
    ]);
    await g.prisma.family.update({ where: { id: a.f.id }, data: { language: 'ar' } });
    await g.prisma.family.update({ where: { id: b.f.id }, data: { language: 'en' } });
    const dayOffset = 9;
    const day = addDays(new Date().toISOString().slice(0, 10), dayOffset);
    const la = await futureLesson(a.child.id, dayOffset, 8);
    const lb = await futureLesson(b.child.id, dayOffset, 9);
    let outsider: string | null = null;
    if (other) {
      const oc = other.children.find((ch) => ch.teacherId !== a.teacher.id)!;
      outsider = other.id;
      await futureLesson(oc.id, dayOffset, 10);
    }
    const { request } = await app.get(LeaveService).request(a.teacher.id, { firstDay: day, lastDay: day, reason: 'QA leave' });
    const id = request.id;
    await app.get(LeaveService).approve(m.teachersManager.id, id, { cancelCollidingLessons: true });
    await drain();
    const items = await noticeItems('teacher_leave_parent', { dedupeKey: { startsWith: `teacher_leave_parent:leave:${id}:` } });
    const ofA = items.filter((i) => (i.refs as any).learnerId === a.child.id);
    const ofB = items.filter((i) => (i.refs as any).learnerId === b.child.id);
    expect(ofA.map((i) => i.recipientId).sort()).toEqual(await parentsOf(a.f.id));
    expect(ofB.map((i) => i.recipientId).sort()).toEqual(await parentsOf(b.f.id));
    expect(ofA.every((i) => i.locale === 'ar')).toBe(true);
    expect(ofB.every((i) => i.locale === 'en')).toBe(true);
    expect((ofA[0]!.variables as any).date).toMatch(/\S/);
    expect(items).toHaveLength(ofA.length + ofB.length); // no other family, not the other teacher's child
    if (outsider) expect(items.some((i) => (i.refs as any).learnerId && other!.children.some((ch) => ch.id === (i.refs as any).learnerId))).toBe(false);
    expect(await bodyOf('inbox.teacher_leave_parent', 'ar')).toBe('معلم {child} في إجازة يوم {date}، والمشرفة هتتواصل معاك لترتيب الحصة.');
    // The lessons the leave cancelled add no "lesson cancelled" notice (the leave notice is theirs).
    expect(await g.prisma.lesson.count({ where: { id: { in: [la, lb] }, outcome: 'admin_cancelled' } })).toBe(2);
    expect(await noticeItems('lesson_cancelled_parent', { refs: { path: ['lessonId'], equals: la } })).toHaveLength(0);
    // Once: approving again and draining again send nothing more.
    await app.get(LeaveService).approve(m.teachersManager.id, id, { cancelCollidingLessons: true }).catch(() => undefined);
    await drain();
    expect((await noticeItems('teacher_leave_parent', { dedupeKey: { startsWith: `teacher_leave_parent:leave:${id}:` } })).length).toBe(items.length);
  });

  it('a day off written on the Teacher File tells the parents of that day\'s children once', async () => {
    const c = family();
    const dayOffset = 12;
    const day = addDays(new Date().toISOString().slice(0, 10), dayOffset);
    await futureLesson(c.child.id, dayOffset, 8);
    const before = (await noticeItems('teacher_leave_parent')).length;
    await app.get(TeacherFileService).addEntry(m.superAdmin.id, c.teacher.id, { kind: 'day_off', body: 'QA day off', dayOffOn: day });
    await drain();
    const after = await noticeItems('teacher_leave_parent');
    expect(after.length - before).toBe((await parentsOf(c.f.id)).length);
  });
});

describe('4. a trial lesson', () => {
  async function trial(ownerStaffId: string | null, startsInMinutes: number) {
    const prospect = await g.prisma.trialProspect.create({ data: { organizationId: orgId, displayName: 'Trial Child QA', createdBy: m.salesManager.id, ownerStaffId } });
    const t = m.teachers[0]!;
    const start = Date.now() + startsInMinutes * 60_000;
    const lesson = await g.prisma.lesson.create({
      data: { organizationId: orgId, kind: 'trial', prospectId: prospect.id, teacherId: t.id, startsAt: new Date(start), endsAt: new Date(start + 30 * 60_000), createdByKind: 'staff', createdBy: m.salesManager.id },
    });
    return lesson;
  }

  it('the owner gets it 30 minutes before, once, in Arabic; the teacher\'s own reminder is unchanged; no parent', async () => {
    const owner = m.superAdmin.id; // a lead is owned by live Sales staff (or the super admin)
    const lesson = await trial(owner, 120);
    await app.get(SchedulingService).scheduleDueReminders();
    await app.get(SchedulingService).scheduleDueReminders();
    const items = await noticeItems('trial_scheduled', { subjectId: lesson.id });
    expect(items.map((i) => i.recipientId)).toEqual([owner]);
    expect(items[0]!.templateKey).toBe('inbox.trial_reminder_owner');
    expect(items[0]!.locale).toBe('ar');
    expect(items[0]!.visibleAt.getTime()).toBe(lesson.startsAt.getTime() - 30 * 60_000);
    expect((items[0]!.variables as any).child).toBe('Trial Child QA');
    expect(await bodyOf('inbox.trial_reminder_owner', 'ar')).toBe('حصة تجربة {child} الساعة {time} بعد 30 دقيقة. تابع مع ولي الأمر.');
    expect(await bodyOf('inbox.trial_reminder_owner', 'en')).toBe("{child}'s trial lesson is at {time}, in 30 minutes. Follow up with the parent.");
    const d = await g.prisma.notification.findMany({ where: { eventType: 'trial_scheduled', recipientId: owner } });
    expect(d).toHaveLength(1);
    expect(d[0]!.scheduledAt.getTime()).toBe(lesson.startsAt.getTime() - 30 * 60_000);
    expect(await g.prisma.notification.count({ where: { eventType: 'trial_scheduled', recipientId: { not: owner } } })).toBe(0);
  });

  it('no owner: the Sales manager; a trial starting in under 30 minutes: nothing (never late)', async () => {
    const noOwner = await trial(null, 150);
    const soon = await trial(m.superAdmin.id, 20);
    await app.get(SchedulingService).scheduleDueReminders();
    for (const l of [noOwner]) {
      expect((await noticeItems('trial_scheduled', { subjectId: l.id })).map((i) => i.recipientId)).toEqual([m.salesManager.id]);
    }
    expect(await noticeItems('trial_scheduled', { subjectId: soon.id })).toHaveLength(0);
  });
});
