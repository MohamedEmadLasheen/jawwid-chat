/**
 * Group package lock -- a package that reaches zero closes the group to the parent; a renewal reopens it in the same request;
 * the family is told once before the last lesson. Real HTTP, real logins, the database's own events and the effects worker.
 * Everything here runs with SUBSCRIPTION_LOCK_ENFORCED on; the flag-off test turns it off in the process and back on.
 * Synthetic people only.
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
import { BillingModule } from '../../src/billing/billing.module';
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { StatsService } from '../../src/lessons/stats.service';
import { SubscriptionModule } from '../../src/subscriptions/subscription.module';
import { SubscriptionEffects } from '../../src/subscriptions/subscription-effects.service';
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
const PASSWORD = 'gplock-spec-password-1';
const DOMAIN = 'gplock.qa.jawwid.test';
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
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, SubscriptionModule],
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
  process.env.SUBSCRIPTION_LOCK_ENFORCED = 'true';
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'gpl-%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'gpl-${orgId.slice(0, 8)}', 'Group lock QA academy')`,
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'gpl-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  if (inheritedEnforced === undefined) delete process.env.SUBSCRIPTION_LOCK_ENFORCED;
  else process.env.SUBSCRIPTION_LOCK_ENFORCED = inheritedEnforced;
});


async function countEvents() { return Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`select count(*) as n from chat.package_event`))[0]!.n); }
const FLAG = 'PACKAGE_LOCK_ENFORCED';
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


const NOTICE_AR = 'انتهت باقتك. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.';
const absent = (subject: string, lessonId: string) => http(subject, 'POST', `/lessons/${lessonId}/absence`, { note: 'did not come' });
const closure = async (subject: string, groupId: string) => (await http(subject, 'GET', `/conversations/${groupId}`)).json.packageClosure;
const notifs = (recipientId: string, templateKey: string) => g.prisma.notification.findMany({ where: { recipientId, templateKey: { startsWith: templateKey } } });

describe('Group package lock: locks at the report of the last lesson, reopens with extras or a renewal', () => {
  let a: ReturnType<typeof family>;
  let b: ReturnType<typeof family>;

  it('LAST report, attended: the group locks at that moment; the parent sees no history and cannot write', async () => {
    a = family();
    await packageOf(a.child.id, 2);
    expect((await send(a.parent.subject, a.groupId)).status).toBe(201);
    await held(a.teacher.subject, a.child.id);
    expect(await closure(a.parent.subject, a.groupId)).toBeNull(); // one lesson left: still open
    await held(a.teacher.subject, a.child.id); // the report of lesson 2 of 2
    const refused = await send(a.parent.subject, a.groupId);
    expect(refused.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    const history = await http(a.parent.subject, 'GET', `/conversations/${a.groupId}/messages`);
    expect(history.status).toBe(200);
    expect(history.json.messages).toEqual([]);
    const view = await closure(a.parent.subject, a.groupId);
    expect(view).toMatchObject({ closed: true, canWrite: false, notice: { ar: NOTICE_AR } });
    // The parent's list row shows no preview and no unread.
    const row = (await http(a.parent.subject, 'GET', '/conversations')).json.conversations.find((c: any) => c.id === a.groupId);
    expect(row.lastMessage).toBeNull();
    expect(row.unreadCount).toBe(0);
    // Staff still read the history.
    expect((await http(a.supervisor.subject, 'GET', `/conversations/${a.groupId}/messages`)).json.messages.length).toBeGreaterThan(0);
  });

  it('pushes: the parent gets the owner\'s text, the teacher "{student} متوقف لحين التجديد"; each once', async () => {
    await effects.applyPackageEvents();
    await effects.applyPackageEvents();
    const parentPush = await notifs(a.parent.id, 'package_closed_parent');
    expect(parentPush).toHaveLength(1);
    const rendered = await g.prisma.$queryRawUnsafe<Array<{ body: string }>>(
      `select body from chat.notification_template where key = 'package_closed_parent' and locale = 'ar'`);
    expect(rendered[0]!.body).toBe(NOTICE_AR);
    const teacherPush = await g.prisma.notification.findMany({ where: { recipientId: a.teacher.id, eventType: 'package_stopped' } });
    expect(teacherPush).toHaveLength(1);
    const tmpl = await g.prisma.$queryRawUnsafe<Array<{ body: string }>>(
      `select body from chat.notification_template where key = 'package_stopped_teacher' and locale = 'ar'`);
    expect(tmpl[0]!.body.replace('{learner}', a.child.name)).toBe(`${a.child.name} متوقف لحين التجديد`);
  });

  it('the teacher reads the group as locked, cannot write, and sees the upcoming lesson as stopped', async () => {
    const next = await http(m.superAdmin.subject, 'POST', '/lessons', { learnerId: a.child.id, ...bookingAt(3) });
    // A new lesson is refused for a locked package; the already-booked ones carry the flag.
    expect(next.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    const view = await closure(a.teacher.subject, a.groupId);
    expect(view).toMatchObject({ closed: true, canWrite: false, notice: { ar: `${a.child.name} متوقف لحين التجديد` } });
    expect((await send(a.teacher.subject, a.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    // A lesson booked before the lock and still to come is "stopped".
    const id = (await g.prisma.lesson.create({
      data: {
        organizationId: orgId, learnerId: a.child.id, teacherId: a.teacher.id, kind: 'regular',
        startsAt: new Date(bookingAt(5).startsAt), endsAt: new Date(bookingAt(5).endsAt), createdBy: m.teachersManager.id, createdByKind: 'staff',
      },
    })).id;
    const list = await http(a.teacher.subject, 'GET', `/lessons?learnerId=${a.child.id}&from=${bookingAt(1).startsAt}&to=${bookingAt(9).startsAt}`);
    expect(list.json.lessons.find((l: any) => l.id === id)).toMatchObject({ packageStopped: true });
  });

  it('LAST report, absent: the absence counts and locks as well', async () => {
    b = family();
    await packageOf(b.child.id, 1);
    const id = await pastLesson(b.child.id);
    expect((await absent(b.teacher.subject, id)).status).toBe(201);
    expect((await send(b.parent.subject, b.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    expect(await closure(b.parent.subject, b.groupId)).toMatchObject({ closed: true });
  });

  it('who may grant exceptional lessons: primary supervisor, backup, department manager, super admin; nobody else', async () => {
    const backup = m.backups.find((x) => x.covers.includes(a.supervisor.id))!;
    const allowed = [a.supervisor, backup, m.operationsManager, m.superAdmin];
    for (const who of allowed) {
      expect((await http(who.subject, 'GET', `/learners/${a.child.id}/subscription`)).json?.packageLock?.canGrantExtraLessons ?? true).toBeTruthy();
      expect(await g.prisma.$queryRawUnsafe<Array<{ ok: boolean }>>(`select chat.can_grant_extra_lessons('${who.id}'::uuid, '${a.child.id}'::uuid) as ok`)).toEqual([{ ok: true }]);
    }
    const other = m.supervisors.find((x) => x.id !== a.supervisor.id && !backup.covers.includes(x.id))!;
    for (const who of [other, m.teachersManager, a.teacher]) {
      const denied = await http(who.subject, 'POST', `/learners/${a.child.id}/extra-lessons`, { lessons: 1, reason: 'QA' });
      expect(denied.status).toBe(403);
    }
    expect((await http(a.parent.subject, 'POST', `/learners/${a.child.id}/extra-lessons`, { lessons: 1, reason: 'QA' })).status).toBe(403);
    // The database refuses on its own too.
    expect(await sqlRefusal(`select chat.grant_extra_lessons($1::uuid, $2::uuid, 1, 'x')`, a.child.id, other.id)).toMatch(/extra lessons are granted/);
  });

  it('a primary supervisor grants 2 exceptional lessons: the group reopens, unpaid; after the 2nd report it locks again', async () => {
    const bad = await http(a.supervisor.subject, 'POST', `/learners/${a.child.id}/extra-lessons`, { lessons: 0, reason: 'QA' });
    expect(bad.status).toBe(400);
    const ok = await http(a.supervisor.subject, 'POST', `/learners/${a.child.id}/extra-lessons`, { lessons: 2, reason: 'QA: parent will pay Friday' });
    expect(ok.status).toBe(201);
    expect(ok.json).toMatchObject({ lessons: 2, lessonsLeft: 2 });
    expect((await send(a.parent.subject, a.groupId)).status).toBe(201);
    expect((await send(a.teacher.subject, a.groupId)).status).toBe(201);
    expect(await closure(a.parent.subject, a.groupId)).toBeNull();
    expect((await http(a.supervisor.subject, 'GET', `/conversations/${a.groupId}`)).json.packageExtras).toMatchObject({ children: [{ lessonsLeft: 2 }] });
    await held(a.teacher.subject, a.child.id); // extra 1
    expect((await send(a.parent.subject, a.groupId)).status).toBe(201); // still open
    await held(a.teacher.subject, a.child.id); // extra 2: the last
    expect((await send(a.parent.subject, a.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    expect((await http(a.parent.subject, 'GET', `/conversations/${a.groupId}/messages`)).json.messages).toEqual([]);
    expect((await send(a.teacher.subject, a.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    await effects.applyPackageEvents();
    // Locked twice in all: two pushes to the parent and to the teacher, one per closing.
    expect(await notifs(a.parent.id, 'package_closed_parent')).toHaveLength(2);
  });

  it('each other role can grant: backup, department manager, super admin', async () => {
    const backup = m.backups.find((x) => x.covers.includes(a.supervisor.id))!;
    for (const who of [backup, m.operationsManager, m.superAdmin]) {
      const r = await http(who.subject, 'POST', `/learners/${a.child.id}/extra-lessons`, { lessons: 1, reason: 'QA' });
      expect(r.status).toBe(201);
      expect((await send(a.parent.subject, a.groupId)).status).toBe(201);
      await held(a.teacher.subject, a.child.id);
      expect((await send(a.parent.subject, a.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    }
  });

  it('a renewal unlocks the group in the same request', async () => {
    expect((await send(b.parent.subject, b.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    const r = await http(m.superAdmin.subject, 'POST', `/learners/${b.child.id}/subscriptions`, {
      lessonsIncluded: 4, planMonths: 1, startsOn: today(), reason: 'QA: renewed',
    });
    expect(r.status).toBe(201);
    expect((await send(b.parent.subject, b.groupId)).status).toBe(201);
    expect(await closure(b.parent.subject, b.groupId)).toBeNull();
  });

  it('the kill switch PACKAGE_LOCK_ENFORCED=false turns the whole lock off', async () => {
    process.env.PACKAGE_LOCK_ENFORCED = 'false';
    try {
      expect((await send(a.parent.subject, a.groupId)).status).toBe(201);
      expect(await closure(a.parent.subject, a.groupId)).toBeNull();
    } finally {
      delete process.env.PACKAGE_LOCK_ENFORCED;
    }
  });

  it('the one-off command: dry run lists only finished packages and writes nothing; --apply locks them', async () => {
    const { listEndedPackages, lockEndedPackages } = await import('../../src/lessons/package-lock-backfill');
    const c = family();
    await packageOf(c.child.id, 3); // running: lessons left -> never listed
    const d = family();
    await packageOf(d.child.id, 1);
    // Finished before the lock existed: the outcome is written without the lock's hook (session_replication_role).
    const id = await pastLesson(d.child.id);
    await g.prisma.$executeRawUnsafe(`alter table chat.lesson disable trigger lesson_refreshes_access`);
    try {
      expect((await report(d.teacher.subject, id)).status).toBe(201);
    } finally {
      await g.prisma.$executeRawUnsafe(`alter table chat.lesson enable trigger lesson_refreshes_access`);
    }
    expect(await send(d.parent.subject, d.groupId).then((r) => r.status)).toBe(201); // not locked yet
    const listed = await listEndedPackages(g.prisma);
    expect(listed.map((x) => x.learnerId)).toContain(d.child.id);
    expect(listed.map((x) => x.learnerId)).not.toContain(c.child.id);
    expect(await send(d.parent.subject, d.groupId).then((r) => r.status)).toBe(201); // the dry run wrote nothing
    expect(await lockEndedPackages(g.prisma, [d.child.id])).toBe(1);
    expect((await send(d.parent.subject, d.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    expect((await listEndedPackages(g.prisma)).map((x) => x.learnerId)).not.toContain(d.child.id);
  });
});
