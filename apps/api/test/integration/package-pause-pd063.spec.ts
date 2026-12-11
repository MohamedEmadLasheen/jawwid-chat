/**
 * PD-63 stage 5 -- a supervisor pauses a child's package for a date range (exams, a teacher's emergency): the lessons in it are not
 * consumed, no report piles up, the group does not close while it lasts, the family sees one line, Core is told. Real HTTP, real logins, the database's own events and the effects worker.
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
import { LifecycleService } from '../../src/lessons/lifecycle.service';
import { FakeStripe } from './fake-stripe';
import { TemplateService } from '@communication/notifications/template.service';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const inheritedEnforced = process.env.SUBSCRIPTION_LOCK_ENFORCED;
const PASSWORD = 'pd63-pause-spec-password-1';
const DOMAIN = 'pd63pause.qa.jawwid.test';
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd63p-%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd63p-${orgId.slice(0, 8)}', 'PD-63 pause QA academy')`,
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd63p-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  if (inheritedEnforced === undefined) delete process.env.SUBSCRIPTION_LOCK_ENFORCED;
  else process.env.SUBSCRIPTION_LOCK_ENFORCED = inheritedEnforced;
});



const events = (learnerId: string) =>
  g.prisma.$queryRawUnsafe<Array<{ kind: string }>>(`select kind from chat.package_event where learner_id = $1::uuid order by at, id`, learnerId);
async function packageOf(childId: string, lessonsIncluded: number) {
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
const cardsOf = (conversationId: string, kind: string) => cards(conversationId, kind);

describe('PD-63 stage 5: pausing a package for a date range', () => {
  let ctx: ReturnType<typeof family>;
  let pauseId: string;
  const lessonIds: string[] = [];

  it('a package with lessons booked ahead: the supervisor pauses it for exams; the lessons in the range are paused, not counted', async () => {
    ctx = family();
    await packageOf(ctx.child.id, 4);
    for (const d of [3, 5, 12]) {
      const r = await http(m.teachersManager.subject, 'POST', '/lessons', { learnerId: ctx.child.id, ...bookingAt(d) });
      expect(r.status).toBe(201);
      lessonIds.push(r.json.id);
    }
    const before = await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId: ctx.child.id } });
    const r = await http(ctx.supervisor.subject, 'POST', `/learners/${ctx.child.id}/suspensions`, {
      kind: 'temporary', reason: 'exams', note: 'final exams', startsOn: today(), returnOn: addDays(today(), 10),
    });
    expect(r.status).toBe(201);
    pauseId = r.json.id;
    const rows = await g.prisma.lesson.findMany({ where: { id: { in: lessonIds } }, orderBy: { startsAt: 'asc' } });
    expect(rows.map((x) => x.outcome)).toEqual(['suspended', 'suspended', null]); // the third is after the return date
    const after = await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId: ctx.child.id } });
    expect(after.balance).toBe(before.balance); // nothing was consumed
    const [{ counts }] = await g.prisma.$queryRawUnsafe<Array<{ counts: boolean }>>(`select chat.lesson_counts(l) as counts from chat.lesson l where l.id = $1::uuid`, lessonIds[0]);
    expect(counts).toBe(false);
  });

  it('the family reads one line in the group; Core is told with the reason; the pause is audited', async () => {
    expect(await cardsOf(ctx.groupId, 'learner_suspended')).toHaveLength(1);
    const out = await g.prisma.$queryRawUnsafe<Array<{ payload: any }>>(
      `select payload from chat.outbox_event where payload->>'suspensionId' = $1 order by id`, pauseId);
    expect(out).toHaveLength(1);
    expect(out[0]!.payload).toMatchObject({ learnerId: ctx.child.id, status: 'paused', returnOn: addDays(today(), 10), reasonCode: 'exams' });
    expect(await g.prisma.auditLog.count({ where: { action: 'learner.paused', entityId: ctx.child.id } })).toBe(1);
  });

  it('the panel shows the pause, and the package window runs the paused days longer', async () => {
    const r = await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}/lesson-panel`);
    const c = r.json.children.find((x: any) => x.learner.id === ctx.child.id);
    expect(c.pause).toMatchObject({ id: pauseId, reasonCode: 'exams', state: 'active', returnOn: addDays(today(), 10) });
    expect(c.package.pausedDays).toBe(10);
    expect(c.package.endsOnWithPauses).toBe(addDays(c.package.endsOn, 10));
    // Nothing waits for a report: the paused lessons are not "waiting".
    expect(c.lessons.filter((x: any) => lessonIds.slice(0, 2).includes(x.id)).map((x: any) => x.state)).toEqual(['paused', 'paused']);
  });

  it('a second pause is refused while one is in force; a parent cannot pause', async () => {
    const again = await http(ctx.supervisor.subject, 'POST', `/learners/${ctx.child.id}/suspensions`, {
      kind: 'temporary', reason: 'travel', startsOn: today(), returnOn: addDays(today(), 3),
    });
    expect(again.status).toBeGreaterThanOrEqual(400);
    const parent = await http(ctx.parent.subject, 'POST', `/learners/${ctx.child.id}/suspensions`, {
      kind: 'temporary', reason: 'travel', startsOn: today(), returnOn: addDays(today(), 3),
    });
    expect(parent.status).toBeGreaterThanOrEqual(400);
  });

  it('the group does not close while the pause lasts, even with no lessons left; it closes when the pause ends', async () => {
    // Use the lessons of the pause's own child: spend the package (4 lessons) so the balance is zero.
    for (let i = 0; i < 4; i++) await held(ctx.teacher.subject, ctx.child.id);
    const [{ c }] = await g.prisma.$queryRawUnsafe<Array<{ c: boolean }>>(`select chat.learner_package_closed($1::uuid) as c`, ctx.child.id);
    expect(c).toBe(false); // paused: not closed
    expect((await send(ctx.parent.subject, ctx.groupId)).status).toBe(201);
    expect((await http(ctx.parent.subject, 'GET', `/conversations/${ctx.groupId}`)).json.packageClosure).toBeNull();
    const panel = await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}/lesson-panel`);
    expect(panel.json.children.find((x: any) => x.learner.id === ctx.child.id).package).toMatchObject({ finished: true, groupClosed: false });
    expect(await cardsOf(ctx.groupId, 'package_closed')).toHaveLength(0);

    // The supervisor ends the pause early: the lessons resume, and the closing -- which still holds -- is recorded in the same request.
    const end = await http(ctx.supervisor.subject, 'POST', `/suspensions/${pauseId}/end`);
    expect(end.status).toBe(201);
    expect(await cardsOf(ctx.groupId, 'learner_resumed')).toHaveLength(1);
    expect(await cardsOf(ctx.groupId, 'package_closed')).toHaveLength(1);
    const refused = await send(ctx.parent.subject, ctx.groupId);
    expect(refused.code).toBe(CommErrorCode.PACKAGE_CLOSED);
    // The days actually paused (today only) are what moves the window: not the ten planned.
    const c2 = (await http(ctx.supervisor.subject, 'GET', `/conversations/${ctx.groupId}/lesson-panel`)).json.children
      .find((x: any) => x.learner.id === ctx.child.id);
    expect(c2.pause).toBeNull();
    expect(c2.package.pausedDays).toBe(0);
  });

  it('a teacher\'s emergency is a reason too, and a pause can be moved', async () => {
    const other = family();
    await packageOf(other.child.id, 3);
    const r = await http(other.supervisor.subject, 'POST', `/learners/${other.child.id}/suspensions`, {
      kind: 'temporary', reason: 'teacher_emergency', startsOn: today(), returnOn: addDays(today(), 4),
    });
    expect(r.status).toBe(201);
    const moved = await http(other.supervisor.subject, 'POST', `/suspensions/${r.json.id}/extend`, { returnOn: addDays(today(), 8) });
    expect(moved.status).toBe(201);
    const c = (await http(other.supervisor.subject, 'GET', `/conversations/${other.groupId}/lesson-panel`)).json.children
      .find((x: any) => x.learner.id === other.child.id);
    expect(c.pause).toMatchObject({ reasonCode: 'teacher_emergency', returnOn: addDays(today(), 8) });
    expect(c.package.pausedDays).toBe(8);
  });

  it('a pause survives a restart and keeps the group open', async () => {
    const other = family();
    await packageOf(other.child.id, 1);
    expect((await http(other.supervisor.subject, 'POST', `/learners/${other.child.id}/suspensions`, {
      kind: 'temporary', reason: 'exams', startsOn: today(), returnOn: addDays(today(), 2),
    })).status).toBe(201);
    await held(other.teacher.subject, other.child.id); // the one lesson is spent: zero left, but paused
    await restart();
    await app.get(LifecycleService).sweep();
    await effects.sweep();
    expect((await send(other.parent.subject, other.groupId)).status).toBe(201);
    expect(await cardsOf(other.groupId, 'package_closed')).toHaveLength(0);
    expect((await events(other.child.id)).map((e) => e.kind)).not.toContain('closed');
  });
});
