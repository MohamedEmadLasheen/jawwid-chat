/**
 * PD-72 phase 4: scheduled announcements, over REAL HTTP (real tokens, real schema, seeded organization). The worker's tick
 * (AnnouncementService.runDueScheduled) is called directly with a controllable clock.
 *
 *   A. role matrix: who may schedule / edit / cancel, 401 without a token, 404 for another sender's campaign
 *   B. validation: the 5 minute lead, the 180 day ceiling, quiet-hours refusal / acceptance
 *   C. fire at the due time, exactly once (also under concurrent ticks), crash resume
 *   D. local-time mode: Cairo and Dubai get different instants, a person with no zone gets Cairo
 *   E. quiet hours are never violated (00:00-08:00 recipient-local)
 *   F. cancel and edit before and after the fire
 *   G. audience resolved at fire time: supervisor clamp, rate limit, creator who lost scope / became inactive
 *   H. list / log visibility, audit rows, announcement category only
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { AnnouncementService } from '@communication/announcements/announcement.service';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, supervise, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd72-sched-spec-password-1';
const DOMAIN = 'pd72sch.qa.jawwid.test';
const SLUG = 'pd72s-';
const DAY = 86_400_000;

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let app: INestApplication;
let base: string;
let svc: AnnouncementService;
let financeSubject: string;
let academicSubject: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function http(subject: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { ...(subject ? { authorization: `Bearer ${await tokenFor(subject)}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string; detail?: Record<string, any> } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, detail: json.error?.detail, json };
}

const message = (over: Record<string, unknown> = {}) => ({
  title: { ar: 'إعلان', en: 'Notice' },
  body: { ar: 'نص الإعلان', en: 'Notice body' },
  link: { kind: 'none' },
  ...over,
});
const key = () => `key-${randomUUID()}`;
const FAMILIES = { who: 'families' } as const;
const TEACHERS = { who: 'teachers' } as const;
const itemsOf = (campaignId: string) => g.prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: campaignId } } });
const auditRows = (action: string, entityId?: string) =>
  g.prisma.auditLog.findMany({ where: { action, ...(entityId ? { entityId } : {}) }, orderBy: { id: 'asc' } });
const contactsOfOrg = async () =>
  (await g.prisma.contact.findMany({ where: { organizationId: orgId, isActive: true, canMessage: true }, select: { id: true } })).map((c) => c.id).sort();
const teachersOfOrg = async () =>
  (await g.prisma.teacher.findMany({ where: { organizationId: orgId, isActive: true, leftAt: null }, select: { id: true } })).map((t) => t.id).sort();

/** An instant `days` ahead at the given UTC time of day (always more than 5 minutes ahead, well under 180 days). */
const ahead = (days: number, hhmm = '12:00') => new Date(`${new Date(Date.now() + days * DAY).toISOString().slice(0, 10)}T${hhmm}:00.000Z`);
const localDateAhead = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

/** How an instant reads on a zone's wall clock. */
const wall = (d: Date, zone: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, hour: Number(p.hour) };
};
const setZone = (actorId: string, timeZone: string) =>
  g.prisma.actorTimeZone.upsert({ where: { actorId }, create: { actorId, organizationId: orgId, timeZone }, update: { timeZone } });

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
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
}

beforeAll(async () => {
  await g.prisma.$connect();
  await cleanup();
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-72 schedule QA academy')`,
  );
  await addStaff(`owner@${DOMAIN}`, 'super_admin', orgId, 'QA Organization Owner');
  financeSubject = `finance@${DOMAIN}`;
  academicSubject = `academic@${DOMAIN}`;
  await addStaff(financeSubject, 'finance', orgId, 'QA Finance Staff');
  await addStaff(academicSubject, 'academic', orgId, 'QA Academic Staff');
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
  svc = app.get(AnnouncementService);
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

const atSchedule = (days = 2, hhmm = '12:00', extra: Record<string, unknown> = {}) => ({ mode: 'at', at: ahead(days, hhmm).toISOString(), ...extra });
const schedule = (who: string, audience: Record<string, unknown>, sched: unknown, over: Record<string, unknown> = {}) =>
  http(who, 'POST', '/announcements', { audience, message: message(), idempotencyKey: key(), schedule: sched, ...over });
/** Fires everything due at `at` (the worker tick). */
const tick = (at: Date) => svc.runDueScheduled(at);
const dueAt = async (id: string) => (await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id } })).sendAt!;

