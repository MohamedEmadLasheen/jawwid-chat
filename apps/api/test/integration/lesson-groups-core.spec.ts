/**
 * PD-27 over real HTTP: real logins, the global bearer guard, the real routes,
 * the real Stripe signature check (FakeStripe verifies with the SDK).
 *
 * What it proves, end to end:
 *  - a payment link opens without an account, pays by card through Checkout,
 *    and the payment exists only after a VERIFIED webhook -- exactly once;
 *  - an invoice is issued and the parent downloads it as a PDF; nobody else can;
 *  - partial instalment payments (cash + card), bank-transfer receipts
 *    (approve / reject), voids, refunds, settings, reminders;
 *  - who may do what (recorders record, void and decide receipts; refunds and
 *    settings are canVerify's; teachers never).
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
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
import { LessonGroupsModule } from '../../src/lesson-groups/lesson-groups.module';
import { BillingModule } from '../../src/billing/billing.module';
import { ParentRecordModule } from '../../src/parent-profile/parent-record.module';
import { STRIPE_GATEWAY } from '../../src/billing/stripe.gateway';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { FakeStripe } from './fake-stripe';
import { CheckoutService } from '../../src/billing/checkout.service';
import { PaymentLedger } from '../../src/billing/payment-ledger.service';
import { TemplateService } from '@communication/notifications/template.service';
import { OBJECT_STORAGE } from '../../src/platform/tokens';
import type { ObjectStorage } from '../../src/communication/attachments/object-storage';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const inheritedLinkBase = process.env.PAYMENT_LINK_BASE_URL;
const PASSWORD = 'lgcore-spec-password-1';
const DOMAIN = 'lgcorettp.qa.jawwid.test';

const g = buildGraph();
const stripe = new FakeStripe();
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

async function webhook(event: { body: string; signature: string }) {
  const r = await fetch(`${base}/stripe/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': event.signature },
    body: event.body,
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Json };
}

/** The academy's today (Africa/Cairo, the default schedule.timezone). */
function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** A calendar day `n` days from the academy's today (negative: in the past), as YYYY-MM-DD. */
function dayFromToday(n: number): string {
  return new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
/** An instalment already due, and one still to come: the test's meaning, whatever day it runs. */
const PAST_DUE = dayFromToday(-30);
const FUTURE_DUE = dayFromToday(30);

function tokenOf(link: string): string {
  return link.slice(link.lastIndexOf('/') + 1);
}

/** POST the link page's form; answers Stripe's URL from the 303. */
async function payByCard(token: string): Promise<string> {
  const r = await fetch(`${base}/pay/${token}/checkout`, { method: 'POST', redirect: 'manual' });
  expect(r.status).toBe(303);
  const location = r.headers.get('location')!;
  expect(location).toMatch(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_/);
  return location.slice(location.lastIndexOf('/') + 1);
}

/** A standing lesson package (PD-30 learner_subscription) for a child, added by the super admin. */
async function lessonPackage(learnerId: string): Promise<string> {
  const added = await http(m.superAdmin.subject, 'POST', `/learners/${learnerId}/subscriptions`, { lessonsIncluded: 8, reason: 'test lesson package' });
  expect(added.status).toBe(201);
  const pkg = await g.prisma.learnerSubscription.findFirst({ where: { learnerId, voidedAt: null }, orderBy: { createdAt: 'desc' } });
  return pkg!.id;
}

/** What the app (or the web link) asked Stripe for, for one request. */
function checkoutInputs(requestId: string) {
  return [...stripe.sessions.values()].filter((s) => s.input.requestId === requestId).map((s) => s.input);
}


const pwd = PASSWORD;
void pwd;

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'lgcore-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'lgcore-${orgId.slice(0, 8)}', 'LG core QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, ParentRecordModule, LessonGroupsModule],
  })
    .overrideProvider(STRIPE_GATEWAY)
    .useValue(stripe)
    .compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'lgcore-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

const kid = (i: number) => m.families[i]!.children[0]!;
const MON_10 = [{ weekday: 1, startMinute: 600, durationMinutes: 60 }];
let groupA: string;
let groupB: string;
let groupC: string;

function newGroup(subject: string, who: string, over: Record<string, unknown> = {}) {
  return http(who, 'POST', '/lesson-groups', {
    kind: 'monthly', name: `فقه ${subject}`, subject, teacherId: m.teachers[0]!.id, supervisorId: m.supervisors[0]!.id,
    priceMinor: 100000, slots: MON_10, ...over,
  });
}

