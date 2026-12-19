/**
 * PD-72 -- the renewal reminder: ONE notice to the parents when a child's package has exactly 2 lessons left, once per
 * package; a renewal (a new package) fires again; quiet hours defer it; the one-off catch-up reaches packages already at
 * 2 or fewer exactly once. Real HTTP, real logins, the database's own events and the effects worker. The payment lock is OFF
 * throughout (the reminder does not depend on it). Synthetic people only.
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
const PASSWORD = 'pd72-two-spec-password-1';
const DOMAIN = 'pd72two.qa.jawwid.test';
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
  // The reminder is not a payment lock: everything here runs with the lock OFF.
  process.env.SUBSCRIPTION_LOCK_ENFORCED = 'false';
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72t-%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd72t-${orgId.slice(0, 8)}', 'PD-72 two-left QA academy')`,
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72t-%'`);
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


const items = (learnerId: string) =>
  g.prisma.$queryRawUnsafe<Array<{ event_type: string; recipient_id: string; locale: string; variables: any; template_key: string; push_state: string; category: string }>>(
    `select event_type, recipient_id::text, locale, variables, template_key, push_state, category from chat.notification_item
      where event_type in ('renewal_two_left','renewal_low') and refs->>'learnerId' = $1 order by created_at`, learnerId);
const deliveries = (familyId: string) =>
  g.prisma.notification.findMany({ where: { familyId, eventType: { in: ['renewal_two_left', 'renewal_low'] } }, orderBy: { createdAt: 'asc' } });
const twoLeft = async (learnerId: string) =>
  (await events(learnerId)).filter((e) => e.kind === 'two_left');
async function parentsOf(familyId: string) {
  return g.prisma.contact.findMany({ where: { familyId, isActive: true }, select: { id: true } });
}

describe('PD-72: renewal reminder at exactly 2 lessons left', () => {
  let ctx: ReturnType<typeof family>;

  it('3 -> 2: ONE reminder per active parent, the owner text, in the family language, push + Center, lock OFF', async () => {
    ctx = family();
    await packageOf(ctx.child.id, 3);
    await held(ctx.teacher.subject, ctx.child.id);
    expect(await twoLeft(ctx.child.id)).toHaveLength(1);
    await effects.sweep();
    await effects.applyPackageEvents();
    const parents = await parentsOf(ctx.f.id);
    expect(parents.length).toBeGreaterThan(0);
    const rows = await items(ctx.child.id);
    expect(rows).toHaveLength(parents.length);
    for (const r of rows) {
      expect(r.event_type).toBe('renewal_two_left');
      expect(r.category).toBe('payment');
      expect(r.template_key).toBe('inbox.renewal_two_left');
      expect(r.variables.child).toBe(ctx.child.name);
      expect(r.push_state).toBe('scheduled');
    }
    const lang = rows[0]!.locale;
    const tpl = await g.prisma.$queryRawUnsafe<Array<{ body: string }>>(
      `select body from chat.notification_template where key = 'inbox.renewal_two_left' and locale = $1`, lang);
    expect(tpl[0]!.body).toBe(lang === 'ar'
      ? 'باقي حصتين في باقة {child} مع جَوِّد. تواصل مع المشرفة لتجديد الباقة.'
      : '{child} has 2 lessons left in their Jawwid package. Contact the supervisor to renew.');
    expect((await deliveries(ctx.f.id)).length).toBe(parents.length);
    // Never the supervisor or the teacher; never marketing.
    expect(rows.every((r) => parents.some((p) => p.id === r.recipient_id))).toBe(true);
  });

  it('applying again, sweeping again and a restart send nothing more', async () => {
    const before = (await items(ctx.child.id)).length;
    await effects.applyPackageEvents();
    await effects.sweep();
    await restart();
    await effects.sweep();
    expect((await items(ctx.child.id)).length).toBe(before);
    expect(await twoLeft(ctx.child.id)).toHaveLength(1);
  });

  it('2 -> 1: no second reminder (the last-lesson notice is separate and unchanged)', async () => {
    const before = (await items(ctx.child.id)).length;
    await held(ctx.teacher.subject, ctx.child.id);
    await effects.sweep();
    expect((await events(ctx.child.id)).map((e) => e.kind)).toEqual(['two_left', 'last_lesson']);
    expect((await items(ctx.child.id)).length).toBe(before);
  });

  it('a new package (renewal) fires again at its own 2 lessons left, once', async () => {
    await packageOf(ctx.child.id, 4); // balance 1 + 4 = 5, a new standing package
    await effects.sweep();
    expect(await twoLeft(ctx.child.id)).toHaveLength(1);
    await held(ctx.teacher.subject, ctx.child.id); // 4
    await held(ctx.teacher.subject, ctx.child.id); // 3
    expect(await twoLeft(ctx.child.id)).toHaveLength(1);
    await held(ctx.teacher.subject, ctx.child.id); // 2
    const ev = await twoLeft(ctx.child.id);
    expect(ev).toHaveLength(2);
    expect(new Set(ev.map((e) => e.subscription_id)).size).toBe(2);
    await effects.sweep();
    await effects.applyPackageEvents();
    const parents = await parentsOf(ctx.f.id);
    expect((await items(ctx.child.id)).length).toBe(parents.length * 2);
  });

  it('quiet hours defer the push (never drop it): the Center entry is there, the push waits for the end of the window', async () => {
    const c = family();
    await packageOf(c.child.id, 3);
    const parents = await parentsOf(c.f.id);
    const nowMin = (() => { const d = new Date(); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
    for (const p of parents) {
      await g.prisma.$executeRawUnsafe(
        `insert into chat.quiet_hours (actor_id, timezone, start_minute, end_minute, enabled) values ($1::uuid, 'UTC', $2, $3, true)
         on conflict (actor_id) do update set timezone = 'UTC', start_minute = $2, end_minute = $3, enabled = true`,
        p.id, (nowMin + 1440 - 60) % 1440, (nowMin + 120) % 1440);
    }
    const t0 = Date.now();
    await held(c.teacher.subject, c.child.id);
    await effects.sweep();
    await effects.applyPackageEvents();
    expect((await items(c.child.id)).length).toBe(parents.length);
    const d = await deliveries(c.f.id);
    expect(d.length).toBe(parents.length);
    for (const row of d) {
      expect(row.status).toBe('scheduled');
      expect(row.scheduledAt.getTime()).toBeGreaterThan(t0 + 100 * 60_000); // after the window ends (~2 h from now)
      expect(row.scheduledAt.getTime()).toBeLessThan(t0 + 130 * 60_000);
    }
  });

  it('catch-up: packages already at 2 or fewer get ONE notice each (2: the owner text; 1 and 0: "almost used up"); 5 left gets none; a second run adds none', async () => {
    const catchUp = readFileSync(join(__dirname, '../../../../supabase/migrations/20261215150000_chat_package_two_left.sql'), 'utf8')
      .match(/-- Catch-up[\s\S]*?(insert into chat\.package_event[\s\S]*?on conflict do nothing;)\n\ndo \$assert\$/)![1]!;
    const cases = [
      { c: family(), included: 4, done: 2, left: 2 },
      { c: family(), included: 4, done: 3, left: 1 },
      { c: family(), included: 3, done: 3, left: 0 },
      { c: family(), included: 6, done: 1, left: 5 },
    ];
    for (const x of cases) {
      await packageOf(x.c.child.id, x.included);
      for (let i = 0; i < x.done; i++) await held(x.c.teacher.subject, x.c.child.id);
    }
    // As if the live trigger had not been there: only the catch-up decides.
    const ids = cases.map((x) => x.c.child.id);
    await g.prisma.$executeRawUnsafe(`delete from chat.package_event where learner_id = any($1::uuid[]) and kind = 'two_left'`, ids);
    await g.prisma.$executeRawUnsafe(`delete from chat.notification_item where event_type in ('renewal_two_left','renewal_low') and refs->>'learnerId' = any($1::text[])`, ids);
    await g.prisma.$executeRawUnsafe(catchUp);
    for (const x of cases) {
      const ev = await twoLeft(x.c.child.id);
      expect(ev).toHaveLength(x.left <= 2 ? 1 : 0);
    }
    const second = await g.prisma.$executeRawUnsafe(catchUp);
    expect(second).toBe(0); // idempotent: once per package
    await effects.sweep();
    await effects.applyPackageEvents();
    for (const x of cases) {
      const rows = await items(x.c.child.id);
      const parents = await parentsOf(x.c.f.id);
      if (x.left > 2) { expect(rows).toHaveLength(0); continue; }
      expect(rows).toHaveLength(parents.length);
      expect(rows.every((r) => r.event_type === (x.left === 2 ? 'renewal_two_left' : 'renewal_low'))).toBe(true);
    }
    // Delivering again (a second sweep, a restart) never repeats.
    const total = async () => (await Promise.all(ids.map((id) => items(id)))).flat().length;
    const n = await total();
    await restart();
    await effects.sweep();
    await effects.applyPackageEvents();
    expect(await total()).toBe(n);
  });
});
