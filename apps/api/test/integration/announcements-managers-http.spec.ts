/**
 * Department managers send announcements and post stories to their own audience (owner decision 2026-12-14), over REAL
 * HTTP: the Nest app on a real port, real bearer tokens, the real schema, the seeded organization.
 *
 *   A. Operations manager: all families only (never teachers); everyone / teachers / payType 403; every send route
 *   B. Teachers manager: all teachers only (never families); everyone / families / payType 403; every send route
 *   C. Sales manager, finance, academic: refused on every send route (reads keep working for a manager)
 *   D. an admin with no learners, a parent, a teacher, a backup, no token: refused
 *   E. supervisor and super admin unchanged
 *   F. the sent log: a manager reads his own sends plus his department's, never another department's; the super admin all
 *   G. stories: each role's broadcast rule
 *
 * Synthetic people only.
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
const PASSWORD = 'pd72-mgr-spec-password-1';
const DOMAIN = 'pd72mgr.qa.jawwid.test';
const OTHER_DOMAIN = 'pd72mgrother.qa.jawwid.test';
const SLUG = 'pd72m-';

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

let otherOrgId: string;
let otherSuper: string;
let financeSubject: string;
let academicSubject: string;

async function cleanup() {
  await g.prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(g.prisma);
  for (const d of [DOMAIN, OTHER_DOMAIN]) await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${d}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
}

beforeAll(async () => {
  await g.prisma.$connect();
  await cleanup();

  orgId = randomUUID();
  otherOrgId = randomUUID();
  for (const id of [orgId, otherOrgId]) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.organization (id, slug, display_name) values ('${id}'::uuid, '${SLUG}${id.slice(0, 8)}', 'PD-72 announcements QA academy')`,
    );
  }
  await addStaff(`owner@${DOMAIN}`, 'super_admin', orgId, 'QA Organization Owner');
  otherSuper = `owner@${OTHER_DOMAIN}`;
  await addStaff(otherSuper, 'super_admin', otherOrgId, 'QA Other Organization Owner');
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


const contactsOfOrg = async () =>
  (await g.prisma.contact.findMany({ where: { organizationId: orgId, isActive: true, canMessage: true }, select: { id: true } })).map((c) => c.id).sort();
const teachersOfOrg = async () =>
  (await g.prisma.teacher.findMany({ where: { organizationId: orgId, isActive: true, leftAt: null }, select: { id: true } })).map((t) => t.id).sort();
const recipientsOf = async (campaignId: string) => (await itemsOf(campaignId)).map((i) => i.recipientId).sort();
const auditRows = (action: string) => g.prisma.auditLog.findMany({ where: { action }, orderBy: { id: 'asc' } });

const FAMILIES = { who: 'families' } as const;
const TEACHERS = { who: 'teachers' } as const;

/** Every send route, with a body that is valid for `audience`; the second element says whether a campaign would be written. */
const sendRoutes = (audience: Record<string, unknown>): Array<[string, string, unknown]> => [
  ['POST', '/announcements/audience/estimate', { audience }],
  ['POST', '/announcements/audience/recipients', { audience }],
  ['POST', '/announcements', { audience, message: message(), idempotencyKey: key() }],
  ['POST', '/announcements/segments', { name: `seg-${randomUUID().slice(0, 8)}`, audience }],
];

