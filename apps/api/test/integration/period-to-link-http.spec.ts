/**
 * Payment link: "Period to" is worked out from the child's real weekly lesson times, over real HTTP and a real
 * database. Fixed 2027 dates (2027-03-01 is a Monday), so nothing depends on the day the test runs.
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
const PASSWORD = 'period-to-spec-password-1';
const DOMAIN = 'periodto.qa.jawwid.test';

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

/** A child of family 0 with the given regular weekly times (ISO weekdays), all live from 2027-01-01. */
async function child(name: string, weekdays: number[]) {
  const f = m.families[0]!;
  const teacherId = f.children[0]!.teacherId;
  const staffId = (await g.prisma.staff.findFirstOrThrow({ where: { organizationId: orgId, role: 'super_admin' } })).id;
  // The assignment gate belongs to ingestion: open it for this one insert, as the seed does.
  const learner = await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.syncing_assignment', 'on', true)`);
    return tx.learner.create({ data: { organizationId: orgId, familyId: f.id, name, teacherId } });
  });
  for (const weekday of weekdays) {
    await g.prisma.learnerScheduleSlot.create({
      data: {
        organizationId: orgId, learnerId: learner.id, teacherId, weekday, startMinute: 17 * 60, durationMinutes: 30,
        timezone: 'Africa/Cairo', validFrom: new Date('2027-01-01T00:00:00Z'), createdBy: staffId,
      },
    });
  }
  return learner.id;
}

const periodEnd = (learnerId: string, from: string, lessons: number | string) =>
  http(m.superAdmin.subject, 'GET', `/families/${m.families[0]!.id}/learners/${learnerId}/period-end?from=${from}&lessons=${lessons}`);

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'ptspec-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'ptspec-${orgId.slice(0, 8)}', 'Period to QA academy')`,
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
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, ParentRecordModule],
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'ptspec-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('payment link: Period to from the child\'s weekly times', () => {
  it('a 2-a-week child (Mon + Thu): 8 lessons from Mon 2027-03-01 end on Thu 2027-03-25', async () => {
    const id = await child('Two a week', [1, 4]);
    const r = await periodEnd(id, '2027-03-01', 8);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ periodEnd: '2027-03-25', reason: null });
  });

  it('a 3-a-week child (Mon + Wed + Sat): the same 8 lessons end sooner, on Wed 2027-03-17', async () => {
    const id = await child('Three a week', [1, 3, 6]);
    expect((await periodEnd(id, '2027-03-01', 8)).json).toEqual({ periodEnd: '2027-03-17', reason: null });
  });

  it('a paused week gives no lessons: a pause from 03-08 to its return on 03-15 moves the end a week', async () => {
    const id = await child('Paused', [1, 4]);
    const staffId = (await g.prisma.staff.findFirstOrThrow({ where: { organizationId: orgId, role: 'super_admin' } })).id;
    await g.prisma.learnerSuspension.create({
      data: {
        organizationId: orgId, learnerId: id, kind: 'temporary', reasonCode: 'travel',
        startsOn: new Date('2027-03-08T00:00:00Z'), returnOn: new Date('2027-03-15T00:00:00Z'), createdBy: staffId,
      },
    });
    expect((await periodEnd(id, '2027-03-01', 8)).json).toEqual({ periodEnd: '2027-04-01', reason: null });
  });

  it('a child with no weekly times answers no date and says why', async () => {
    const id = await child('No times', []);
    expect((await periodEnd(id, '2027-03-01', 8)).json).toEqual({ periodEnd: null, reason: 'no_times' });
  });

  it('refuses a bad date, a bad count, a child of another family, and a caller without billing rights', async () => {
    const id = await child('Checks', [2]);
    expect((await periodEnd(id, '2027-02-30', 8)).status).toBe(400);
    expect((await periodEnd(id, '2027-03-01', 0)).status).toBe(400);
    expect((await periodEnd(id, '2027-03-01', 'x')).status).toBe(400);
    const other = m.families[1]!.children[0]!.id;
    expect((await periodEnd(other, '2027-03-01', 4)).status).toBe(404);
    expect((await http(null, 'GET', `/families/${m.families[0]!.id}/learners/${id}/period-end?from=2027-03-01&lessons=4`)).status).toBe(401);
    const teacher = m.teachers[0]!.subject;
    const asTeacher = await http(teacher, 'GET', `/families/${m.families[0]!.id}/learners/${id}/period-end?from=2027-03-01&lessons=4`);
    expect([401, 403, 404]).toContain(asTeacher.status);
    expect(asTeacher.status).not.toBe(200);
  });
});