describe('A. who may schedule, edit and cancel', () => {
  it.each([
    ['super admin', () => m.superAdmin.subject, FAMILIES],
    ['Operations manager', () => m.operationsManager.subject, FAMILIES],
    ['Teachers manager', () => m.teachersManager.subject, TEACHERS],
    ['supervisor', () => m.supervisors[0]!.subject, FAMILIES],
  ])('%s schedules, edits and cancels their own', async (_n, who, audience) => {
    const r = await schedule(who(), audience, atSchedule(2, '12:00', { acceptQuietShift: true }));
    expect(r.status).toBe(201);
    expect(r.json.status).toBe('scheduled');
    expect(r.json.schedule).toMatchObject({ mode: 'at' });
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    const e = await http(who(), 'PATCH', `/announcements/${r.json.id}`, { message: message({ title: { ar: 'عنوان جديد', en: 'New title' } }) });
    expect(e.status).toBe(200);
    expect(e.json.message.title.en).toBe('New title');
    const c = await http(who(), 'POST', `/announcements/${r.json.id}/cancel`);
    expect([c.status, c.json.status]).toEqual([201, 'cancelled']);
  });

  it('a supervisor cannot schedule to teachers or everyone (403 COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN)', async () => {
    for (const a of [TEACHERS, { who: 'everyone' }]) {
      const r = await schedule(m.supervisors[0]!.subject, a, atSchedule());
      expect([r.status, r.code]).toEqual([403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
    }
    expect((await schedule(m.operationsManager.subject, TEACHERS, atSchedule())).status).toBe(403);
    expect((await schedule(m.teachersManager.subject, FAMILIES, atSchedule())).status).toBe(403);
  });

  it.each([
    ['the Sales manager', () => m.salesManager.subject],
    ['finance staff', () => financeSubject],
    ['academic staff', () => academicSubject],
    ['an admin with no learners', () => m.teacherSupervisors[0]!.subject],
    ['a backup', () => m.backups[0]!.subject],
    ['a teacher', () => m.teachers[0]!.subject],
    ['a parent', () => m.families[0]!.parent.subject],
  ])('%s: 403 on schedule, preview, edit and cancel; nothing written', async (_n, who) => {
    const own = await schedule(m.superAdmin.subject, FAMILIES, atSchedule(3));
    const before = await g.prisma.announcementCampaign.count();
    const calls: Array<[string, string, unknown]> = [
      ['POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key(), schedule: atSchedule() }],
      ['POST', '/announcements/audience/estimate', { audience: FAMILIES, schedule: atSchedule() }],
      ['PATCH', `/announcements/${own.json.id}`, { message: message() }],
      ['POST', `/announcements/${own.json.id}/cancel`, undefined],
    ];
    for (const [method, path, body] of calls) expect([path, (await http(who(), method, path, body)).status]).toEqual([path, 403]);
    expect(await g.prisma.announcementCampaign.count()).toBe(before);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: own.json.id } })).status).toBe('scheduled');
  });

  it('no token: 401 on every new route', async () => {
    const id = randomUUID();
    expect((await http(null, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key(), schedule: atSchedule() })).status).toBe(401);
    expect((await http(null, 'PATCH', `/announcements/${id}`, { message: message() })).status).toBe(401);
    expect((await http(null, 'POST', `/announcements/${id}/cancel`)).status).toBe(401);
  });

  it('another sender\'s scheduled campaign: edit and cancel are 404 for a peer, a manager and the super admin\'s edit; the super admin may cancel', async () => {
    const mine = await schedule(m.supervisors[0]!.subject, FAMILIES, atSchedule(2, '12:00', { acceptQuietShift: true }));
    expect(mine.status).toBe(201);
    const peer = m.supervisors[1]!.subject;
    for (const who of [peer, m.operationsManager.subject, m.teachersManager.subject]) {
      expect((await http(who, 'PATCH', `/announcements/${mine.json.id}`, { message: message() })).code).toBe('COMM.ANNOUNCEMENT_NOT_FOUND');
      expect((await http(who, 'POST', `/announcements/${mine.json.id}/cancel`)).code).toBe('COMM.ANNOUNCEMENT_NOT_FOUND');
    }
    expect((await http(m.superAdmin.subject, 'PATCH', `/announcements/${mine.json.id}`, { message: message() })).code).toBe('COMM.ANNOUNCEMENT_NOT_FOUND');
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: mine.json.id } })).status).toBe('scheduled');
    const c = await http(m.superAdmin.subject, 'POST', `/announcements/${mine.json.id}/cancel`);
    expect([c.status, c.json.status, c.json.schedule.cancelledBy]).toEqual([201, 'cancelled', m.superAdmin.id]);
    expect((await http(m.superAdmin.subject, 'POST', `/announcements/${randomUUID()}/cancel`)).code).toBe('COMM.ANNOUNCEMENT_NOT_FOUND');
    expect((await http(m.superAdmin.subject, 'POST', `/announcements/not-a-uuid/cancel`)).code).toBe('COMM.ANNOUNCEMENT_NOT_FOUND');
  });
});