describe('A. the Operations manager: all families, never teachers', () => {
  let mgr: string;
  let mgrId: string;
  beforeAll(() => { mgr = m.operationsManager.subject; mgrId = m.operationsManager.id; });

  it('facts: his audience only (families), no teacher count, no pay-type counts', async () => {
    const f = await http(mgr, 'GET', '/announcements/audience/facts');
    expect(f.status).toBe(200);
    expect(f.json).toMatchObject({ scope: 'operations_manager', teachers: 0, families: m.families.length });
    expect(f.json.contacts).toBe((await contactsOfOrg()).length);
    expect(f.json).not.toHaveProperty('payTypes');
    expect(f.json).not.toHaveProperty('rateLimit');
  });

  it('estimate: every family contact of the organization; no teacher', async () => {
    const e = await http(mgr, 'POST', '/announcements/audience/estimate', { audience: FAMILIES });
    expect(e.status).toBe(201);
    expect(e.json.matched).toBe((await contactsOfOrg()).length);
    expect(e.json).not.toHaveProperty('skippedRateLimited');
  });

  it('create: reaches every family contact and no teacher; category announcement only; logged with him as the sender', async () => {
    const r = await http(mgr, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ createdBy: { id: mgrId }, status: 'sent' });
    expect(r.json).not.toHaveProperty('skippedRateLimited');
    const items = await itemsOf(r.json.id);
    expect(items.map((i) => i.recipientId).sort()).toEqual(await contactsOfOrg());
    expect(items.every((i) => i.category === 'announcement')).toBe(true);
    expect(items.some((i) => m.teachers.some((t) => t.id === i.recipientId))).toBe(false);
    expect(await g.prisma.notificationItem.count({ where: { refs: { path: ['campaignId'], equals: r.json.id }, category: 'marketing' } })).toBe(0);
    const row = await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: r.json.id } });
    expect(row.createdBy).toBe(mgrId);
    const audits = (await auditRows('announcement.sent')).filter((a) => a.entityId === r.json.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(mgrId);
    expect(audits[0]!.after).toMatchObject({ scope: 'operations_manager', category: 'announcement' });
  });

  it('plan / children / country filters narrow inside the families', async () => {
    const e = await http(mgr, 'POST', '/announcements/audience/estimate', { audience: { who: 'families', planMonths: [1, 3, 6, 12], children: [1, 2, 3, 4], countries: ['AE'] } });
    expect(e.status).toBe(201);
    expect(e.json.matched).toBeLessThanOrEqual((await contactsOfOrg()).length);
  });

  it.each([['teachers', TEACHERS], ['everyone', { who: 'everyone' }], ['teachers by pay type', { who: 'teachers', payType: 'shift' }]])(
    'refused on every audience route: %s -> 403 COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN, nothing written',
    async (_n, audience) => {
      const before = await g.prisma.announcementCampaign.count();
      for (const [method, path, body] of sendRoutes(audience as Record<string, unknown>)) {
        const r = await http(mgr, method, path, body);
        expect([path, r.status, r.code]).toEqual([path, 403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
      }
      expect(await g.prisma.announcementCampaign.count()).toBe(before);
      expect(await auditRows('announcement.paytype_read')).toHaveLength(0);
    },
  );

  it('recipients list is the super admin\'s: 403 even for families', async () => {
    const r = await http(mgr, 'POST', '/announcements/audience/recipients', { audience: FAMILIES });
    expect([r.status, r.code]).toEqual([403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
  });

  it('test send reaches only him', async () => {
    const before = await announcementItems();
    const r = await http(mgr, 'POST', '/announcements/test', { message: message(), recipientId: m.teachers[0]!.id });
    expect(r.status).toBe(201);
    expect(await announcementItems()).toBe(before + 1);
    expect(await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', recipientId: mgrId } })).toBeGreaterThanOrEqual(1);
  });

  it('no per-family rate limit: four sends in a row all reach every family', async () => {
    const all = await contactsOfOrg();
    for (let i = 0; i < 4; i++) {
      const r = await http(mgr, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() });
      expect(r.status).toBe(201);
      expect(r.json.counts.targeted).toBe(all.length);
    }
  });

  it('a manager\'s sends do not use up the supervisors\' per-family allowance', async () => {
    const sup = m.supervisors[0]!;
    const e = await http(sup.subject, 'POST', '/announcements/audience/estimate', { audience: FAMILIES });
    expect(e.status).toBe(201);
    expect(e.json.skippedRateLimited).toBe(0);
  });

  it('saved segments and templates: his own, private, re-clamped at use time', async () => {
    const seg = await http(mgr, 'POST', '/announcements/segments', { name: 'mine', audience: FAMILIES });
    expect(seg.status).toBe(201);
    expect(seg.json).toMatchObject({ scope: 'own', createdBy: { id: mgrId } });
    expect((await http(mgr, 'POST', '/announcements/segments', { name: 'bad', audience: TEACHERS })).status).toBe(403);
    expect(((await http(mgr, 'GET', '/announcements/segments')).json as Array<{ id: string }>).map((x) => x.id)).toEqual([seg.json.id]);
    expect(((await http(m.superAdmin.subject, 'GET', '/announcements/segments')).json as Array<{ id: string }>).map((x) => x.id)).not.toContain(seg.json.id);
    expect(((await http(m.teachersManager.subject, 'GET', '/announcements/segments')).json as unknown[])).toEqual([]);
    expect((await http(m.teachersManager.subject, 'PATCH', `/announcements/segments/${seg.json.id}`, { name: 'x' })).status).toBe(404);
    // a stale / forged stored filter that would widen his reach is refused at use time
    const org = (await g.prisma.staff.findUniqueOrThrow({ where: { id: mgrId }, select: { organizationId: true } })).organizationId;
    const forged = await g.prisma.announcementSegment.create({ data: { organizationId: org, createdBy: mgrId, scope: 'own', name: 'forged', audience: { who: 'everyone', planMonths: [], children: [], countries: [] } } });
    const stored = (await http(mgr, 'GET', '/announcements/segments')).json.find((x: { id: string }) => x.id === forged.id);
    const used = await http(mgr, 'POST', '/announcements/audience/estimate', { audience: stored.audience });
    expect([used.status, used.code]).toEqual([403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
    const tpl = await http(mgr, 'POST', '/announcements/templates', { name: 'tpl', message: message() });
    expect(tpl.status).toBe(201);
    expect(tpl.json.scope).toBe('own');
    expect(((await http(m.superAdmin.subject, 'GET', '/announcements/templates')).json as Array<{ id: string }>).map((x) => x.id)).not.toContain(tpl.json.id);
  });

  it('idempotency: a repeated key is his own campaign; another sender\'s key is refused', async () => {
    const k = key();
    const a = await http(mgr, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: k });
    const b = await http(mgr, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: k });
    expect([a.status, b.status, b.json.id]).toEqual([201, 201, a.json.id]);
    const other = await http(m.supervisors[0]!.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: k });
    expect([other.status, other.code]).toEqual([400, 'COMM.ANNOUNCEMENT_KEY_INVALID']);
  });
});

describe('B. the Teachers manager: all teachers, never families', () => {
  let mgr: string;
  let mgrId: string;
  beforeAll(() => { mgr = m.teachersManager.subject; mgrId = m.teachersManager.id; });

  it('facts: teachers only; no family numbers, no pay-type counts, no pay audit', async () => {
    const f = await http(mgr, 'GET', '/announcements/audience/facts');
    expect(f.status).toBe(200);
    expect(f.json).toMatchObject({ scope: 'teachers_manager', families: 0, contacts: 0, teachers: (await teachersOfOrg()).length });
    expect(f.json).not.toHaveProperty('payTypes');
    expect(await auditRows('announcement.paytype_read')).toHaveLength(0);
  });

  it('create: reaches every active teacher and no family contact; announcement category; logged with him as the sender', async () => {
    const e = await http(mgr, 'POST', '/announcements/audience/estimate', { audience: TEACHERS });
    expect(e.status).toBe(201);
    expect(e.json.matched).toBe((await teachersOfOrg()).length);
    const r = await http(mgr, 'POST', '/announcements', { audience: TEACHERS, message: message(), idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(r.json.createdBy.id).toBe(mgrId);
    expect(await recipientsOf(r.json.id)).toEqual(await teachersOfOrg());
    expect((await itemsOf(r.json.id)).every((i) => i.category === 'announcement')).toBe(true);
    expect(await g.prisma.notificationItem.count({ where: { refs: { path: ['campaignId'], equals: r.json.id }, category: 'marketing' } })).toBe(0);
    const audits = (await auditRows('announcement.sent')).filter((a) => a.entityId === r.json.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(mgrId);
    expect(audits[0]!.after).toMatchObject({ scope: 'teachers_manager' });
    expect(await auditRows('announcement.paytype_read')).toHaveLength(0);
  });

  it.each([['families', FAMILIES], ['everyone', { who: 'everyone' }], ['teachers by pay type', { who: 'teachers', payType: 'hourly' }], ['teachers by pay type (shift)', { who: 'teachers', payType: 'shift' }]])(
    'refused on every audience route: %s -> 403 COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN, nothing written, no pay read',
    async (_n, audience) => {
      const before = await g.prisma.announcementCampaign.count();
      for (const [method, path, body] of sendRoutes(audience as Record<string, unknown>)) {
        const r = await http(mgr, method, path, body);
        expect([path, r.status, r.code]).toEqual([path, 403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
      }
      expect(await g.prisma.announcementCampaign.count()).toBe(before);
      expect(await auditRows('announcement.paytype_read')).toHaveLength(0);
    },
  );

  it('test send reaches only him; segments and templates are his own and re-clamped', async () => {
    const before = await announcementItems();
    expect((await http(mgr, 'POST', '/announcements/test', { message: message() })).status).toBe(201);
    expect(await announcementItems()).toBe(before + 1);
    const seg = await http(mgr, 'POST', '/announcements/segments', { name: 'mine', audience: TEACHERS });
    expect([seg.status, seg.json.scope]).toEqual([201, 'own']);
    expect(((await http(m.operationsManager.subject, 'GET', '/announcements/segments')).json as Array<{ id: string }>).map((x) => x.id)).not.toContain(seg.json.id);
    expect((await http(mgr, 'POST', '/announcements/templates', { name: 't', message: message() })).status).toBe(201);
  });
});

describe('C. every other manager and staff role is refused on every send route', () => {
  const everyRoute = (): Array<[string, string, unknown]> => [
    ['GET', '/announcements/audience/facts', undefined],
    ...sendRoutes(FAMILIES),
    ['POST', '/announcements/test', { message: message() }],
    ['GET', '/announcements/segments', undefined],
    ['GET', '/announcements/templates', undefined],
    ['POST', '/announcements/templates', { name: 't', message: message() }],
  ];
  it.each([
    ['the Sales manager', () => m.salesManager.subject],
    ['finance staff', () => financeSubject],
    ['academic staff', () => academicSubject],
    ['an admin with no learners', () => m.teacherSupervisors[0]!.subject],
    ['a backup', () => m.backups[0]!.subject],
    ['a teacher', () => m.teachers[0]!.subject],
    ['a parent', () => m.families[0]!.parent.subject],
  ])('%s: 403 COMM.ANNOUNCEMENT_FORBIDDEN (or the permission layer) on every route, nothing written', async (_n, who) => {
    const campaigns = await g.prisma.announcementCampaign.count();
    const items = await announcementItems();
    for (const [method, path, body] of everyRoute()) {
      const r = await http(who(), method, path, body);
      expect([method, path, r.status]).toEqual([method, path, 403]);
    }
    expect(await g.prisma.announcementCampaign.count()).toBe(campaigns);
    expect(await announcementItems()).toBe(items);
  });

  it('the Sales manager is exactly COMM.ANNOUNCEMENT_FORBIDDEN, and still reads the log', async () => {
    const r = await http(m.salesManager.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() });
    expect([r.status, r.code]).toEqual([403, 'COMM.ANNOUNCEMENT_FORBIDDEN']);
    expect((await http(m.salesManager.subject, 'GET', '/announcements/log')).status).toBe(200);
  });

  it('no token: 401 on every route', async () => {
    for (const [method, path, body] of everyRoute()) expect([path, (await http(null, method, path, body)).status]).toEqual([path, 401]);
  });
});

describe('E. supervisor and super admin are unchanged', () => {
  it('a supervisor sends to her own families only; teachers / everyone 403', async () => {
    const sup = m.supervisors[0]!;
    const mine = new Set(m.families.filter((f) => f.children.some((c) => c.supervisorId === sup.id)).map((f) => f.parent.id));
    const r = await http(sup.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(new Set(await recipientsOf(r.json.id))).toEqual(mine);
    expect((await http(sup.subject, 'GET', '/announcements/audience/facts')).json.scope).toBe('supervisor');
    for (const audience of [TEACHERS, { who: 'everyone' }]) {
      expect((await http(sup.subject, 'POST', '/announcements/audience/estimate', { audience })).code).toBe('COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN');
    }
  });

  it('the super admin reaches everyone, any audience, pay-type counts in facts', async () => {
    const sa = m.superAdmin.subject;
    const r = await http(sa, 'POST', '/announcements', { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(await recipientsOf(r.json.id)).toEqual([...(await contactsOfOrg()), ...(await teachersOfOrg())].sort());
    const f = await http(sa, 'GET', '/announcements/audience/facts');
    expect(f.json.scope).toBe('org');
    expect(f.json).toHaveProperty('payTypes');
    expect((await http(sa, 'POST', '/announcements/audience/recipients', { audience: TEACHERS })).status).toBe(201);
  });
});

describe('F. the sent log: a manager reads his own sends plus his department\'s', () => {
  it('Operations manager: own + his supervisors\'; Teachers manager: not Operations\'; super admin: all', async () => {
    const ops = m.operationsManager;
    const tm = m.teachersManager;
    const sup = m.supervisors[0]!;
    const own = (await http(ops.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() })).json.id as string;
    const supSent = (await http(sup.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() })).json.id as string;
    const tmSent = (await http(tm.subject, 'POST', '/announcements', { audience: TEACHERS, message: message(), idempotencyKey: key() })).json.id as string;
    const saSent = (await http(m.superAdmin.subject, 'POST', '/announcements', { audience: FAMILIES, message: message(), idempotencyKey: key() })).json.id as string;

    const opsLog = await http(ops.subject, 'GET', '/announcements/log?limit=50');
    expect(opsLog.json.scope).toBe('department');
    const opsIds = (opsLog.json.entries as Array<{ id: string }>).map((e) => e.id);
    expect(opsIds).toEqual(expect.arrayContaining([own, supSent]));
    expect(opsIds).not.toContain(tmSent);
    expect(opsIds).not.toContain(saSent);
    expect((await http(ops.subject, 'GET', '/announcements/log/senders')).json.senders.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([ops.id, sup.id]));
    expect(((await http(ops.subject, 'GET', `/announcements/log?senderId=${ops.id}`)).json.entries as Array<{ id: string }>).map((e) => e.id)).toContain(own);
    expect((await http(ops.subject, 'GET', `/announcements/${own}`)).status).toBe(200);
    expect((await http(ops.subject, 'GET', `/announcements/${tmSent}`)).status).toBe(404);
    expect(((await http(ops.subject, 'GET', '/announcements')).json as Array<{ id: string }>).map((c) => c.id)).toEqual(expect.arrayContaining([own, supSent]));

    const tmLog = await http(tm.subject, 'GET', '/announcements/log?limit=50');
    const tmIds = (tmLog.json.entries as Array<{ id: string }>).map((e) => e.id);
    expect(tmIds).toContain(tmSent);
    for (const other of [own, supSent, saSent]) expect(tmIds).not.toContain(other);
    expect((await http(tm.subject, 'GET', `/announcements/${own}`)).status).toBe(404);
    expect((await http(tm.subject, 'GET', `/announcements/log?senderId=${ops.id}`)).status).toBe(404);

    const saLog = await http(m.superAdmin.subject, 'GET', '/announcements/log?limit=50');
    expect(saLog.json.scope).toBe('org');
    expect((saLog.json.entries as Array<{ id: string }>).map((e) => e.id)).toEqual(expect.arrayContaining([own, supSent, tmSent, saSent]));
    expect((await http(sup.subject, 'GET', '/announcements/log')).json.scope).toBe('own');
  });
});

describe('G. stories: the broadcast rule of each role', () => {
  const post = (who: string, audiences: unknown[]) => http(who, 'POST', '/stories', { body: 'hello', audiences });
  const publish = async (who: string, audiences: unknown[]) => {
    const d = await post(who, audiences);
    expect(d.status).toBe(201);
    expect((await http(who, 'POST', `/stories/${d.json.id}/publish`)).status).toBe(201);
    return (await g.prisma.storyRecipient.findMany({ where: { storyId: d.json.id } })).map((r) => r.actorId).sort();
  };
  const refused = async (who: string, audiences: unknown[]) => {
    const r = await post(who, audiences);
    expect([JSON.stringify(audiences), r.status, r.code]).toEqual([JSON.stringify(audiences), 400, 'COMM.STORY_AUDIENCE_INVALID']);
  };
  const seg = (who: 'families' | 'teachers' | 'everyone') => [{ kind: 'segment', filter: { who, planMonths: [], children: [], countries: [] } }];

  it('Operations manager: families only (every contact); teachers, everyone and class groups are refused', async () => {
    const mgr = m.operationsManager.subject;
    expect(await publish(mgr, [{ kind: 'all_families' }])).toEqual(await contactsOfOrg());
    expect(await publish(mgr, seg('families'))).toEqual(await contactsOfOrg());
    await refused(mgr, [{ kind: 'all_teachers' }]);
    await refused(mgr, [{ kind: 'teacher', refId: m.teachers[0]!.id }]);
    await refused(mgr, seg('teachers'));
    await refused(mgr, seg('everyone'));
    const facts = await http(mgr, 'GET', '/stories/audience/facts');
    expect(facts.json).toMatchObject({ teachers: 0, families: m.families.length });
    const f1 = m.families[0]!;
    expect(await publish(mgr, [{ kind: 'family', refId: f1.id }])).toEqual([f1.parent.id]);
  });

  it('Teachers manager: teachers only; families, a family, everyone are refused', async () => {
    const mgr = m.teachersManager.subject;
    expect(await publish(mgr, [{ kind: 'all_teachers' }])).toEqual(await teachersOfOrg());
    expect(await publish(mgr, seg('teachers'))).toEqual(await teachersOfOrg());
    expect(await publish(mgr, [{ kind: 'teacher', refId: m.teachers[0]!.id }])).toEqual([m.teachers[0]!.id]);
    await refused(mgr, [{ kind: 'all_families' }]);
    await refused(mgr, seg('families'));
    await refused(mgr, seg('everyone'));
    await refused(mgr, [{ kind: 'family', refId: m.families[0]!.id }]);
    await refused(mgr, [{ kind: 'contact', refId: m.families[0]!.parent.id }]);
    const facts = await http(mgr, 'GET', '/stories/audience/facts');
    expect(facts.json).toMatchObject({ families: 0, contacts: 0 });
    expect(facts.json.teachers).toBe((await teachersOfOrg()).length);
  });

  it('an admin with no learners can no longer broadcast: every broadcast clause is refused', async () => {
    const who = m.teacherSupervisors[0]!.subject;
    await refused(who, [{ kind: 'all_families' }]);
    await refused(who, [{ kind: 'all_teachers' }]);
    await refused(who, seg('families'));
    await refused(who, seg('teachers'));
    await refused(who, seg('everyone'));
  });

  it('a backup (coverage staff, no learners) is refused the same way', async () => {
    await refused(m.backups[0]!.subject, [{ kind: 'all_families' }]);
    await refused(m.backups[0]!.subject, seg('everyone'));
  });

  it('a supervisor is unchanged: her own families', async () => {
    const sup = m.supervisors[0]!;
    const mine = new Set(m.families.filter((f) => f.children.some((c) => c.supervisorId === sup.id)).map((f) => f.parent.id));
    expect(new Set(await publish(sup.subject, [{ kind: 'all_families' }]))).toEqual(mine);
    await refused(sup.subject, [{ kind: 'all_teachers' }]);
  });

  it('the super admin is unchanged: everyone', async () => {
    const sa = m.superAdmin.subject;
    expect(await publish(sa, [{ kind: 'all_families' }])).toEqual(await contactsOfOrg());
    expect(await publish(sa, [{ kind: 'all_teachers' }])).toEqual(await teachersOfOrg());
    expect((await publish(sa, seg('everyone'))).length).toBe((await contactsOfOrg()).length + (await teachersOfOrg()).length);
  });

  it('the Sales manager keeps today\'s story behaviour (flagged for the owner)', async () => {
    const sales = m.salesManager.subject;
    expect(await publish(sales, [{ kind: 'all_families' }])).toEqual(await contactsOfOrg());
    expect(await publish(sales, [{ kind: 'all_teachers' }])).toEqual(await teachersOfOrg());
  });

  it('the story shows in the sent log of its sender and of his department manager', async () => {
    const log = await http(m.operationsManager.subject, 'GET', '/announcements/log?kind=story&limit=50');
    expect((log.json.entries as Array<{ sender: { id: string } }>).some((e) => e.sender.id === m.operationsManager.id)).toBe(true);
  });
});
