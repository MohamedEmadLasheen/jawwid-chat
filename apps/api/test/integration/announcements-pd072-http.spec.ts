/**
 * PD-72 announcements over REAL HTTP: the Nest app on a real port, real bearer tokens, the real schema.
 *
 *   a. the super admin: facts, estimate, test send (caller only), create (201, idempotent), list (+X-Next-Cursor), get
 *   b. every other caller is refused on EVERY route (401 / 403) and nothing is written
 *   c. a body naming recipients or actors adds nobody: the recipients are exactly the filter's audience
 *   d. another organization's super admin never reads this organization's campaign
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
const PASSWORD = 'pd72-http-spec-password-1';
const DOMAIN = 'pd72http.qa.jawwid.test';
const OTHER_DOMAIN = 'pd72httpother.qa.jawwid.test';
const SLUG = 'pd72h-';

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

describe('a. the super admin over HTTP', () => {
  let sa: string;
  beforeAll(() => { sa = m.superAdmin.subject; });

  it('GET audience/facts and POST audience/estimate return counts and name nobody', async () => {
    const facts = await http(sa, 'GET', '/announcements/audience/facts');
    expect(facts.status).toBe(200);
    expect(typeof facts.json.families).toBe('number');
    expect(Array.isArray(facts.json.countries)).toBe(true);

    const est = await http(sa, 'POST', '/announcements/audience/estimate', { audience: { who: 'everyone' } });
    expect(est.status).toBe(201);
    expect(Object.keys(est.json).sort()).toEqual(['excluded', 'families', 'inboxOnly', 'matched', 'optedIn', 'reachable', 'willReceive']);
    expect(est.json.matched).toBeGreaterThan(0);
    expect(est.json.matched).toBe(est.json.willReceive + est.json.excluded.noDevice + est.json.excluded.optedOut);
    for (const p of [m.families[0]!.parent.id, m.teachers[0]!.id]) expect(est.text).not.toContain(p);
  });

  it('POST /announcements/test reaches only the caller', async () => {
    const before = await announcementItems();
    const r = await http(sa, 'POST', '/announcements/test', { message: message() });
    expect(r.status).toBe(201);
    expect(r.json.sent).toBe(true);
    const rows = await g.prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(rows).toHaveLength(before + 1);
    const mine = rows.filter((x) => x.recipientId === m.superAdmin.id);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(rows.filter((x) => x.recipientId !== m.superAdmin.id)).toHaveLength(0);
  });

  it('POST /announcements: 201, one item per audience member; the same key returns the same campaign and writes nothing more', async () => {
    const idem = key();
    const body = { audience: { who: 'families' }, message: message(), idempotencyKey: idem };
    const first = await http(sa, 'POST', '/announcements', body);
    expect(first.status).toBe(201);
    expect(first.json.status).toBe('sent');
    const items = await itemsOf(first.json.id);
    expect(items.length).toBe(first.json.counts.targeted);
    expect(items.length).toBeGreaterThan(0);
    expect(new Set(items.map((i) => i.recipientId))).toEqual(new Set(m.families.map((f) => f.parent.id)));
    const campaigns = await g.prisma.announcementCampaign.count();

    const again = await http(sa, 'POST', '/announcements', body);
    expect(again.status).toBe(201);
    expect(again.json.id).toBe(first.json.id);
    expect(await g.prisma.announcementCampaign.count()).toBe(campaigns);
    expect((await itemsOf(first.json.id)).length).toBe(items.length);
  });

  it('GET /announcements pages newest first with X-Next-Cursor; GET /:id carries derived counts', async () => {
    for (let i = 0; i < 2; i++) {
      expect((await http(sa, 'POST', '/announcements', { audience: { who: 'teachers' }, message: message(), idempotencyKey: key() })).status).toBe(201);
    }
    const p1 = await http(sa, 'GET', '/announcements?limit=2');
    expect(p1.status).toBe(200);
    expect(p1.json).toHaveLength(2);
    const cursor = p1.headers.get('x-next-cursor');
    expect(cursor).toBeTruthy();
    const p2 = await http(sa, 'GET', `/announcements?limit=2&cursor=${encodeURIComponent(cursor!)}`);
    expect(p2.status).toBe(200);
    expect(p2.json.length).toBeGreaterThanOrEqual(1);
    const seen = new Set(([...(p1.json as any[]), ...(p2.json as any[])] as Array<{ id: string }>).map((c) => c.id));
    expect(seen.size).toBe((p1.json as any[]).length + (p2.json as any[]).length);
    const last = await http(sa, 'GET', `/announcements?limit=50`);
    expect(last.headers.get('x-next-cursor')).toBeNull();

    const one = await http(sa, 'GET', `/announcements/${p1.json[0].id}`);
    expect(one.status).toBe(200);
    expect(one.json.id).toBe(p1.json[0].id);
    expect(one.json.counts.inboxCreated).toBe(one.json.counts.targeted);
    expect(one.json.counts.read).toBe(0);
    expect((await http(sa, 'GET', `/announcements/${randomUUID()}`)).status).toBe(404);
    expect((await http(sa, 'GET', `/announcements/not-a-uuid`)).status).toBe(404);
  });
});

describe('b. everyone else is refused on every route, and nothing is written', () => {
  const routes: Array<[string, string, () => unknown]> = [
    ['GET', '/announcements/audience/facts', () => undefined],
    ['POST', '/announcements/audience/estimate', () => ({ audience: { who: 'everyone' } })],
    ['POST', '/announcements/test', () => ({ message: message() })],
    ['POST', '/announcements', () => ({ audience: { who: 'everyone' }, message: message(), idempotencyKey: key() })],
    ['GET', '/announcements', () => undefined],
    ['GET', '/announcements/log', () => undefined],
    ['GET', '/announcements/log/senders', () => undefined],
    ['GET', `/announcements/${randomUUID()}`, () => undefined],
  ];

  it('no token: 401 everywhere', async () => {
    for (const [method, path, body] of routes) {
      expect([method, path, (await http(null, method, path, body())).status]).toEqual([method, path, 401]);
    }
  });

  it.each([
    ['a parent', () => m.families[0]!.parent.subject],
    ['a teacher', () => m.teachers[0]!.subject],
    ['a teacher supervisor (admin staff, no learners)', () => m.teacherSupervisors[0]!.subject],
    ['finance staff', () => financeSubject],
    ['academic staff', () => academicSubject],
  ])('%s: 403 on every route, nothing written', async (_label, who) => {
    const campaignsBefore = await g.prisma.announcementCampaign.count();
    const itemsBefore = await announcementItems();
    for (const [method, path, body] of routes) {
      const r = await http(who(), method, path, body());
      expect([method, path, r.status]).toEqual([method, path, 403]);
    }
    expect(await g.prisma.announcementCampaign.count()).toBe(campaignsBefore);
    expect(await announcementItems()).toBe(itemsBefore);
  });
});

describe('e. a supervisor, her backup and her department manager over HTTP', () => {
  const sendRoutes: Array<[string, string, () => unknown]> = [
    ['GET', '/announcements/audience/facts', () => undefined],
    ['POST', '/announcements/audience/estimate', () => ({ audience: { who: 'families' } })],
    ['POST', '/announcements/test', () => ({ message: message() })],
    ['POST', '/announcements', () => ({ audience: { who: 'families' }, message: message(), idempotencyKey: key() })],
  ];
  const parentsOf = (supervisorId: string) =>
    new Set(m.families.filter((f) => f.children.some((c) => c.supervisorId === supervisorId)).map((f) => f.parent.id));
  let sup: { id: string; subject: string };
  let other: { id: string; subject: string };
  let supCampaign: string;
  let otherCampaign: string;
  let saCampaign: string;

  beforeAll(async () => {
    sup = m.supervisors[0]!;
    other = m.supervisors[3]!;
    // Each supervisor sends once; the super admin sends one to everyone.
    const a = await http(sup.subject, 'POST', '/announcements', { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(a.status).toBe(201);
    supCampaign = a.json.id;
    const b = await http(other.subject, 'POST', '/announcements', { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(b.status).toBe(201);
    otherCampaign = b.json.id;
    const c = await http(m.superAdmin.subject, 'POST', '/announcements', { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
    expect(c.status).toBe(201);
    saCampaign = c.json.id;
  });

  it('a supervisor: the campaign reaches only the parents of her own students, never another supervisor\'s families or a teacher', async () => {
    const items = await itemsOf(supCampaign);
    const mine = parentsOf(sup.id);
    expect(items.length).toBeGreaterThan(0);
    expect(new Set(items.map((i) => i.recipientId))).toEqual(mine);
    expect(items.every((i) => i.category === 'announcement')).toBe(true);
    // a family served ONLY by another supervisor never appears
    const onlyOthers = m.families.filter((f) => f.children.every((c) => c.supervisorId !== sup.id)).map((f) => f.parent.id);
    expect(onlyOthers.length).toBeGreaterThan(0);
    for (const p of onlyOthers) expect(items.some((i) => i.recipientId === p)).toBe(false);
    expect(items.some((i) => m.teachers.some((t) => t.id === i.recipientId))).toBe(false);
  });

  it('a supervisor: facts and estimate are her scope; everyone / teachers are 403 COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN', async () => {
    const facts = await http(sup.subject, 'GET', '/announcements/audience/facts');
    expect(facts.status).toBe(200);
    expect(facts.json).toMatchObject({ scope: 'supervisor', teachers: 0 });
    const myFamilies = m.families.filter((f) => f.children.some((c) => c.supervisorId === sup.id)).length;
    expect(facts.json.families).toBe(myFamilies);
    expect(facts.json.families).toBeLessThan(m.families.length);
    const est = await http(sup.subject, 'POST', '/announcements/audience/estimate', { audience: { who: 'families' } });
    expect(est.status).toBe(201);
    expect(est.json.matched).toBe(parentsOf(sup.id).size);
    expect(est.json.skippedRateLimited).toBe(0);
    for (const who of ['everyone', 'teachers']) {
      for (const [path, body] of [
        ['/announcements/audience/estimate', { audience: { who } }],
        ['/announcements', { audience: { who }, message: message(), idempotencyKey: key() }],
      ] as const) {
        const r = await http(sup.subject, 'POST', path, body);
        expect([path, r.status, r.code]).toEqual([path, 403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN']);
      }
    }
  });

  it('a supervisor: the test send reaches only her', async () => {
    const before = await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', recipientId: sup.id } });
    const strangers = await announcementItems();
    const r = await http(sup.subject, 'POST', '/announcements/test', { message: message(), recipientId: m.teachers[0]!.id });
    expect(r.status).toBe(201);
    expect(await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', recipientId: sup.id } })).toBe(before + 1);
    expect(await announcementItems()).toBe(strangers + 1);
  });

  it('a supervisor reads only her own: list, one, log and senders; another\'s and the super admin\'s are 404', async () => {
    const list = await http(sup.subject, 'GET', '/announcements');
    expect(list.status).toBe(200);
    expect((list.json as Array<{ id: string }>).map((c) => c.id)).toContain(supCampaign);
    expect((list.json as Array<{ id: string }>).map((c) => c.id)).not.toContain(otherCampaign);
    expect((list.json as Array<{ id: string }>).map((c) => c.id)).not.toContain(saCampaign);
    expect((await http(sup.subject, 'GET', `/announcements/${supCampaign}`)).status).toBe(200);
    expect((await http(sup.subject, 'GET', `/announcements/${otherCampaign}`)).status).toBe(404);
    expect((await http(sup.subject, 'GET', `/announcements/${saCampaign}`)).status).toBe(404);
    const log = await http(sup.subject, 'GET', '/announcements/log');
    expect(log.status).toBe(200);
    expect(log.json.scope).toBe('own');
    expect((log.json.entries as Array<{ sender: { id: string } }>).every((e) => e.sender.id === sup.id)).toBe(true);
    expect((await http(sup.subject, 'GET', `/announcements/log?senderId=${other.id}`)).status).toBe(404);
    const senders = await http(sup.subject, 'GET', '/announcements/log/senders');
    expect(senders.json.senders.map((x: { id: string }) => x.id)).toEqual([sup.id]);
  });

  it('the department manager reads the department log (both supervisors, filterable); a Sales manager sends nothing', async () => {
    const mgr = m.operationsManager.subject;
    const log = await http(mgr, 'GET', '/announcements/log');
    expect(log.status).toBe(200);
    expect(log.json.scope).toBe('department');
    const ids = (log.json.entries as Array<{ id: string }>).map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining([supCampaign, otherCampaign]));
    expect(ids).not.toContain(saCampaign); // the super admin is not one of his supervisors
    const first = (log.json.entries as Array<Record<string, any>>).find((e) => e.id === supCampaign)!;
    expect(first).toMatchObject({ kind: 'announcement', sender: { id: sup.id }, text: { title: { ar: 'إعلان', en: 'Notice' } } });
    expect(first.audience.targeted).toBe(parentsOf(sup.id).size);
    const filtered = await http(mgr, 'GET', `/announcements/log?senderId=${other.id}`);
    expect((filtered.json.entries as Array<{ id: string }>).map((e) => e.id)).toEqual([otherCampaign]);
    const options = await http(mgr, 'GET', '/announcements/log/senders');
    expect(options.json.senders.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([sup.id, other.id]));
    expect((await http(mgr, 'GET', `/announcements/${supCampaign}`)).status).toBe(200);
    expect((await http(mgr, 'GET', `/announcements/${saCampaign}`)).status).toBe(404);
    // Owner 2026-12-14: the Operations manager now sends (announcements-managers-http.spec.ts); a Sales manager still does not.
    for (const [method, path, body] of sendRoutes) {
      const r = await http(m.salesManager.subject, method, path, body());
      expect([method, path, r.status, r.code]).toEqual([method, path, 403, 'COMM.ANNOUNCEMENT_FORBIDDEN']);
    }
  });

  it('another department\'s manager sees none of this department\'s sends (404 on its campaigns, an empty log)', async () => {
    const tm = m.teachersManager.subject;
    const log = await http(tm, 'GET', '/announcements/log');
    expect(log.status).toBe(200);
    expect(log.json.entries).toEqual([]);
    expect((await http(tm, 'GET', `/announcements/${supCampaign}`)).status).toBe(404);
    expect((await http(tm, 'GET', `/announcements/log?senderId=${sup.id}`)).status).toBe(404);
    expect(((await http(tm, 'GET', '/announcements')).json as unknown[])).toEqual([]);
    // The Teachers manager sends to teachers only (announcements-managers-http.spec.ts): the families routes are 403 scope.
    for (const [method, path, body] of sendRoutes.filter(([, p]) => p !== '/announcements/audience/facts' && p !== '/announcements/test')) {
      expect((await http(tm, method, path, body())).status).toBe(403);
    }
  });

  it('PD-83: a backup of the supervisor has the supervisor\'s rights: every read route answers her, not 403', async () => {
    const backup = m.backups.find((b) => b.covers.includes(sup.id))!;
    for (const [method, path, body] of [...sendRoutes, ['GET', '/announcements/log', () => undefined] as [string, string, () => unknown]]) {
      if (method !== 'GET') continue; // sending is covered by the supervisor's own cases; the rule is one shared check
      const r = await http(backup.subject, method, path, body());
      expect([method, path, r.status]).toEqual([method, path, 200]);
    }
  });

  it('the super admin sees every sender in the log, and its own behaviour is unchanged', async () => {
    const log = await http(m.superAdmin.subject, 'GET', '/announcements/log?limit=50');
    expect(log.json.scope).toBe('org');
    const ids = (log.json.entries as Array<{ id: string }>).map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining([supCampaign, otherCampaign, saCampaign]));
    const senders = await http(m.superAdmin.subject, 'GET', '/announcements/log/senders');
    expect(senders.json.senders.map((x: { id: string }) => x.id)).toEqual(expect.arrayContaining([sup.id, other.id, m.superAdmin.id]));
  });

  it('stories: a supervisor\'s every-family and segment audiences reach only her families; teachers are refused; the manager sees the story in the log', async () => {
    const mine = parentsOf(sup.id);
    const draft = await http(sup.subject, 'POST', '/stories', { body: 'hello', audiences: [{ kind: 'all_families' }] });
    expect(draft.status).toBe(201);
    const pub = await http(sup.subject, 'POST', `/stories/${draft.json.id}/publish`);
    expect(pub.status).toBe(201);
    const rec = await g.prisma.storyRecipient.findMany({ where: { storyId: draft.json.id } });
    expect(new Set(rec.map((r) => r.actorId))).toEqual(mine);
    for (const audiences of [[{ kind: 'all_teachers' }], [{ kind: 'segment', filter: { who: 'everyone' } }], [{ kind: 'segment', filter: { who: 'teachers' } }]]) {
      const r = await http(sup.subject, 'POST', '/stories', { body: 'x', audiences });
      expect([r.status, r.code]).toEqual([400, 'COMM.STORY_AUDIENCE_INVALID']);
    }
    const log = await http(m.operationsManager.subject, 'GET', '/announcements/log?kind=story');
    const entry = (log.json.entries as Array<Record<string, any>>).find((e) => e.id === draft.json.id)!;
    expect(entry).toMatchObject({ kind: 'story', sender: { id: sup.id }, text: { storyBody: 'hello' } });
    expect(entry.audience.targeted).toBe(mine.size);
  });
});

describe('f. a supervisor\'s story reads are her own stories only (real HTTP)', () => {
  it('S1 lists/opens/analytics/viewers her own; another supervisor\'s and the manager\'s are 404; the super admin sees all', async () => {
    const s1 = m.supervisors[1]!;
    const s2 = m.supervisors[2]!;
    const mk = async (who: string) => {
      const d = await http(who, 'POST', '/stories', { body: 'mine', audiences: [{ kind: 'all_families' }] });
      expect(d.status).toBe(201);
      expect((await http(who, 'POST', `/stories/${d.json.id}/publish`)).status).toBe(201);
      return d.json.id as string;
    };
    const own = await mk(s1.subject);
    const two = await mk(s2.subject);
    const three = await mk(m.operationsManager.subject);
    const list = await http(s1.subject, 'GET', '/stories');
    expect((list.json.stories as Array<{ id: string }>).map((x) => x.id)).toEqual([own]);
    for (const suffix of ['', '/analytics', '/viewers']) {
      expect((await http(s1.subject, 'GET', `/stories/${own}${suffix}`)).status).toBe(200);
      for (const other of [two, three]) {
        expect([suffix, (await http(s1.subject, 'GET', `/stories/${other}${suffix}`)).status]).toEqual([suffix, 404]);
      }
    }
    const all = await http(m.superAdmin.subject, 'GET', '/stories');
    expect((all.json.stories as Array<{ id: string }>).map((x) => x.id)).toEqual(expect.arrayContaining([own, two, three]));
    expect((await http(m.superAdmin.subject, 'GET', `/stories/${two}/viewers`)).status).toBe(200);
    expect((await http(m.operationsManager.subject, 'GET', `/stories/${two}`)).status).toBe(200);
    const est = await http(s1.subject, 'POST', '/announcements/audience/estimate', { audience: { who: 'families' } });
    expect(est.json.rateLimit).toEqual({ max: 3, windowHours: 24 });
  });
});

describe('c. a body cannot name recipients', () => {
  it('actorIds / recipients (top level or inside the audience) add nobody: recipients equal the filter\'s audience', async () => {
    const sa = m.superAdmin.subject;
    const teacher = m.teachers[0]!.id;
    const outsider = randomUUID();
    const clean = await http(sa, 'POST', '/announcements/audience/estimate', { audience: { who: 'families' } });
    const strayWhere = { eventType: 'announcement_custom', recipientId: { in: [teacher, outsider] } };
    const strayBefore = await g.prisma.notificationItem.count({ where: strayWhere });
    const r = await http(sa, 'POST', '/announcements', {
      audience: { who: 'families', actorIds: [teacher, outsider], recipients: [teacher] },
      actorIds: [teacher, outsider],
      recipients: [{ actorId: teacher, actorKind: 'teacher' }],
      recipientId: teacher,
      message: message(),
      idempotencyKey: key(),
    });
    if (r.status === 201) {
      const items = await itemsOf(r.json.id);
      expect(new Set(items.map((i) => i.recipientId))).toEqual(new Set(m.families.map((f) => f.parent.id)));
      expect(items.some((i) => i.recipientId === teacher || i.recipientId === outsider)).toBe(false);
      expect(r.json.counts.targeted).toBe(clean.json.matched);
    } else {
      expect(r.status).toBe(400);
    }
    expect(await g.prisma.notificationItem.count({ where: strayWhere })).toBe(strayBefore);
  });

  it('the test send ignores a recipient in the body: still only the caller', async () => {
    const before = await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', recipientId: m.teachers[0]!.id } });
    const r = await http(m.superAdmin.subject, 'POST', '/announcements/test', { message: message(), recipientId: m.teachers[0]!.id, actorIds: [m.teachers[0]!.id] });
    expect([201, 400]).toContain(r.status);
    expect(await g.prisma.notificationItem.count({ where: { eventType: 'announcement_custom', recipientId: m.teachers[0]!.id } })).toBe(before);
  });
});

describe('d. another organization', () => {
  it('its super admin cannot read, list or count this organization\'s campaign', async () => {
    const made = await http(m.superAdmin.subject, 'POST', '/announcements', { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
    expect(made.status).toBe(201);

    const one = await http(otherSuper, 'GET', `/announcements/${made.json.id}`);
    expect([403, 404]).toContain(one.status);
    expect(one.text).not.toContain(made.json.id.slice(0, 8) + '"');
    expect(one.json.id).toBeUndefined();

    const list = await http(otherSuper, 'GET', '/announcements');
    expect(list.status).toBe(200);
    expect(list.json).toEqual([]);

    const est = await http(otherSuper, 'POST', '/announcements/audience/estimate', { audience: { who: 'everyone' } });
    expect(est.json.matched).toBe(0);
    const facts = await http(otherSuper, 'GET', '/announcements/audience/facts');
    expect(facts.json.families).toBe(0);

    // the same idempotency key in the other organization is its own campaign, never this one's
    const sameKey = await http(otherSuper, 'POST', '/announcements', { audience: { who: 'everyone' }, message: message(), idempotencyKey: made.json.idempotencyKey ?? key() });
    expect(sameKey.status).toBe(400); // nobody to reach in the other organization
    expect(await g.prisma.announcementCampaign.count({ where: { organizationId: otherOrgId } })).toBe(0);
  });
});