describe('B. validation and the quiet-hours rule', () => {
  const sa = () => m.superAdmin.subject;
  const count = () => g.prisma.announcementCampaign.count();

  it.each([
    ['in the past', () => ({ mode: 'at', at: new Date(Date.now() - DAY).toISOString() })],
    ['under the 5 minute lead', () => ({ mode: 'at', at: new Date(Date.now() + 4 * 60_000).toISOString() })],
    ['beyond 180 days', () => ({ mode: 'at', at: new Date(Date.now() + 181 * DAY).toISOString() })],
    ['no offset', () => ({ mode: 'at', at: '2030-01-01T10:00:00' })],
    ['unknown mode', () => ({ mode: 'later' })],
    ['a bad local date', () => ({ mode: 'local', localDate: '2026-02-31', localTime: '18:00' })],
    ['local time in the past', () => ({ mode: 'local', localDate: localDateAhead(-3), localTime: '18:00' })],
    ['local beyond 180 days', () => ({ mode: 'local', localDate: localDateAhead(200), localTime: '18:00' })],
  ])('%s -> 400 COMM.ANNOUNCEMENT_SCHEDULE_INVALID, nothing saved', async (_n, s) => {
    const before = await count();
    const r = await schedule(sa(), FAMILIES, s());
    expect([r.status, r.code]).toEqual([400, 'COMM.ANNOUNCEMENT_SCHEDULE_INVALID']);
    expect(await count()).toBe(before);
  });

  it.each(['00:00', '03:30', '07:59'])('local time %s is refused: 400 COMM.ANNOUNCEMENT_QUIET_HOURS, nothing saved, also in the preview', async (t) => {
    const before = await count();
    const s = { mode: 'local', localDate: localDateAhead(3), localTime: t };
    const r = await schedule(sa(), FAMILIES, s);
    expect([r.status, r.code]).toEqual([400, 'COMM.ANNOUNCEMENT_QUIET_HOURS']);
    const p = await http(sa(), 'POST', '/announcements/audience/estimate', { audience: FAMILIES, schedule: s });
    expect([p.status, p.code]).toEqual([400, 'COMM.ANNOUNCEMENT_QUIET_HOURS']);
    expect(await count()).toBe(before);
  });

  it('local 08:00 is allowed (the first minute outside the quiet hours)', async () => {
    const r = await schedule(sa(), FAMILIES, { mode: 'local', localDate: localDateAhead(3), localTime: '08:00' });
    expect(r.status).toBe(201);
    await http(sa(), 'POST', `/announcements/${r.json.id}/cancel`);
  });

  it('mode at with recipients in their night: 409 with the counts until acceptQuietShift is true; the preview shows them', async () => {
    // 01:00 UTC = 03:00 Cairo (winter) / 04:00 (summer): inside the quiet hours for every unknown-zone family.
    const s = { mode: 'at', at: ahead(2, '01:00').toISOString() };
    const before = await count();
    const p = await http(sa(), 'POST', '/announcements/audience/estimate', { audience: FAMILIES, schedule: s });
    expect(p.status).toBe(201);
    expect(p.json.schedule).toMatchObject({ mode: 'at', quietShiftNeedsAccept: true, quietHours: { start: '00:00', end: '08:00' } });
    expect(p.json.schedule.quietShifted).toBeGreaterThan(0);
    expect(p.json.schedule.fallbackToCairo).toBeGreaterThan(0);
    const r = await schedule(sa(), FAMILIES, s);
    expect([r.status, r.code]).toEqual([409, 'COMM.ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED']);
    expect(r.detail).toMatchObject({ quietShifted: p.json.schedule.quietShifted, recipients: p.json.matched });
    expect(await count()).toBe(before);
    const ok = await schedule(sa(), FAMILIES, { ...s, acceptQuietShift: true });
    expect(ok.status).toBe(201);
    await http(sa(), 'POST', `/announcements/${ok.json.id}/cancel`);
  });

  it('the preview of a daytime moment: zone breakdown, fallback to Cairo, nothing shifted, planned window', async () => {
    const [p0, p1] = [m.families[0]!.parent.id, m.families[1]!.parent.id];
    await setZone(p0, 'Asia/Dubai');
    await setZone(p1, 'Africa/Cairo');
    const p = await http(sa(), 'POST', '/announcements/audience/estimate', { audience: FAMILIES, schedule: { mode: 'local', localDate: localDateAhead(3), localTime: '18:00' } });
    expect(p.status).toBe(201);
    const s = p.json.schedule;
    const dubai = s.perZone.find((z: { zone: string }) => z.zone === 'Asia/Dubai');
    const cairo = s.perZone.find((z: { zone: string }) => z.zone === 'Africa/Cairo');
    expect(dubai).toMatchObject({ recipients: 1, fallback: 0 });
    expect(cairo.recipients).toBe(p.json.matched - 1);
    expect(s.fallbackToCairo).toBe(p.json.matched - 2);
    expect(cairo.fallback).toBe(s.fallbackToCairo);
    expect(s.quietShifted).toBe(0);
    expect(new Date(s.firstDeliveryAt).getTime()).toBeLessThan(new Date(s.lastDeliveryAt).getTime());
    expect(s.fireAt).toBe(s.firstDeliveryAt);
    await g.prisma.actorTimeZone.deleteMany({ where: { actorId: { in: [p0, p1] } } });
  });

  it('idempotency: the same key is the same scheduled campaign', async () => {
    const k = key();
    const a = await schedule(sa(), FAMILIES, atSchedule(2, '12:00'), { idempotencyKey: k });
    const b = await schedule(sa(), FAMILIES, atSchedule(2, '12:00'), { idempotencyKey: k });
    expect([a.status, b.status, b.json.id]).toEqual([201, 201, a.json.id]);
    expect(await g.prisma.announcementCampaign.count({ where: { idempotencyKey: k } })).toBe(1);
    await http(sa(), 'POST', `/announcements/${a.json.id}/cancel`);
  });
});

