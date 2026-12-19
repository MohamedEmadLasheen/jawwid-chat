/**
 * PD-72: the audience filter "subscription plan" counts the SAME current subscription the student page shows (the child's
 * current row of chat.learner_subscription), not the plan typed on the family. Chips, estimate, recipients, a send and a
 * story estimate agree. A family with no ledger still matches by the plan typed on it. Real HTTP; synthetic people only.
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
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd72-plan-spec-password-1';
const DOMAIN = 'pd72plan.qa.jawwid.test';
const OTHER_DOMAIN = 'pd72planother.qa.jawwid.test';
const SLUG = 'pd72p-';

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let app: INestApplication;
let base: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}

async function http(subject: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(subject ? { authorization: `Bearer ${await tokenFor(subject)}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string; message?: string; detail?: Record<string, unknown> } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json, text, headers: r.headers };
}


const message = (over: Record<string, unknown> = {}) => ({
  title: { ar: 'إعلان', en: 'Notice' },
  body: { ar: 'نص الإعلان', en: 'Notice body' },
  link: { kind: 'open_payments' },
  ...over,
});
const key = () => `key-${randomUUID()}`;
const itemsOf = (campaignId: string) => g.prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: campaignId } } });
const announcementItems = () => g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom' } });

async function addStaff(subject: string, role: string, org: string, name: string): Promise<string> {
  return g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: org, subject, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    return (await tx.staff.create({ data: { organizationId: org, name, role, isActive: true, accountId: account.id } })).id;
  });
}


async function cleanup() {
  await g.prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(g.prisma);
  for (const d of [DOMAIN, OTHER_DOMAIN]) await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${d}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
}

const OTHER_DOMAIN_UNUSED = OTHER_DOMAIN;
void OTHER_DOMAIN_UNUSED;

beforeAll(async () => {
  await g.prisma.$connect();
  await cleanup();
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-72 plan filter QA academy')`,
  );
  await addStaff(`owner@${DOMAIN}`, 'super_admin', orgId, 'QA Organization Owner');
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule] }).compile();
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
  await cleanup();
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

const dayOffset = (n: number) => new Date(Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z') + n * 86_400_000);
async function sub(learnerId: string, familyId: string, planMonths: number, startsOffset: number, voided = false) {
  // The database only lets a subscription be added standing; a void is a later update.
  const row = await g.prisma.learnerSubscription.create({
    data: { organizationId: orgId, learnerId, familyId, planMonths, lessonsIncluded: 8, startsOn: dayOffset(startsOffset), source: 'backfill' },
  });
  if (voided) await g.prisma.learnerSubscription.update({ where: { id: row.id }, data: { voidedAt: new Date(), voidReason: 'QA void' } });
}
const contactsOf = async (familyIds: string[]) =>
  (await g.prisma.contact.findMany({ where: { organizationId: orgId, isActive: true, canMessage: true, familyId: { in: familyIds } }, select: { id: true } })).map((c) => c.id).sort();
const childOf = (f: SeedManifest['families'][number]) => f.children[0]!.id;

describe('the plan filter reads the current subscription', () => {
  let sa: string;
  let F: SeedManifest['families'];
  beforeAll(async () => {
    sa = m.superAdmin.subject;
    F = m.families;
    expect(F.length).toBeGreaterThanOrEqual(4);
    await g.prisma.family.updateMany({ where: { organizationId: orgId }, data: { subscriptionPlanMonths: null } });
    await sub(childOf(F[0]!), F[0]!.id, 3, -3);                                  // F0: 3 months, family field empty (the production case)
    await sub(childOf(F[1]!), F[1]!.id, 1, -60);                                 // F1: an old 1-month ...
    await sub(childOf(F[1]!), F[1]!.id, 3, -1);                                  // ... then a current 3-month
    await sub(childOf(F[1]!), F[1]!.id, 12, -1, true);                           // ... and a voided 12-month that never counts
    await sub(childOf(F[2]!), F[2]!.id, 6, 10);                                  // F2: only a 6-month still to start
    await g.prisma.family.update({ where: { id: F[3]!.id }, data: { subscriptionPlanMonths: 12 } }); // F3: no ledger, typed 12
  });

  const estimate = async (planMonths: number[]) => (await http(sa, 'POST', '/announcements/audience/estimate', { audience: { who: 'families', planMonths } })).json;
  const recipients = async (planMonths: number[]) => (await http(sa, 'POST', '/announcements/audience/recipients', { audience: { who: 'families', planMonths } })).json;

  it('the chips count families by current plan; the rest are "unknown"', async () => {
    const f = (await http(sa, 'GET', '/announcements/audience/facts')).json;
    const chip = (months: number) => f.plans.find((p: { months: number }) => p.months === months).families;
    expect([chip(1), chip(3), chip(6), chip(12)]).toEqual([0, 2, 1, 1]);
    expect(f.unknownPlan).toBe(F.length - 4);
  });

  it('the estimate for each plan is exactly the contacts of those families', async () => {
    expect((await estimate([3])).matched).toBe((await contactsOf([F[0]!.id, F[1]!.id])).length);
    expect((await estimate([1])).matched).toBe(0);                       // F1's old 1-month is not current
    expect((await estimate([6])).matched).toBe((await contactsOf([F[2]!.id])).length);
    expect((await estimate([12])).matched).toBe((await contactsOf([F[3]!.id])).length); // typed, no ledger; F1's voided 12 never counts
    expect((await estimate([3, 6])).matched).toBe((await contactsOf([F[0]!.id, F[1]!.id, F[2]!.id])).length);
  });

  it('the recipients list and a real send reach the same people the chip counted', async () => {
    const want = await contactsOf([F[0]!.id, F[1]!.id]);
    const list = await recipients([3]);
    expect(JSON.stringify(list)).toContain(want[0]!);
    const sent = await http(sa, 'POST', '/announcements', {
      audience: { who: 'families', planMonths: [3] }, message: { title: { ar: 'إعلان', en: 'Notice' }, body: { ar: 'نص', en: 'Body' } }, idempotencyKey: `k-${randomUUID()}`,
    });
    expect(sent.status).toBe(201);
    const items = await g.prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: sent.json.id } } });
    expect(items.map((i) => i.recipientId).sort()).toEqual(want);
  });

  it('stories: the same chips and the same estimate', async () => {
    const f = await http(sa, 'GET', '/stories/audience/facts');
    expect(f.status).toBe(200);
    expect(f.json.plans.map((p: { families: number }) => p.families)).toEqual([0, 2, 1, 1]);
    const e = (await http(sa, 'POST', '/stories/audience/estimate', { audiences: [{ kind: 'segment', filter: { who: 'families', planMonths: [3], children: [], countries: [] } }] })).json;
    expect(e.contacts).toBe((await contactsOf([F[0]!.id, F[1]!.id])).length);
  });

  it('a plan change on the student page moves the family: a renewal to 6 months', async () => {
    await sub(childOf(F[0]!), F[0]!.id, 6, 0);
    expect((await estimate([3])).matched).toBe((await contactsOf([F[1]!.id])).length);
    expect((await estimate([6])).matched).toBe((await contactsOf([F[0]!.id, F[2]!.id])).length);
  });
});