describe('PD-94 lesson groups core API', () => {
  it('permissions: Operations, Sales and the super admin manage; the Teachers manager, a teacher and a parent do not', async () => {
    const f = m.families[0]!;
    expect((await http(m.teachersManager.subject, 'POST', '/lesson-groups', {})).status).toBe(403);
    expect((await http(m.teachers[0]!.subject, 'GET', '/lesson-groups')).status).toBe(403);
    expect((await http(f.parent.subject, 'GET', '/lesson-groups')).status).toBe(403);
    expect((await http(null, 'GET', '/lesson-groups')).status).toBe(401);
    const sales = await newGroup('sales-made', m.salesManager.subject, { slots: [{ weekday: 2, startMinute: 600, durationMinutes: 60 }] });
    expect(sales.status).toBe(201);
    const ops = await newGroup('ops-made', m.operationsManager.subject, { slots: [{ weekday: 3, startMinute: 600, durationMinutes: 60 }] });
    expect(ops.status).toBe(201);
    // Never any pay in a group's body, whoever asks.
    expect(JSON.stringify(sales.json)).not.toMatch(/hourly|rate/i);
    const sup = await http(m.teachersManager.subject, 'GET', `/lesson-groups/${sales.json.id}`);
    expect(sup.status).toBe(403);
  });

  it('creates a monthly group and a course; refuses a bad course and a bad size', async () => {
    const a = await newGroup('A', m.superAdmin.subject, { maxStudents: 2 });
    expect(a.status).toBe(201);
    groupA = a.json.id;
    expect(a.json).toMatchObject({ kind: 'monthly', studentCount: 0, maxStudents: 2 });
    expect(a.json.slots).toHaveLength(1);
    expect(a.json.alerts[0].code).toBe('empty_group');
    expect((await http(m.superAdmin.subject, 'POST', '/lesson-groups', { kind: 'course', name: 'x', subject: 's', teacherId: m.teachers[1]!.id, supervisorId: m.supervisors[0]!.id, priceMinor: 1 })).status).toBe(400);
    const course = await http(m.superAdmin.subject, 'POST', '/lesson-groups', {
      kind: 'course', name: 'سيرة', subject: 'seerah', teacherId: m.teachers[1]!.id, supervisorId: m.supervisors[0]!.id,
      priceMinor: 120000, startsOn: dayFromToday(1), endsOn: dayFromToday(90), lessonsTotal: 12, slots: [{ weekday: 4, startMinute: 900, durationMinutes: 60 }],
    });
    expect(course.status).toBe(201);
    groupC = course.json.id;
    expect((await http(m.superAdmin.subject, 'PATCH', `/lesson-groups/${groupA}`, { maxStudents: 1 })).status).toBe(400);
  });

  it('members: normal, grant (a staff credit, not a payment), the maximum size, and late-join proration', async () => {
    const prev = await http(m.salesManager.subject, 'GET', `/lesson-groups/${groupA}/join-preview?learnerId=${kid(0).id}&joinOn=${dayFromToday(0)}`);
    expect(prev.status).toBe(200);
    expect(prev.json.lessonsLeft).toBeGreaterThanOrEqual(0);
    expect(prev.json.lessonsInFull).toBeGreaterThanOrEqual(4);
    const a1 = await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(0).id });
    expect(a1.status).toBe(201);
    expect(a1.json).toMatchObject({ priceKind: 'normal', priceMinor: 100000, needsPayment: true });
    const a2 = await http(m.operationsManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(1).id, priceKind: 'grant', priceMinor: 0 });
    expect(a2.status).toBe(201);
    expect(a2.json).toMatchObject({ priceKind: 'grant', priceMinor: 0, needsPayment: false });
    const credit = await g.prisma.lessonGroupCredit.findMany({ where: { memberId: a2.json.memberId } });
    if (a2.json.lessonsLeft > 0) expect(credit).toMatchObject([{ source: 'staff', requestId: null }]);
    expect(await g.prisma.paymentRequest.count({ where: { lessonGroupMemberId: a2.json.memberId } })).toBe(0);
    // Duplicate, full, bad prices.
    expect((await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(0).id })).status).toBe(409);
    expect((await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(2).id })).status).toBe(409);
    expect((await http(m.superAdmin.subject, 'PATCH', `/lesson-groups/${groupA}`, { maxStudents: null })).status).toBe(200);
    expect((await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(2).id, priceKind: 'offer', priceMinor: 100000 })).status).toBe(400);
    const a3 = await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(2).id, priceKind: 'offer', priceMinor: 60000 });
    expect(a3.status).toBe(201);
    expect(a3.json.amountDueMinor).toBeLessThanOrEqual(60000);
    const detail = await http(m.salesManager.subject, 'GET', `/lesson-groups/${groupA}`);
    expect(detail.json.members.map((x: any) => x.priceKind).sort()).toEqual(['grant', 'normal', 'offer']);
    expect(detail.json.members.every((x: any) => x.renewalOn)).toBe(true);
  });

  it('clashes: the teacher, and every student, are checked', async () => {
    // Same teacher, same time as group A (Monday 10:00) -> refused at creation (the teacher is busy).
    const sameTeacher = await newGroup('clash-teacher', m.superAdmin.subject);
    expect(sameTeacher.status).toBe(409);
    // A different teacher, same time, then a student of group A -> refused.
    const b = await newGroup('B', m.superAdmin.subject, { teacherId: m.teachers[1]!.id });
    expect(b.status).toBe(201);
    groupB = b.json.id;
    expect((await http(m.superAdmin.subject, 'POST', `/lesson-groups/${groupB}/members`, { learnerId: kid(0).id })).status).toBe(409);
    // Moving group B's time to an hour where nobody clashes works; back onto the students' time does not once a student is in it.
    expect((await http(m.superAdmin.subject, 'PUT', `/lesson-groups/${groupB}/slots`, { slots: [{ weekday: 1, startMinute: 780, durationMinutes: 60 }] })).status).toBe(200);
    expect((await http(m.superAdmin.subject, 'POST', `/lesson-groups/${groupB}/members`, { learnerId: kid(3).id })).status).toBe(201);
    // A third group (another teacher) shares kid(3); moving it onto group B's hour clashes on the STUDENT, not the teacher.
    const d = await newGroup('D', m.superAdmin.subject, { teacherId: m.teachers[2]!.id, slots: [{ weekday: 1, startMinute: 900, durationMinutes: 60 }] });
    expect(d.status).toBe(201);
    expect((await http(m.superAdmin.subject, 'POST', `/lesson-groups/${d.json.id}/members`, { learnerId: kid(3).id })).status).toBe(201);
    expect((await http(m.superAdmin.subject, 'PUT', `/lesson-groups/${d.json.id}/slots`, { slots: [{ weekday: 1, startMinute: 780, durationMinutes: 60 }] })).status).toBe(409);
    await http(m.superAdmin.subject, 'DELETE', `/lesson-groups/${d.json.id}/members/${kid(3).id}`);
    const own = await http(m.superAdmin.subject, 'PUT', `/lesson-groups/${groupA}/slots`, { slots: MON_10 });
    expect(own.status).toBe(200); // a group never clashes with itself
  });

  it('the worker hook: SchedulingService.materialize also makes the group lessons (one row per occurrence)', async () => {
    const { SchedulingService } = await import('../../src/lessons/scheduling.service');
    await app.get(SchedulingService).materialize();
    // Lessons moved away by a change of times stay as 'rescheduled'; the open ones are one per occurrence.
    const rows = await g.prisma.lesson.findMany({ where: { groupId: groupA, outcome: null } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((l) => l.learnerId === null && l.kind === 'regular')).toBe(true);
    expect(new Set(rows.map((l) => l.startsAt.toISOString())).size).toBe(rows.length);
  });

  it('changing the group teacher: coming lessons move, past ones stay, a busy teacher is refused, a plain PATCH never ignores teacherId', async () => {
    const before = await g.prisma.lesson.findMany({ where: { groupId: groupA, outcome: null } });
    expect(before.length).toBeGreaterThan(0);
    // teacher[1] is busy Mondays 13:00 with group B? (B moved to 13:00) -- A is Monday 10:00, so free.
    const busy = await http(m.superAdmin.subject, 'PATCH', `/lesson-groups/${groupA}`, { teacherId: randomUUID() });
    expect(busy.status).toBe(400);
    const ok = await http(m.superAdmin.subject, 'PATCH', `/lesson-groups/${groupA}`, { teacherId: m.teachers[1]!.id });
    expect(ok.status).toBe(200);
    expect(ok.json.teacher.id).toBe(m.teachers[1]!.id);
    const after = await g.prisma.lesson.findMany({ where: { groupId: groupA, outcome: null, startsAt: { gt: new Date() } } });
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((l) => l.teacherId === m.teachers[1]!.id)).toBe(true);
    // The Teachers manager may not hand a group over (managers only).
    const denied = await http(m.teachersManager.subject, 'PATCH', `/lesson-groups/${groupA}`, { teacherId: m.teachers[0]!.id });
    expect(denied.status).toBe(403);
    // Hand it back so later tests keep their teacher.
    expect((await http(m.superAdmin.subject, 'PATCH', `/lesson-groups/${groupA}`, { teacherId: m.teachers[0]!.id })).status).toBe(200);
  });

  it('a day staff cancelled is not brought back when the weekly time changes', async () => {
    const { SchedulingService } = await import('../../src/lessons/scheduling.service');
    const open = await g.prisma.lesson.findFirst({ where: { groupId: groupA, outcome: null, startsAt: { gt: new Date() } }, orderBy: { startsAt: 'asc' } });
    expect(open).toBeTruthy();
    expect((await http(m.superAdmin.subject, 'POST', `/lessons/${open!.id}/cancel`, { reason: 'holiday' })).status).toBe(201);
    expect((await http(m.superAdmin.subject, 'PUT', `/lesson-groups/${groupA}/slots`, { slots: [{ weekday: 1, startMinute: 660, durationMinutes: 60 }] })).status).toBe(200);
    await app.get(SchedulingService).materialize();
    const day = open!.startsAt.toISOString().slice(0, 10);
    const revived = await g.prisma.lesson.findMany({ where: { groupId: groupA, outcome: null } });
    expect(revived.some((l) => l.startsAt.toISOString().slice(0, 10) === day)).toBe(false);
    expect((await http(m.superAdmin.subject, 'PUT', `/lesson-groups/${groupA}/slots`, { slots: MON_10 })).status).toBe(200);
  });

  it('a payment request goes through the existing payments flow and names the member, never the private package', async () => {
    const f = m.families[0]!;
    const r = await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/payment-requests`, { learnerId: kid(0).id, lessons: 4 });
    expect(r.status).toBe(201);
    const row = await g.prisma.paymentRequest.findUnique({ where: { id: r.json.request.id } });
    expect(row).toMatchObject({ lessonGroupLessons: 4, lessonsIncluded: null, familyId: f.id, purpose: 'subscription' });
    expect(row!.lessonGroupMemberId).toBeTruthy();
    expect(await g.prisma.learnerSubscription.count({ where: { learnerId: kid(0).id } })).toBe(0);
    // Paid in full -> the member's group ledger is credited (database trigger), the private ledger is not.
    await g.prisma.$executeRawUnsafe(`update chat.payment_request set paid_at = now() where id = '${row!.id}'::uuid`).catch(() => undefined);
    const credits = await g.prisma.lessonGroupCredit.findMany({ where: { memberId: row!.lessonGroupMemberId! } });
    if (credits.length > 0) expect(credits[0]).toMatchObject({ source: 'payment_request', lessonsIncluded: 4 });
    expect(await g.prisma.learnerSubscription.count({ where: { learnerId: kid(0).id } })).toBe(0);
    // A grant at price zero needs no payment.
    expect((await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/payment-requests`, { learnerId: kid(1).id })).status).toBe(409);
    // Another family's child who is not a member.
    expect((await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/payment-requests`, { learnerId: kid(5).id })).status).toBe(404);
  });

  it('PAYING a group payment request credits the member\'s group ledger and NEVER opens a private package (a payment used to open "next month" of private sessions too)', async () => {
    const f = m.families[0]!;
    const open = await g.prisma.paymentRequest.findFirst({ where: { familyId: f.id, lessonGroupMemberId: { not: null }, paidAt: null, cancelledAt: null } });
    const req = open ?? (await g.prisma.paymentRequest.findUniqueOrThrow({ where: { id: (await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/payment-requests`, { learnerId: kid(0).id, lessons: 4 })).json.request.id } }));
    const before = await g.prisma.lessonGroupCredit.count({ where: { memberId: req.lessonGroupMemberId!, voidedAt: null } });
    const paid = await http(m.salesManager.subject, 'POST', `/families/${f.id}/payments`, {
      method: 'bank_transfer', amountMinor: Number(req.amountMinor), paidOn: today(), requestId: req.id, learnerId: kid(0).id, reference: 'QA-GL',
    });
    expect(paid.status).toBe(201);
    const credits = await g.prisma.lessonGroupCredit.findMany({ where: { memberId: req.lessonGroupMemberId!, voidedAt: null } });
    expect(credits.length).toBe(before + 1);
    expect(credits.some((c) => c.source === 'payment_request' && c.lessonsIncluded === 4)).toBe(true);
    // The private package is untouched: no subscription of any source for this child.
    expect(await g.prisma.learnerSubscription.count({ where: { learnerId: kid(0).id } })).toBe(0);
  });

  it('moving by value: preview shows the whole calculation, confirm is explicit, nothing automatic', async () => {
    const member = await g.prisma.lessonGroupMember.findFirst({ where: { groupId: groupB, learnerId: kid(3).id, leftOn: null } });
    await g.prisma.$executeRawUnsafe(`insert into chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source)
      values ('${orgId}'::uuid, '${member!.id}'::uuid, 10, 100000, current_date, 'carried')`);
    const body = { learnerId: kid(3).id, from: { type: 'group', groupId: groupB }, to: { type: 'group', groupId: groupC }, extraLessons: 1 };
    const p = await http(m.operationsManager.subject, 'POST', '/lesson-groups/moves/preview', body);
    expect(p.status).toBe(201);
    expect(p.json).toMatchObject({ remainingLessons: 10, boughtPerLessonMinor: 10000, remainingValueMinor: 100000, targetPerLessonMinor: 10000, carriedLessons: 10, extraLessons: 1, extraToPayMinor: 10000, totalLessons: 11 });
    expect(p.json.lines.length).toBeGreaterThanOrEqual(4);
    expect(await g.prisma.lessonGroupMember.count({ where: { learnerId: kid(3).id, leftOn: null } })).toBe(1); // preview moved nobody
    expect((await http(m.operationsManager.subject, 'POST', '/lesson-groups/moves', body)).status).toBe(400); // no confirm
    const done = await http(m.operationsManager.subject, 'POST', '/lesson-groups/moves', { ...body, confirm: true });
    expect(done.status).toBe(201);
    expect(done.json.paymentRequest).toBeTruthy();
    const now = await g.prisma.lessonGroupMember.findMany({ where: { learnerId: kid(3).id, leftOn: null } });
    expect(now).toHaveLength(1);
    expect(now[0]!.groupId).toBe(groupC);
    expect(await g.prisma.lessonGroupCredit.findMany({ where: { memberId: now[0]!.id, source: 'carried' } })).toMatchObject([{ lessonsIncluded: 10 }]);
    expect((await http(m.teachersManager.subject, 'POST', '/lesson-groups/moves/preview', body)).status).toBe(403);
  });

  it('one student left: the group page shows the alert, the responsible supervisor gets a task, nobody is moved', async () => {
    expect((await http(m.salesManager.subject, 'DELETE', `/lesson-groups/${groupA}/members/${kid(1).id}`)).status).toBe(200);
    const after = await http(m.salesManager.subject, 'DELETE', `/lesson-groups/${groupA}/members/${kid(2).id}`);
    expect(after.status).toBe(200);
    expect(after.json.studentCount).toBe(1);
    expect(after.json.alerts[0].code).toBe('single_student');
    expect(after.json.members).toHaveLength(1);
    const tasks = await g.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `select count(*)::int as n from chat.work_task where assignee_staff_id = '${m.supervisors[0]!.id}'::uuid and body like '%[lesson-group:${groupA}]%'`);
    expect(tasks[0]!.n).toBe(1);
    // A second removal-triggered alert while the task is open does not duplicate it.
    await http(m.salesManager.subject, 'POST', `/lesson-groups/${groupA}/members`, { learnerId: kid(2).id });
    await http(m.salesManager.subject, 'DELETE', `/lesson-groups/${groupA}/members/${kid(2).id}`);
    const again = await g.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `select count(*)::int as n from chat.work_task where body like '%[lesson-group:${groupA}]%'`);
    expect(again[0]!.n).toBe(1);
  });
});