describe('C. firing: at the due time, exactly once', () => {
  it('nothing before the time; at the time the campaign goes to the right recipients as one announcement', async () => {
    const r = await schedule(m.superAdmin.subject, FAMILIES, atSchedule(2, '12:00'));
    expect(r.status).toBe(201);
    const due = await dueAt(r.json.id);
    const early = await tick(new Date(due.getTime() - 60_000));
    expect(early.fired).toBe(0);
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('scheduled');

    const fired = await tick(due);
    expect(fired.fired).toBeGreaterThanOrEqual(1);
    const items = await itemsOf(r.json.id);
    expect(items.map((i) => i.recipientId).sort()).toEqual(await contactsOfOrg());
    expect(items.every((i) => i.category === 'announcement')).toBe(true);
    expect(await g.prisma.notificationItem.count({ where: { refs: { path: ['campaignId'], equals: r.json.id }, category: 'marketing' } })).toBe(0);
    const got = await http(m.superAdmin.subject, 'GET', `/announcements/${r.json.id}`);
    expect(got.json).toMatchObject({ status: 'sent', schedule: { mode: 'at' } });
    expect(got.json.counts.targeted).toBe(items.length);
    expect(got.json.counts.inboxCreated).toBe(items.length);
    const sent = await auditRows('announcement.sent', r.json.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.actorId).toBe(m.superAdmin.id);
    expect(sent[0]!.after).toMatchObject({ scheduled: true, mode: 'at', category: 'announcement' });
    expect(await auditRows('announcement.scheduled', r.json.id)).toHaveLength(1);
  });

  it('a second tick does nothing; four concurrent ticks fire a campaign exactly once', async () => {
    const r = await schedule(m.superAdmin.subject, FAMILIES, atSchedule(2, '13:00'));
    const due = await dueAt(r.json.id);
    const results = await Promise.all([tick(due), tick(due), tick(due), tick(due)]);
    expect(results.reduce((a, x) => a + x.fired, 0)).toBe(1);
    const items = await itemsOf(r.json.id);
    expect(items).toHaveLength((await contactsOfOrg()).length);
    expect(new Set(items.map((i) => i.recipientId)).size).toBe(items.length);
    expect(await auditRows('announcement.sent', r.json.id)).toHaveLength(1);
    expect((await tick(new Date(due.getTime() + 3_600_000))).fired).toBe(0);
    expect(await itemsOf(r.json.id)).toHaveLength(items.length);
  });

  it('a campaign left "sending" by a crash is finished by a later tick (no duplicates)', async () => {
    const r = await schedule(m.superAdmin.subject, FAMILIES, atSchedule(2, '14:00'));
    const due = await dueAt(r.json.id);
    await g.prisma.announcementCampaign.update({ where: { id: r.json.id }, data: { status: 'sending', firedAt: due } });
    const before = await itemsOf(r.json.id);
    expect(before).toHaveLength(0);
    // inside the 5 minute lease: left alone
    expect((await tick(new Date(due.getTime() + 60_000))).resumed).toBe(0);
    const t = await tick(new Date(due.getTime() + 6 * 60_000));
    expect(t.resumed).toBe(1);
    expect((await itemsOf(r.json.id)).length).toBe((await contactsOfOrg()).length);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('sent');
    expect((await tick(new Date(due.getTime() + 12 * 60_000))).resumed).toBe(0);
  });

  it('send now is unchanged: sent at once, no schedule time', async () => {
    const r = await http(m.superAdmin.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() });
    expect([r.status, r.json.status, r.json.schedule.mode, r.json.schedule.fireAt]).toEqual([201, 'sent', 'now', null]);
    const r2 = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'now' });
    expect([r2.status, r2.json.status]).toEqual([201, 'sent']);
  });
});

