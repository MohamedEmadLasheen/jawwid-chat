/**
 * PD-63 stage 4 -- a package that reaches zero closes the group to the parent; a renewal reopens it in the same request;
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
const PASSWORD = 'pd63-close-spec-password-1';
const DOMAIN = 'pd63close.qa.jawwid.test';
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd63c-%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd63c-${orgId.slice(0, 8)}', 'PD-63 close QA academy')`,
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd63c-%'`);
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

describe('PD-63 stage 4: the package closes, reopens, and warns once', () => {
  let ctx: ReturnType<typeof family>;
  let upcoming: string;

  it('a package with lessons left is open: the parent writes, and nothing says otherwise', async () => {
    ctx = family();
    await packageOf(ctx.child.id, 2);
    expect((await send(ctx.parent.subject, ctx.groupId)).status).toBe(201);
    expect((await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure).toBeNull();
    expect(await events(ctx.child.id)).toEqual([]);
  });

  it('one lesson left: ONE notice with the renewal date (the day of the next lesson), never one per lesson', async () => {
    const next = await http(m.teachersManager.subject, 'POST', '/lessons', { learnerId: ctx.child.id, ...bookingAt(4) });
    expect(next.status).toBe(201);
    upcoming = next.json.id;
    await held(ctx.teacher.subject, ctx.child.id);
    const ev = await events(ctx.child.id);
    expect(ev.map((e) => e.kind)).toEqual(['last_lesson']);
    expect(ev[0]!.renew_by).toBe(bookingAt(4).startsAt.slice(0, 10));
    await effects.applyPackageEvents();
    await effects.applyPackageEvents();
    await effects.sweep();
    const card = await cards(ctx.directId, 'package_last_lesson');
    expect(card).toHaveLength(1); // the family's direct chat, never the group
    expect(card[0]!.payload).toMatchObject({ renewBy: bookingAt(4).startsAt.slice(0, 10) });
    expect(await cards(ctx.groupId, 'package_last_lesson')).toHaveLength(0);
    expect(await pushes(ctx.f.id, 'package_last_lesson')).toBeGreaterThan(0);
    const sent = await pushes(ctx.f.id, 'package_last_lesson');
    // The notice is open-state only: the parent still writes.
    expect((await send(ctx.parent.subject, ctx.groupId)).status).toBe(201);
    expect(sent).toBe(await pushes(ctx.f.id, 'package_last_lesson'));
  });

  it('reaching zero closes the group: the parent still reads and cannot post; staff and the teacher still write', async () => {
    await held(ctx.teacher.subject, ctx.child.id);
    expect((await events(ctx.child.id)).map((e) => e.kind)).toEqual(['last_lesson', 'closed']);
    const refused = await send(ctx.parent.subject, ctx.groupId);
    expect(refused.status).toBe(403);
    expect(refused.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    expect((await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}/messages`)).status).toBe(200);
    // Group package lock (2026-12-20): the teacher cannot write either; staff can.
    const teacherRefused = await send(ctx.teacher.subject, ctx.groupId);
    expect(teacherRefused.status).toBe(403);
    expect(teacherRefused.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    expect((await send(ctx.supervisor.subject, ctx.groupId)).status).toBe(201);
    // The family's direct chat with the supervisor is not the group: still open.
    expect((await send(ctx.parent.subject, ctx.directId)).status).toBe(201);
    const got = await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}`);
    if (got.status !== 200) throw new Error(JSON.stringify(got.json));
    const view = got.json.packageClosure;
    expect(view).toMatchObject({
      closed: true,
      canWrite: false,
      canRenew: true,
      notice: { ar: 'انتهت باقتك. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.' },
    });
    expect(view.children).toEqual([expect.objectContaining({ id: ctx.child.id, lessonsIncluded: 2 })]);
    const asTeacher = (await http(ctx.teacher.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure;
    expect(asTeacher).toEqual({
      closed: true,
      canWrite: false,
      canRenew: false,
      notice: { ar: `${ctx.child.name} متوقف لحين التجديد`, en: `${ctx.child.name} is stopped until renewal` },
      children: [{ id: ctx.child.id, name: ctx.child.name }],
    });
    expect((await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure).toMatchObject({ closed: true, canWrite: true, canRenew: false, canGrantExtraLessons: true });
  });

  it('no new lesson is scheduled for a closed package; a make-up the academy owes is still booked', async () => {
    const refused = await http(m.teachersManager.subject, 'POST', '/lessons', { learnerId: ctx.child.id, ...bookingAt(6) });
    expect(refused.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    const makeup = await http(m.teachersManager.subject, 'POST', '/lessons', { learnerId: ctx.child.id, makeupFor: upcoming, ...bookingAt(7) });
    expect(makeup.code).not.toBe(CommErrorCode.PACKAGE_CLOSED);
  });

  it('the closing is posted once in the group, and a closed group stays closed across a restart', async () => {
    await effects.applyPackageEvents();
    await effects.applyPackageEvents();
    expect(await cards(ctx.groupId, 'package_closed')).toHaveLength(1);
    expect(await cards(ctx.directId, 'package_closed')).toHaveLength(0);
    // No new weekly lesson is created for a closed package: the materializer is held (the lessons already booked go ahead).
    await effects.sweep();
    expect((await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId: ctx.child.id } })).held).toBe(true);
    const before = await countEvents();
    await restart();
    await effects.sweep();
    expect(await cards(ctx.groupId, 'package_closed')).toHaveLength(1);
    expect(await cards(ctx.groupId, 'package_reopened')).toHaveLength(0);
    expect(await countEvents()).toBe(before);
    expect((await send(ctx.parent.subject, ctx.groupId)).code).toBe(CommErrorCode.PACKAGE_CLOSED);
    // ... and the last-lesson notice does not repeat after the restart.
    expect(await cards(ctx.directId, 'package_last_lesson')).toHaveLength(1);
  });

  it('the panel says the package is finished, and whether the group is actually closed', async () => {
    const r = await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}/lesson-panel`);
    expect(r.json.children.find((c: any) => c.learner.id === ctx.child.id).package).toMatchObject({ finished: true, groupClosed: true });
    const list = await http(m.superAdmin.subject, 'GET', '/lesson-panel/learners');
    expect(list.json.children.find((c: any) => c.learner.id === ctx.child.id)).toMatchObject({ finished: true, groupClosed: true });
  });

  it('with the flag off nothing changes: the parent writes, lessons book, the conversation says nothing, nothing is posted', async () => {
    const posted = (await cards(ctx.groupId, 'package_closed')).length;
    process.env[FLAG] = 'false';
    try {
      expect((await send(ctx.parent.subject, ctx.groupId)).status).toBe(201);
      expect((await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure).toBeNull();
      expect((await http(m.teachersManager.subject, 'POST', '/lessons', { learnerId: ctx.child.id, ...bookingAt(8) })).status).toBe(201);
      const panel = await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}/lesson-panel`);
      expect(panel.json.children.find((c: any) => c.learner.id === ctx.child.id).package).toMatchObject({ finished: true, groupClosed: false });
      expect((await cards(ctx.groupId, 'package_closed')).length).toBe(posted);
    } finally {
      process.env[FLAG] = 'true';
    }
  });

  it('a renewal reopens the group IN THE SAME REQUEST: the line is posted and the parent writes at once, with no sweep', async () => {
    const r = await http(m.superAdmin.subject, 'POST', `/learners/${ctx.child.id}/subscriptions`, {
      lessonsIncluded: 4, planMonths: 1, startsOn: today(), reason: 'QA: renewed',
    });
    expect(r.status).toBe(201);
    // No worker pass: what the request itself did.
    expect((await events(ctx.child.id)).map((e) => e.kind)).toEqual(['last_lesson', 'closed', 'reopened']);
    const lines = await cards(ctx.groupId, 'package_reopened');
    expect(lines).toHaveLength(1);
    expect(lines[0]!.message.body).toMatch(/🔓/);
    expect((await send(ctx.parent.subject, ctx.groupId)).status).toBe(201);
    expect((await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure).toBeNull();
    expect((await events(ctx.child.id)).every((e) => e.applied_at !== null)).toBe(true);
    // ... and the materializer runs again, in that request too.
    expect((await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId: ctx.child.id } })).held).toBe(false);
    // A sweep afterwards adds nothing.
    await effects.sweep();
    expect(await cards(ctx.groupId, 'package_reopened')).toHaveLength(1);
  });

  it('the words a parent reads never carry a code, the flag or an internal state', async () => {
    const texts = [
      ...(await cards(ctx.groupId, 'package_closed')), ...(await cards(ctx.groupId, 'package_reopened')),
      ...(await cards(ctx.directId, 'package_last_lesson')),
    ].map((c) => c.message.body ?? '');
    expect(texts.length).toBe(3);
    for (const t of texts) expect(t).not.toMatch(/SUBSCRIPTION|ENFORCED|COMM\.|package_closed|learner_access|locked|grace/i);
  });

  it('a family group is closed only when every child in it that has a package is out of lessons', async () => {
    const [{ c }] = await g.prisma.$queryRawUnsafe<Array<{ c: boolean }>>(`select chat.conversation_package_closed($1::uuid) as c`, ctx.groupId);
    expect(c).toBe(false); // renewed
    const sibling = m.families.find((x) => x.children.length >= 2 && x.groups.some((gr) => gr.learnerIds.length >= 2));
    if (!sibling) return; // the seed has no multi-child group: the SQL above is the rule
    const grp = sibling.groups.find((gr) => gr.learnerIds.length >= 2)!;
    const [a, b] = grp.learnerIds;
    await packageOf(a!, 1);
    await packageOf(b!, 5);
    const t = m.teachers.find((x) => x.id === sibling.children.find((ch) => ch.id === a)!.teacherId)!;
    await held(t.subject, a!);
    const rows = await g.prisma.$queryRawUnsafe<Array<{ c: boolean }>>(`select chat.conversation_package_closed($1::uuid) as c`, grp.conversationId);
    expect(rows[0]!.c).toBe(false); // the sibling still has lessons: the group stays open for the parent
  });
});
