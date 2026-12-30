/**
 * PD-72 announcements PHASE 2 (saved segments, templates, teachers pay-type filter, recipients list) over REAL HTTP: the Nest app on a real port, real bearer tokens, the real schema.
 *
 *   a. the super admin: segments and templates CRUD, payType estimate / create, recipients list, facts payTypes
 *   b. every other caller is refused on EVERY new route (401 / 403) and nothing is written
 *   c. a supervisor: her private segments / templates, a stale saved filter re-clamped, payType and recipients 403
 *   d. another organization's super admin never sees this organization's saved items
 *   e. no response and no audit row carries a pay figure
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
const PASSWORD = 'pd72p2-http-spec-password-1';
const DOMAIN = 'pd72p2http.qa.jawwid.test';
const OTHER_DOMAIN = 'pd72p2httpother.qa.jawwid.test';
const SLUG = 'pd72p2h-';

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
  await g.prisma.$executeRawUnsafe(`truncate chat.teacher_pay_terms`);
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

  // Pay terms: teacher 0 shift, teacher 1 hourly, the rest none (unknown). Synthetic amounts.
  for (const [i, type] of [[0, 'shift'], [1, 'hourly']] as const) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, ${type === 'shift' ? 'monthly_amount' : 'hourly_rate'}, reason, created_by)
       values ($1::uuid, $2::uuid, chat.academy_month(now()), $3, 'EGP', ${type === 'shift' ? '4321.17' : '87.65'}, 'qa', $4::uuid)`,
      orgId, m.teachers[i]!.id, type, m.superAdmin.id,
    );
  }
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


const AMOUNTS = ['4321.17', '4321', '87.65'];
const noPay = (label: string, v: unknown) => {
  const text = typeof v === 'string' ? v : JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x));
  // An amount counts as a leak only as a whole token: "4321" inside a random id or a timestamp (…-4321-…, …:43.21…)
  // is chance, not a pay figure. The decimal forms ("4321.17", "87.65") are still matched anywhere.
  for (const a of AMOUNTS) {
    const hit = /^\d+$/.test(a) ? new RegExp(`(?<![0-9A-Za-z.\\-])${a}(?![0-9A-Za-z.\\-])`).exec(text) : text.includes(a) ? ([a] as RegExpExecArray) : null;
    expect({ label, leaks: hit ? a : null }).toEqual({ label, leaks: null });
  }
  for (const w of ['monthly_amount', 'hourly_rate', 'currency']) expect({ label, leaks: text.includes(w) ? w : null }).toEqual({ label, leaks: null });
};

describe('a. the super admin over HTTP', () => {
  let sa: string;
  beforeAll(() => { sa = m.superAdmin.subject; });

  it('segments: POST 201 / GET 200 / PATCH 200 / DELETE 200, duplicate 409, invalid 400, unknown 404', async () => {
    const created = await http(sa, 'POST', '/announcements/segments', { name: 'Hourly teachers', audience: { who: 'teachers', payType: 'hourly' } });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ name: 'Hourly teachers', scope: 'org', audience: { who: 'teachers', payType: 'hourly' } });
    const id = created.json.id as string;
    expect((await http(sa, 'POST', '/announcements/segments', { name: 'hourly TEACHERS', audience: { who: 'families' } })).code).toBe('COMM.ANNOUNCEMENT_SAVED_DUPLICATE');
    expect((await http(sa, 'POST', '/announcements/segments', { name: 'x', audience: { who: 'families' } })).status).toBe(201);
    const bad = await http(sa, 'POST', '/announcements/segments', { name: 'y', audience: { who: 'families', payType: 'shift' } });
    expect([bad.status, bad.code]).toEqual([400, 'COMM.ANNOUNCEMENT_AUDIENCE_INVALID']);
    const badName = await http(sa, 'POST', '/announcements/segments', { name: '', audience: { who: 'families' } });
    expect([badName.status, badName.code]).toEqual([400, 'COMM.ANNOUNCEMENT_SAVED_INVALID']);
    const list = await http(sa, 'GET', '/announcements/segments');
    expect(list.status).toBe(200);
    expect((list.json as Array<{ name: string }>).map((x) => x.name)).toEqual(['Hourly teachers', 'x']);
    const patched = await http(sa, 'PATCH', `/announcements/segments/${id}`, { name: 'Shift teachers', audience: { who: 'teachers', payType: 'shift' } });
    expect([patched.status, patched.json.name, patched.json.audience.payType]).toEqual([200, 'Shift teachers', 'shift']);
    expect((await http(sa, 'PATCH', `/announcements/segments/${id}`, {})).status).toBe(400);
    const del = await http(sa, 'DELETE', `/announcements/segments/${id}`);
    expect([del.status, del.json]).toEqual([200, { deleted: true }]);
    expect((await http(sa, 'DELETE', `/announcements/segments/${id}`)).code).toBe('COMM.ANNOUNCEMENT_SAVED_NOT_FOUND');
    expect((await http(sa, 'DELETE', `/announcements/segments/not-a-uuid`)).status).toBe(404);
  });

  it('templates: POST 201 / GET 200 / PATCH 200 / DELETE 200; the message rules apply', async () => {
    const created = await http(sa, 'POST', '/announcements/templates', { name: 'Welcome', message: message({ link: { kind: 'open_stories' } }) });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ name: 'Welcome', linkKind: 'open_stories', scope: 'org' });
    const id = created.json.id as string;
    const tooLong = await http(sa, 'POST', '/announcements/templates', { name: 'long', message: message({ title: { ar: 'ع'.repeat(81), en: 'T' } }) });
    expect([tooLong.status, tooLong.code]).toEqual([400, 'COMM.ANNOUNCEMENT_MESSAGE_INVALID']);
    const arOnly = await http(sa, 'POST', '/announcements/templates', { name: 'Arabic', message: { title: { ar: 'عنوان' }, body: { ar: 'نص' } } });
    expect([arOnly.status, arOnly.json.message.title]).toEqual([201, { ar: 'عنوان', en: '' }]);
    expect((await http(sa, 'GET', '/announcements/templates')).json).toHaveLength(2);
    const patched = await http(sa, 'PATCH', `/announcements/templates/${id}`, { name: 'Welcome 2' });
    expect([patched.status, patched.json.name]).toEqual([200, 'Welcome 2']);
    expect((await http(sa, 'DELETE', `/announcements/templates/${id}`)).status).toBe(200);
    expect((await http(sa, 'DELETE', `/announcements/templates/${id}`)).code).toBe('COMM.ANNOUNCEMENT_SAVED_NOT_FOUND');
  });

  it('payType: facts counts, estimate, recipients, create; no pay figure anywhere, an audit row per use', async () => {
    const auditBefore = await g.prisma.auditLog.count({ where: { action: 'announcement.paytype_read' } });
    const facts = await http(sa, 'GET', '/announcements/audience/facts');
    expect(facts.status).toBe(200);
    expect(facts.json.payTypes).toEqual({ shift: 1, hourly: 1, unknown: m.teachers.length - 2 });
    noPay('facts', facts.text);

    const est = await http(sa, 'POST', '/announcements/audience/estimate', { audience: { who: 'teachers', payType: 'shift' } });
    expect(est.status).toBe(201);
    expect(est.json.matched).toBe(1);
    expect(est.json.excluded.unknownPayType).toBe(m.teachers.length - 2);
    noPay('estimate', est.text);

    const rec = await http(sa, 'POST', '/announcements/audience/recipients', { audience: { who: 'teachers', payType: 'hourly' }, limit: 10 });
    expect(rec.status).toBe(201);
    expect(rec.json).toEqual({ total: 1, nextCursor: null, entries: [{ id: m.teachers[1]!.id, name: expect.any(String), kind: 'teacher' }] });
    noPay('recipients', rec.text);

    const sent = await http(sa, 'POST', '/announcements', { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: key() });
    expect(sent.status).toBe(201);
    expect(sent.json.audience.payType).toBe('shift');
    expect(sent.json.counts.targeted).toBe(1);
    expect((await itemsOf(sent.json.id)).map((i) => i.recipientId)).toEqual([m.teachers[0]!.id]);
    noPay('create', sent.text);
    const again = await http(sa, 'POST', '/announcements', { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: sent.json.id ? (await g.prisma.announcementCampaign.findUniqueOrThrow({ where: { id: sent.json.id } })).idempotencyKey : '' });
    expect(again.json.id).toBe(sent.json.id);
    const hist = await http(sa, 'GET', '/announcements');
    expect((hist.json as Array<{ audience: { payType?: string } }>)[0]!.audience.payType).toBe('shift');
    noPay('history', hist.text);

    // facts + estimate + recipients + create = 4 audited reads in this test (the idempotent repeat re-reads nothing)
    expect(await g.prisma.auditLog.count({ where: { action: 'announcement.paytype_read' } })).toBe(auditBefore + 4);
    noPay('audit log', await g.prisma.auditLog.findMany());
    const noMarketing = await g.prisma.notificationItem.count({ where: { category: 'marketing' } });
    expect(noMarketing).toBe(0);
  });
});

describe('b. everyone else is refused on every new route, and nothing is written', () => {
  const some = randomUUID();
  const routes: Array<[string, string, () => unknown]> = [
    ['POST', '/announcements/audience/recipients', () => ({ audience: { who: 'teachers', payType: 'shift' } })],
    ['GET', '/announcements/segments', () => undefined],
    ['POST', '/announcements/segments', () => ({ name: 'n', audience: { who: 'families' } })],
    ['PATCH', `/announcements/segments/${some}`, () => ({ name: 'n' })],
    ['DELETE', `/announcements/segments/${some}`, () => undefined],
    ['GET', '/announcements/templates', () => undefined],
    ['POST', '/announcements/templates', () => ({ name: 'n', message: message() })],
    ['PATCH', `/announcements/templates/${some}`, () => ({ name: 'n' })],
    ['DELETE', `/announcements/templates/${some}`, () => undefined],
    ['POST', '/announcements/audience/estimate', () => ({ audience: { who: 'teachers', payType: 'shift' } })],
  ];
  it('no token: 401', async () => {
    for (const [method, path, body] of routes) expect([method, path, (await http(null, method, path, body())).status]).toEqual([method, path, 401]);
  });
  it.each([
    ['a parent', () => m.families[0]!.parent.subject],
    ['a teacher', () => m.teachers[0]!.subject],
    ['a teacher supervisor (no learners)', () => m.teacherSupervisors[0]!.subject],
    ['finance staff', () => financeSubject],
    ['academic staff', () => academicSubject],
  ])('%s: 403', async (_l, who) => {
    const before = [await g.prisma.announcementSegment.count(), await g.prisma.announcementTemplate.count()];
    const audits = await g.prisma.auditLog.count({ where: { action: 'announcement.paytype_read' } });
    for (const [method, path, body] of routes) expect([method, path, (await http(who(), method, path, body())).status]).toEqual([method, path, 403]);
    expect([await g.prisma.announcementSegment.count(), await g.prisma.announcementTemplate.count()]).toEqual(before);
    expect(await g.prisma.auditLog.count({ where: { action: 'announcement.paytype_read' } })).toBe(audits);
  });
});

describe('c. a supervisor over HTTP', () => {
  let sup: { id: string; subject: string };
  let other: { id: string; subject: string };
  beforeAll(() => { sup = m.supervisors[0]!; other = m.supervisors[3]!; });

  it('her saved segment / template are private; payType, teachers and recipients are 403; a stale saved filter is re-clamped', async () => {
    const seg = await http(sup.subject, 'POST', '/announcements/segments', { name: 'mine', audience: { who: 'families' } });
    expect([seg.status, seg.json.scope]).toEqual([201, 'own']);
    const tpl = await http(sup.subject, 'POST', '/announcements/templates', { name: 'mine', message: message() });
    expect([tpl.status, tpl.json.scope]).toEqual([201, 'own']);
    expect((await http(other.subject, 'GET', '/announcements/segments')).json).toEqual([]);
    expect((await http(other.subject, 'DELETE', `/announcements/segments/${seg.json.id}`)).status).toBe(404);
    expect((await http(m.superAdmin.subject, 'DELETE', `/announcements/templates/${tpl.json.id}`)).status).toBe(404);
    // she can never save or use a teachers / payType filter, nor read the recipients list
    for (const [path, body] of [
      ['/announcements/segments', { name: 't', audience: { who: 'teachers', payType: 'shift' } }],
      ['/announcements/audience/estimate', { audience: { who: 'teachers', payType: 'hourly' } }],
      ['/announcements/audience/recipients', { audience: { who: 'families' } }],
    ] as const) {
      const r = await http(sup.subject, 'POST', path, body);
      expect([path, r.status, r.code]).toEqual([path, 403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
    }
    // stale / forged stored filter: loaded back, then estimated -> refused, never widened
    await g.prisma.$executeRawUnsafe(`update chat.announcement_segment set audience = '{"who":"everyone","planMonths":[],"children":[],"countries":[]}'::jsonb where id = $1::uuid`, seg.json.id);
    const loaded = (await http(sup.subject, 'GET', '/announcements/segments')).json[0].audience;
    const est = await http(sup.subject, 'POST', '/announcements/audience/estimate', { audience: loaded });
    expect([est.status, est.code]).toEqual([403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
    const mine = new Set(m.families.filter((f) => f.children.some((c) => c.supervisorId === sup.id)).map((f) => f.parent.id));
    const ok = await http(sup.subject, 'POST', '/announcements/audience/estimate', { audience: { who: 'families' } });
    expect(ok.json.matched).toBe(mine.size);
  });
});

describe('d. another organization', () => {
  it('never sees, reads or deletes this organization\'s saved items', async () => {
    const seg = await http(m.superAdmin.subject, 'POST', '/announcements/segments', { name: 'org one only', audience: { who: 'families' } });
    expect(seg.status).toBe(201);
    expect((await http(otherSuper, 'GET', '/announcements/segments')).json).toEqual([]);
    expect((await http(otherSuper, 'DELETE', `/announcements/segments/${seg.json.id}`)).status).toBe(404);
    const theirs = await http(otherSuper, 'POST', '/announcements/segments', { name: 'org one only', audience: { who: 'families' } });
    expect(theirs.status).toBe(201);
    expect((await http(m.superAdmin.subject, 'GET', '/announcements/segments')).json.map((x: { id: string }) => x.id)).not.toContain(theirs.json.id);
  });
});