describe('D. local-time mode: each family\'s own zone', () => {
  it('Cairo and Dubai get different instants for the same wall clock; no zone = Cairo', async () => {
    const [dubai, cairo, none] = [m.families[0]!.parent.id, m.families[1]!.parent.id, m.families[2]!.parent.id];
    await setZone(dubai, 'Asia/Dubai');
    await setZone(cairo, 'Africa/Cairo');
    await g.prisma.actorTimeZone.deleteMany({ where: { actorId: none } });
    const date = localDateAhead(3);
    const r = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'local', localDate: date, localTime: '18:00' });
    expect(r.status).toBe(201);
    expect(r.json.schedule).toMatchObject({ mode: 'local', localDate: date, localTime: '18:00' });
    expect(r.json.preview.perZone.map((z: { zone: string }) => z.zone).sort()).toEqual(['Africa/Cairo', 'Asia/Dubai']);
    const due = await dueAt(r.json.id);
    expect(wall(due, 'Asia/Dubai')).toMatchObject({ date, time: '18:00' }); // fires at the earliest zone
    await tick(due);

    const by = new Map((await itemsOf(r.json.id)).map((i) => [i.recipientId, i]));
    expect(by.size).toBe((await contactsOfOrg()).length);
    const d = by.get(dubai)!.visibleAt;
    const c = by.get(cairo)!.visibleAt;
    const n = by.get(none)!.visibleAt;
    expect(wall(d, 'Asia/Dubai')).toMatchObject({ date, time: '18:00' });
    expect(wall(c, 'Africa/Cairo')).toMatchObject({ date, time: '18:00' });
    expect(wall(n, 'Africa/Cairo')).toMatchObject({ date, time: '18:00' }); // Cairo fallback
    expect(d.getTime()).toBeLessThan(c.getTime());
    expect(n.getTime()).toBe(c.getTime());
    // The push deliveries carry the same instants (the existing scheduler sends them then).
    const push = await g.prisma.notification.findMany({ where: { itemId: by.get(dubai)!.id } });
    for (const p of push) expect(p.scheduledAt.getTime()).toBeGreaterThanOrEqual(d.getTime());
    const sent = (await auditRows('announcement.sent', r.json.id))[0]!;
    expect((sent.after as { fallbackToCairo: number }).fallbackToCairo).toBe((await contactsOfOrg()).length - 2);
    await g.prisma.actorTimeZone.deleteMany({ where: { actorId: { in: [dubai, cairo] } } });
  });

  it('fired late: a local time that already passed goes now (or 08:00 local if now is in the night), never earlier', async () => {
    const r = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'local', localDate: localDateAhead(3), localTime: '18:00' });
    const due = await dueAt(r.json.id);
    const lateBy = new Date(due.getTime() + 3 * DAY); // three days after the moment
    await tick(lateBy);
    for (const i of await itemsOf(r.json.id)) {
      expect(i.visibleAt.getTime()).toBeGreaterThanOrEqual(lateBy.getTime());
      expect(wall(i.visibleAt, 'Africa/Cairo').hour).toBeGreaterThanOrEqual(8);
    }
    const sent = (await auditRows('announcement.sent', r.json.id))[0]!;
    expect((sent.after as { firedLate: number }).firedLate).toBeGreaterThan(0);
  });
});

describe('E. the quiet hours are never violated', () => {
  it('mode at in the recipients\' night: every item is at or after 08:00 local; unshifted zones keep the moment', async () => {
    const [dubai, ny] = [m.families[3]!.parent.id, m.families[4]!.parent.id];
    await setZone(dubai, 'Asia/Dubai');
    await setZone(ny, 'America/New_York');
    const at = ahead(2, '01:00'); // 05:00 Dubai, 20:00 (-1 day) New York, 03:00/04:00 Cairo
    const r = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'at', at: at.toISOString(), acceptQuietShift: true });
    expect(r.status).toBe(201);
    expect(r.json.preview).toBeTruthy();
    expect(r.json.preview.quietShifted).toBeGreaterThan(0);
    await tick(at);
    const zones = new Map<string, string>(
      (await g.prisma.actorTimeZone.findMany({ where: { actorId: { in: [dubai, ny] } } })).map((z) => [z.actorId, z.timeZone]),
    );
    const items = await itemsOf(r.json.id);
    expect(items.length).toBe((await contactsOfOrg()).length);
    for (const i of items) {
      const zone = zones.get(i.recipientId) ?? 'Africa/Cairo';
      expect(wall(i.visibleAt, zone).hour).toBeGreaterThanOrEqual(8);
      expect(i.visibleAt.getTime()).toBeGreaterThanOrEqual(at.getTime());
      for (const n of await g.prisma.notification.findMany({ where: { itemId: i.id } })) {
        // the push may be moved later by the person's own quiet hours, never earlier than the item
        expect(n.scheduledAt.getTime()).toBeGreaterThanOrEqual(i.visibleAt.getTime());
      }
    }
    expect(items.find((i) => i.recipientId === ny)!.visibleAt.getTime()).toBe(at.getTime());
    expect(wall(items.find((i) => i.recipientId === dubai)!.visibleAt, 'Asia/Dubai')).toMatchObject({ time: '08:00' });
    await g.prisma.actorTimeZone.deleteMany({ where: { actorId: { in: [dubai, ny] } } });
  });

  it('a person\'s own stricter quiet hours still apply to the push (the pipeline is unchanged)', async () => {
    const p = m.families[5]!.parent.id;
    // own window 06:00-22:00 UTC wall, in Cairo zone: a daytime announcement would be deferred to the window end
    await g.prisma.quietHours.upsert({
      where: { actorId: p },
      create: { actorId: p, enabled: true, startMinute: 8 * 60, endMinute: 22 * 60, timezone: 'Africa/Cairo' },
      update: { enabled: true, startMinute: 8 * 60, endMinute: 22 * 60, timezone: 'Africa/Cairo' },
    });
    await setZone(p, 'Africa/Cairo');
    const r = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'local', localDate: localDateAhead(3), localTime: '12:00' });
    await tick(await dueAt(r.json.id));
    const item = (await itemsOf(r.json.id)).find((i) => i.recipientId === p)!;
    expect(wall(item.visibleAt, 'Africa/Cairo').time).toBe('12:00');
    const push = await g.prisma.notification.findMany({ where: { itemId: item.id } });
    for (const n of push) expect(wall(n.scheduledAt, 'Africa/Cairo')).toMatchObject({ time: '22:00' });
    await g.prisma.quietHours.deleteMany({ where: { actorId: p } });
    await g.prisma.actorTimeZone.deleteMany({ where: { actorId: p } });
  });
});

describe('F. cancel and edit', () => {
  const sa = () => m.superAdmin.subject;

  it('cancel before the fire: nothing is ever sent; cancel again, edit and cancel after are 409', async () => {
    const r = await schedule(sa(), FAMILIES, atSchedule(2, '15:00'));
    const c = await http(sa(), 'POST', `/announcements/${r.json.id}/cancel`);
    expect([c.status, c.json.status]).toEqual([201, 'cancelled']);
    expect(c.json.schedule.cancelledAt).toBeTruthy();
    await tick(await dueAt(r.json.id));
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('cancelled');
    for (const [method, path, body] of [
      ['POST', `/announcements/${r.json.id}/cancel`, undefined],
      ['PATCH', `/announcements/${r.json.id}`, { message: message() }],
    ] as const) {
      const x = await http(sa(), method, path, body);
      expect([x.status, x.code, x.detail?.status]).toEqual([409, 'COMM.ANNOUNCEMENT_NOT_SCHEDULED', 'cancelled']);
    }
    const audits = await auditRows('announcement.schedule_cancelled', r.json.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(m.superAdmin.id);
    expect(await auditRows('announcement.sent', r.json.id)).toHaveLength(0);
  });

  it('edit before the fire changes what is sent: message, audience and time', async () => {
    const r = await schedule(sa(), FAMILIES, atSchedule(2, '16:00'));
    const oldDue = await dueAt(r.json.id);
    const e = await http(sa(), 'PATCH', `/announcements/${r.json.id}`, {
      audience: TEACHERS,
      message: message({ title: { ar: 'تعديل', en: 'Edited' }, body: { ar: 'نص معدل', en: 'Edited body' } }),
      schedule: atSchedule(2, '17:00'),
    });
    expect(e.status).toBe(200);
    expect(e.json).toMatchObject({ status: 'scheduled', audience: { who: 'teachers' } });
    expect(e.json.counts.targeted).toBe((await teachersOfOrg()).length);
    const newDue = await dueAt(r.json.id);
    expect(newDue.getTime()).toBe(oldDue.getTime() + 3_600_000);
    expect((await tick(oldDue)).fired).toBe(0); // the old time no longer fires it
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    await tick(newDue);
    const items = await itemsOf(r.json.id);
    expect(items.map((i) => i.recipientId).sort()).toEqual(await teachersOfOrg());
    expect(JSON.stringify(items[0]!.variables)).toContain('نص معدل'); // teachers' locale is Arabic
    const upd = await auditRows('announcement.schedule_updated', r.json.id);
    expect(upd).toHaveLength(1);
    expect(upd[0]!.before).toMatchObject({ audience: { who: 'families' } });
    // after it went out: 409
    for (const [method, path, body] of [['PATCH', `/announcements/${r.json.id}`, { message: message() }], ['POST', `/announcements/${r.json.id}/cancel`, undefined]] as const) {
      const x = await http(sa(), method, path, body);
      expect([x.status, x.code, x.detail?.status]).toEqual([409, 'COMM.ANNOUNCEMENT_NOT_SCHEDULED', 'sent']);
    }
  });

  it('edit re-validates: an edit into the past, the quiet hours or an out-of-scope audience is refused and changes nothing', async () => {
    const sup = m.supervisors[2]!.subject;
    const r = await schedule(sup, FAMILIES, atSchedule(2, '12:00'));
    const stored = async () => (await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).sendAt!.getTime();
    const was = await stored();
    expect((await http(sup, 'PATCH', `/announcements/${r.json.id}`, { schedule: { mode: 'at', at: new Date(Date.now() - DAY).toISOString() } })).code).toBe('COMM.ANNOUNCEMENT_SCHEDULE_INVALID');
    expect((await http(sup, 'PATCH', `/announcements/${r.json.id}`, { schedule: { mode: 'local', localDate: localDateAhead(3), localTime: '02:00' } })).code).toBe('COMM.ANNOUNCEMENT_QUIET_HOURS');
    expect((await http(sup, 'PATCH', `/announcements/${r.json.id}`, { audience: TEACHERS })).code).toBe('COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN');
    expect((await http(sup, 'PATCH', `/announcements/${r.json.id}`, {})).status).toBe(400);
    expect((await http(sup, 'PATCH', `/announcements/${r.json.id}`, { status: 'sent' })).status).toBe(400);
    expect(await stored()).toBe(was);
    await http(sup, 'POST', `/announcements/${r.json.id}/cancel`);
  });

  it('edit to "send now" delivers at once; it cannot be edited again', async () => {
    const r = await schedule(sa(), FAMILIES, atSchedule(2, '18:00'));
    const e = await http(sa(), 'PATCH', `/announcements/${r.json.id}`, { schedule: { mode: 'now' } });
    expect([e.status, e.json.status, e.json.schedule.mode]).toEqual([200, 'sent', 'now']);
    expect((await itemsOf(r.json.id)).length).toBe((await contactsOfOrg()).length);
    expect((await http(sa(), 'PATCH', `/announcements/${r.json.id}`, { message: message() })).code).toBe('COMM.ANNOUNCEMENT_NOT_SCHEDULED');
  });

  it('edit / cancel racing the worker: whoever claims first wins, the other gets 409, and nothing is sent twice', async () => {
    const r = await schedule(sa(), FAMILIES, atSchedule(2, '19:00'));
    const due = await dueAt(r.json.id);
    const [t, c] = await Promise.all([tick(due), http(sa(), 'POST', `/announcements/${r.json.id}/cancel`)]);
    const row = await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } });
    const n = (await itemsOf(r.json.id)).length;
    if (c.status === 201) {
      expect([row.status, n, t.fired]).toEqual(['cancelled', 0, 0]);
    } else {
      expect([c.status, c.code, row.status]).toEqual([409, 'COMM.ANNOUNCEMENT_NOT_SCHEDULED', 'sent']);
      expect(n).toBe((await contactsOfOrg()).length);
    }
  });
});

describe('G. the audience is resolved at fire time, under the creator\'s CURRENT scope', () => {
  const learnersOf = async (supervisorId: string) =>
    (await g.prisma.learnerSupervision.findMany({ where: { supervisorId }, select: { learnerId: true } })).map((l) => l.learnerId);
  const familiesOfSup = (id: string) => m.families.filter((f) => f.children.some((c) => c.supervisorId === id));

  it('a supervisor who lost a family before the fire sends only to what she supervises then (the estimate was informational)', async () => {
    const sup = m.supervisors[0]!;
    const mine = familiesOfSup(sup.id);
    expect(mine.length).toBeGreaterThan(1);
    const r = await schedule(sup.subject, FAMILIES, atSchedule(2, '12:30', { acceptQuietShift: true }));
    expect(r.json.counts.targeted).toBe(mine.length);
    // one family moves to another supervisor
    const lost = mine[0]!;
    const other = m.supervisors.find((s) => s.id !== sup.id && !familiesOfSup(s.id).some((f) => f.id === lost.id))!;
    await supervise(g.prisma, other.id, lost.children.map((c) => c.id));
    await tick(await dueAt(r.json.id));
    const got = (await itemsOf(r.json.id)).map((i) => i.recipientId);
    expect(got).not.toContain(lost.parent.id);
    expect(new Set(got)).toEqual(new Set(mine.slice(1).map((f) => f.parent.id)));
    const row = await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } });
    expect([row.status, row.targeted]).toEqual(['sent', mine.length - 1]);
    // back to the original assignment
    await supervise(g.prisma, sup.id, lost.children.map((c) => c.id));
  });

  it('a supervisor who lost every student before the fire: nothing is sent, status skipped, audited', async () => {
    const sup = m.supervisors[1]!;
    const mine = await learnersOf(sup.id);
    const r = await schedule(sup.subject, FAMILIES, atSchedule(2, '12:45', { acceptQuietShift: true }));
    expect(r.status).toBe(201);
    const saved = await g.prisma.learnerSupervision.findMany({ where: { supervisorId: sup.id } });
    // The group-integrity trigger refuses a partial move; the test setup bypasses it (session_replication_role) on purpose.
    const bypass = async (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
      g.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
        await fn(tx);
      });
    await bypass((tx) => tx.learnerSupervision.deleteMany({ where: { supervisorId: sup.id } }));
    await tick(await dueAt(r.json.id));
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('skipped');
    const a = await auditRows('announcement.skipped', r.json.id);
    expect(a).toHaveLength(1);
    expect(a[0]!.after).toMatchObject({ reason: expect.stringMatching(/audience_empty|creator_out_of_scope/) });
    expect(await auditRows('announcement.sent', r.json.id)).toHaveLength(0);
    await bypass((tx) => tx.learnerSupervision.createMany({ data: saved }));
    expect(await learnersOf(sup.id)).toHaveLength(mine.length);
  });

  it('an inactive creator sends nothing: status skipped (creator_inactive)', async () => {
    const mgr = m.operationsManager;
    const r = await schedule(mgr.subject, FAMILIES, atSchedule(2, '12:15', { acceptQuietShift: true }));
    expect(r.status).toBe(201);
    await g.prisma.staff.update({ where: { id: mgr.id }, data: { isActive: false, leftAt: new Date() } });
    try {
      await tick(await dueAt(r.json.id));
    } finally {
      await g.prisma.staff.update({ where: { id: mgr.id }, data: { isActive: true, leftAt: null } });
    }
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('skipped');
    expect((await auditRows('announcement.skipped', r.json.id))[0]!.after).toMatchObject({ reason: 'creator_inactive' });
  });

  it('the per-family limit (3 per 24 h) is applied when it fires; managers stay exempt', async () => {
    const sup = m.supervisors[3]!;
    const fams = familiesOfSup(sup.id);
    expect(fams.length).toBeGreaterThan(0);
    const r = await schedule(sup.subject, FAMILIES, atSchedule(2, '13:15', { acceptQuietShift: true }));
    expect(r.status).toBe(201);
    // the same supervisor sends three announcements now: her families are at the limit when the scheduled one fires
    for (let i = 0; i < 3; i++) {
      expect((await http(sup.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() })).status).toBe(201);
    }
    await tick(await dueAt(r.json.id));
    expect(await itemsOf(r.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } })).status).toBe('skipped');
    expect((await auditRows('announcement.skipped', r.json.id))[0]!.after).toMatchObject({ reason: 'rate_limited' });
    // a manager's scheduled send is exempt from the same limit
    const mgr = await schedule(m.operationsManager.subject, FAMILIES, atSchedule(2, '13:30', { acceptQuietShift: true }));
    await tick(await dueAt(mgr.json.id));
    expect((await itemsOf(mgr.json.id)).length).toBe((await contactsOfOrg()).length);
  });
});

describe('G2. on-time grace and chronological processing', () => {
  it('a worker fire 1.5 s after the due instant is on time: exact due instant, firedLate 0', async () => {
    const r = await schedule(m.superAdmin.subject, FAMILIES, { mode: 'local', localDate: localDateAhead(4), localTime: '18:00' });
    const due = await dueAt(r.json.id);
    await tick(new Date(due.getTime() + 1500));
    const items = await itemsOf(r.json.id);
    expect(items.length).toBe((await contactsOfOrg()).length);
    const earliest = items.filter((i) => i.visibleAt.getTime() === due.getTime());
    expect(earliest.length).toBeGreaterThan(0);
    for (const i of items) expect(i.visibleAt.getTime()).toBeGreaterThanOrEqual(due.getTime());
    expect(((await auditRows('announcement.sent', r.json.id))[0]!.after as { firedLate: number }).firedLate).toBe(0);
  });

  it('several due campaigns of one supervisor: the earliest send_at wins the per-family limit, whatever the creation order', async () => {
    const sup = m.supervisors[2]!;
    for (let i = 0; i < 2; i++) {
      expect((await http(sup.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() })).status).toBe(201);
    }
    const later = await schedule(sup.subject, FAMILIES, atSchedule(3, '12:00', { acceptQuietShift: true })); // created first, due later
    const earlier = await schedule(sup.subject, FAMILIES, atSchedule(3, '11:00', { acceptQuietShift: true }));
    const t = await tick(new Date((await dueAt(later.json.id)).getTime() + 1000));
    expect(t.fired).toBe(2);
    expect((await itemsOf(earlier.json.id)).length).toBeGreaterThan(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: earlier.json.id } })).status).toBe('sent');
    expect(await itemsOf(later.json.id)).toHaveLength(0);
    expect((await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: later.json.id } })).status).toBe('skipped');
  });
});

describe('H. list, log and audit', () => {
  it('?status=scheduled lists the waiting campaigns within each role\'s visibility; log rows carry the status and sendAt', async () => {
    const sup = m.supervisors[2]!;
    const mine = await schedule(sup.subject, FAMILIES, atSchedule(5, '12:00', { acceptQuietShift: true }));
    const peer = await schedule(m.supervisors[0]!.subject, FAMILIES, atSchedule(5, '12:05', { acceptQuietShift: true }));
    const ops = await schedule(m.operationsManager.subject, FAMILIES, atSchedule(5, '12:10', { acceptQuietShift: true }));
    const tm = await schedule(m.teachersManager.subject, TEACHERS, atSchedule(5, '12:15', { acceptQuietShift: true }));
    const ids = async (who: string, q = '?status=scheduled&limit=50') => ((await http(who, 'GET', `/announcements${q}`)).json as Array<{ id: string; status: string }>);
    const sup1 = await ids(sup.subject);
    expect(sup1.map((c) => c.id)).toContain(mine.json.id);
    expect(sup1.map((c) => c.id)).not.toContain(peer.json.id);
    expect(sup1.every((c) => c.status === 'scheduled')).toBe(true);
    const opsList = (await ids(m.operationsManager.subject)).map((c) => c.id);
    expect(opsList).toEqual(expect.arrayContaining([mine.json.id, peer.json.id, ops.json.id]));
    expect(opsList).not.toContain(tm.json.id);
    expect((await ids(m.teachersManager.subject)).map((c) => c.id)).not.toContain(ops.json.id);
    const all = (await ids(m.superAdmin.subject)).map((c) => c.id);
    expect(all).toEqual(expect.arrayContaining([mine.json.id, peer.json.id, ops.json.id, tm.json.id]));
    expect((await http(m.superAdmin.subject, 'GET', '/announcements?status=bogus')).status).toBe(400);
    const log = await http(m.superAdmin.subject, 'GET', '/announcements/log?kind=announcement&limit=50');
    const row = (log.json.entries as Array<{ id: string; status: string; sendAt: string | null }>).find((e) => e.id === mine.json.id)!;
    expect([row.status, row.sendAt]).toEqual(['scheduled', (await dueAt(mine.json.id)).toISOString()]);
    for (const c of [mine, peer, ops, tm]) await http(m.superAdmin.subject, 'POST', `/announcements/${c.json.id}/cancel`);
    const cancelled = await ids(m.superAdmin.subject, '?status=cancelled&limit=50');
    expect(cancelled.map((c) => c.id)).toEqual(expect.arrayContaining([mine.json.id, tm.json.id]));
  });

  it('no scheduled send ever creates a marketing item', async () => {
    expect(await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', NOT: { category: 'announcement' } } })).toBe(0);
    expect(await g.prisma.notificationItem.count({ where: { category: 'marketing' } })).toBe(0);
  });
});
