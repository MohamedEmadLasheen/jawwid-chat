/**
 * PRIVACY: a parent never learns that a cover or a handover exists, and never sees a substitute's identity.
 *
 * Over real HTTP, real logins, the real routes. For a PD-33 cover (the backup) and for a shift handover (the substitute):
 *   - the parent's raw responses (conversation list and detail, messages, pins, search, receipts info, mention candidates,
 *     notifications, /me/cover, calls history) carry neither the substitute's name or id nor any cover wording or cover line;
 *     every message the substitute sent reads as the original supervisor, in the group and in the private chat;
 *   - the supervisor, the backup/substitute and the operations manager still see the truth (cover info, cover lines, sentBy).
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
import { OrgStructureModule } from '../../src/org/org-structure.module';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'parent-masking-spec-password-1';
const DOMAIN = 'pmask.qa.jawwid.test';
const HOUR = 3_600_000;

const g = buildGraph();
let app: INestApplication;
let base: string;
let m: SeedManifest;
let orgId: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}

async function http(subject: string | null, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = body ? { 'content-type': 'application/json' } : {};
  if (subject) headers.authorization = `Bearer ${await tokenFor(subject)}`;
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const json = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json };
}

const inHours = (h: number) => new Date(Date.now() + h * HOUR).toISOString();

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pmask-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pmask-${orgId.slice(0, 8)}', 'Parent masking QA academy')`,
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

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, OrgStructureModule],
  }).compile();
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
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pmask-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

afterEach(async () => {
  for (const c of await g.prisma.supervisorCover.findMany({ where: { endedAt: null } })) {
    await http(`owner@${DOMAIN}`, 'POST', `/org/covers/${c.id}/end`);
  }
});

const primary = () => m.supervisors[0]!;
const backup = () => m.backups.find((b) => b.covers.includes(primary().id))!;
const family = () => m.families.find((f) => f.groups.some((x) => x.supervisorId === primary().id) && f.directs.some((d) => d.supervisorId === primary().id))!;
const chats = () => ({
  group: family().groups.find((x) => x.supervisorId === primary().id)!.conversationId,
  direct: family().directs.find((d) => d.supervisorId === primary().id)!.conversationId,
});

const write = (subject: string, conversationId: string, text: string) =>
  http(subject, 'POST', `/conversations/${conversationId}/messages`, { type: 'text', body: text, clientMessageId: randomUUID() });

/** Everything a parent can GET about these chats, as raw text -- the thing that must carry no trace. */
async function parentResponses(): Promise<Record<string, { status: number; json: any }>> {
  const p = family().parent.subject;
  const { group, direct } = chats();
  const out: Record<string, { status: number; json: any }> = {};
  const paths: Array<[string, string]> = [
    ['list', '/conversations'],
    ['group detail', `/conversations/${group}`],
    ['direct detail', `/conversations/${direct}`],
    ['group messages', `/conversations/${group}/messages`],
    ['direct messages', `/conversations/${direct}/messages`],
    ['group pins', `/conversations/${group}/messages/pins`],
    ['direct pins', `/conversations/${direct}/messages/pins`],
    ['group search', `/conversations/${group}/messages/search?q=hello`],
    ['search all', '/me/search?q=hello'],
    ['group mention candidates', `/conversations/${group}/mention-candidates?q=`],
    ['notifications', '/me/notifications'],
    ['notification counts', '/me/notifications/counts'],
    ['calls history', '/calls/history'],
    ['group call capability', `/conversations/${group}/call-capability`],
  ];
  for (const [label, path] of paths) {
    const r = await http(p, 'GET', path);
    out[label] = { status: r.status, json: r.json };
  }
  return out;
}

/** The words and ids that must never reach a parent. */
function leaks(raw: string): string[] {
  const found: string[] = [];
  for (const needle of [backup().name, backup().id, '"cover.started"', '"cover.extended"', '"cover.ended"', 'coverName', 'coverId']) {
    if (raw.includes(needle)) found.push(needle);
  }
  if (/covering/i.test(raw)) found.push('the word "covering"');
  if (/"onBehalfMode":"coverage"/.test(raw)) found.push('onBehalfMode coverage');
  return found;
}

describe('PD-33 cover: a parent never sees the cover or the backup', () => {
  it('during a live cover, with the backup writing in the group and the private chat, nothing a parent can GET carries the backup or any cover wording', async () => {
    const { group, direct } = chats();
    const before = await http(family().parent.subject, 'GET', '/conversations');
    const unreadBefore = before.json.conversations.find((x: { id: string }) => x.id === group).unreadCount;
    const c = await http(primary().subject, 'POST', '/org/covers', { supervisorId: primary().id, until: inHours(30) });
    expect(c.status).toBe(201);
    // the hidden cover line never raises the parent's badge
    const during = await http(family().parent.subject, 'GET', '/conversations');
    expect(during.json.conversations.find((x: { id: string }) => x.id === group).unreadCount).toBe(unreadBefore);
    expect((await write(backup().subject, group, 'hello from the cover in the group')).status).toBe(201);
    expect((await write(backup().subject, direct, 'hello from the cover in the private chat')).status).toBe(201);
    // the supervisor's own message too, so the two can be told apart inside
    expect((await write(primary().subject, group, 'hello from the supervisor herself')).status).toBe(201);

    const seen = await parentResponses();
    for (const [label, r] of Object.entries(seen)) {
      expect({ label, leaks: leaks(JSON.stringify(r.json)) }).toEqual({ label, leaks: [] });
    }
    // the conversation rows: no cover object (absent or null -- never a name)
    const row = (id: string) => seen.list!.json.conversations.find((x: { id: string }) => x.id === id);
    expect(row(group).cover ?? null).toBeNull();
    expect(row(direct).cover ?? null).toBeNull();
    expect(seen['group detail']!.json.cover ?? null).toBeNull();
    expect(seen['direct detail']!.json.cover ?? null).toBeNull();
    // no cover line in the thread, and not as the list preview either
    const kinds = (seen['group messages']!.json.messages as Array<{ type: string; systemEvent?: { kind: string } }>).filter((x) => x.type === 'system').map((x) => x.systemEvent?.kind);
    expect(kinds.filter((k) => k?.startsWith('cover.'))).toEqual([]);
    expect(String(row(group).lastMessage?.systemKind ?? '')).not.toMatch(/^cover\./);
    // the cover's messages read as the original supervisor, with her own avatar fields, never a sentBy
    const mine = (name: string) => (seen['group messages']!.json.messages as any[]).find((x) => x.body === name);
    for (const [feed, text] of [['group messages', 'hello from the cover in the group'], ['direct messages', 'hello from the cover in the private chat']] as const) {
      const msg = (seen[feed]!.json.messages as any[]).find((x) => x.body === text);
      expect(msg.authorId).toBe(primary().id);
      expect(msg.authorDisplayName).toBe(primary().name);
      expect(msg.onBehalfMode).toBe('owner');
      expect(msg.sentBy ?? null).toBeNull();
    }
    expect(mine('hello from the supervisor herself').authorId).toBe(primary().id);
    // /me/cover is a staff screen: a parent is refused outright, so it can never confirm that a cover exists
    expect((await http(family().parent.subject, 'GET', '/me/cover')).status).toBe(403);
  });

  it('the supervisor, the backup and the operations manager still see the truth', async () => {
    const { group, direct } = chats();
    const c = await http(primary().subject, 'POST', '/org/covers', { supervisorId: primary().id, until: inHours(30) });
    expect(c.status).toBe(201);
    await write(backup().subject, group, 'staff-visible cover message');
    await write(backup().subject, direct, 'staff-visible private cover message');

    for (const who of [primary().subject, m.operationsManager.subject]) {
      const list = await http(who, 'GET', '/conversations');
      const row = list.json.conversations.find((x: { id: string }) => x.id === group);
      expect(row.cover).toMatchObject({ supervisorName: primary().name, coverName: backup().name });
      const detail = await http(who, 'GET', `/conversations/${group}`);
      expect(detail.json.cover).toMatchObject({ coverName: backup().name });
      const msgs = await http(who, 'GET', `/conversations/${group}/messages`);
      const kinds = (msgs.json.messages as any[]).filter((x) => x.type === 'system').map((x) => x.systemEvent?.kind);
      expect(kinds).toContain('cover.started');
      const written = (msgs.json.messages as any[]).find((x) => x.body === 'staff-visible cover message');
      expect(written.authorDisplayName).toBe(primary().name); // the shown identity is the supervisor's, for everyone
      expect(written.sentBy).toEqual({ id: backup().id, name: backup().name }); // staff are told who really wrote it
      const priv = await http(who, 'GET', `/conversations/${direct}/messages`);
      expect((priv.json.messages as any[]).find((x) => x.body === 'staff-visible private cover message').sentBy?.name).toBe(backup().name);
    }
    // the backup works in full: she lists, reads and writes, and sees herself as the author
    const mineList = await http(backup().subject, 'GET', '/conversations');
    expect(mineList.json.conversations.some((x: { id: string }) => x.id === group)).toBe(true);
    const own = await http(backup().subject, 'GET', `/conversations/${group}/messages`);
    expect((own.json.messages as any[]).find((x) => x.body === 'staff-visible cover message').authorId).toBe(backup().id);
  });

  it('reactions, pins and the typing identity of the backup are the supervisor\'s for the parent', async () => {
    const { group } = chats();
    await http(primary().subject, 'POST', '/org/covers', { supervisorId: primary().id, until: inHours(30) });
    const q = await write(family().parent.subject, group, 'hello a question from the parent');
    expect(q.status).toBe(201);
    expect((await http(backup().subject, 'POST', `/conversations/${group}/messages/${q.json.id}/reactions`, { emoji: '👍' })).status).toBeLessThan(300);
    expect((await http(backup().subject, 'POST', `/conversations/${group}/messages/${q.json.id}/pin`)).status).toBeLessThan(300);
    const parentView = await http(family().parent.subject, 'GET', `/conversations/${group}/messages`);
    const msg = (parentView.json.messages as any[]).find((x) => x.id === q.json.id);
    expect(msg.reactions.map((r: { actorId: string }) => r.actorId)).toEqual([primary().id]);
    const pins = await http(family().parent.subject, 'GET', `/conversations/${group}/messages/pins`);
    expect(pins.json.pins.map((p: { pinnedBy: string }) => p.pinnedBy)).toEqual([primary().id]);
    expect(JSON.stringify([parentView.json, pins.json])).not.toContain(backup().id);
    // staff see the real actor
    const staffView = await http(m.operationsManager.subject, 'GET', `/conversations/${group}/messages`);
    expect((staffView.json.messages as any[]).find((x) => x.id === q.json.id).reactions.map((r: { actorId: string }) => r.actorId)).toEqual([backup().id]);
    // the typing indicator names the supervisor
    expect(await g.conversations.typingIdentityFor(backup().id, group)).toEqual({ actorId: primary().id, displayName: primary().name });
    expect(await g.conversations.typingIdentityFor(primary().id, group)).toBeNull();
  });
});

describe('messages a cover wrote before cover messages were stamped', () => {
  it('a parent still sees the supervisor on them (read-time mask), staff still see the backup', async () => {
    const { group } = chats();
    await http(primary().subject, 'POST', '/org/covers', { supervisorId: primary().id, until: inHours(30) });
    const legacy = await write(backup().subject, group, 'an older cover message');
    expect(legacy.status).toBe(201);
    // make it what the database held before the fix: no display author (the guard trigger is bypassed for this fixture only)
    await g.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
      await tx.$executeRawUnsafe(`update chat.message set display_author_id = null where id = '${legacy.json.id}'::uuid`);
    });
    expect((await g.prisma.message.findUniqueOrThrow({ where: { id: legacy.json.id } })).displayAuthorId).toBeNull();
    const parent = await http(family().parent.subject, 'GET', `/conversations/${group}/messages`);
    const msg = (parent.json.messages as any[]).find((x) => x.id === legacy.json.id);
    expect(msg.authorId).toBe(primary().id);
    expect(msg.authorDisplayName).toBe(primary().name);
    expect(JSON.stringify(parent.json)).not.toContain(backup().name);
    // and the list row's preview names the supervisor too, never the backup
    const list = await http(family().parent.subject, 'GET', '/conversations');
    expect(JSON.stringify(list.json)).not.toContain(backup().name);
    const staff = await http(m.operationsManager.subject, 'GET', `/conversations/${group}/messages`);
    expect((staff.json.messages as any[]).find((x) => x.id === legacy.json.id).authorId).toBe(backup().id);
  });
});

describe('cover lines an earlier release posted customer-visible (they cannot be rewritten)', () => {
  it('a parent never sees one (thread, preview, pins, search, by id) and it never raises her badge', async () => {
    const { group } = chats();
    const before = await http(family().parent.subject, 'GET', '/conversations');
    const unreadBefore = before.json.conversations.find((x: { id: string }) => x.id === group).unreadCount;
    // write the line the way the old release did: a customer-visible system message, with the parent's receipt
    const seq = await g.prisma.$queryRawUnsafe<Array<{ s: string }>>(`select (coalesce(max(seq), 0) + 1)::text as s from chat.message where conversation_id = '${group}'::uuid`);
    const body = JSON.stringify({ kind: 'cover.started', supervisor: primary().name, cover: backup().name });
    const row = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `insert into chat.message (organization_id, conversation_id, author_type, type, body, visibility, moderation, origin, seq)
       values ('${orgId}'::uuid, '${group}'::uuid, 'system', 'system', '${body.replace(/'/g, "''")}', 'customer', 'published', 'automation', ${seq[0]!.s}) returning id::text`,
    );
    await g.prisma.$executeRawUnsafe(`update chat.conversation set last_seq = ${seq[0]!.s}, last_activity_at = now() where id = '${group}'::uuid`);
    await g.prisma.$executeRawUnsafe(
      `insert into chat.message_receipt (message_id, actor_id, state) values ('${row[0]!.id}'::uuid, '${family().parent.id}'::uuid, 'sent')`,
    );
    const p = family().parent.subject;
    const msgs = await http(p, 'GET', `/conversations/${group}/messages`);
    expect(JSON.stringify(msgs.json)).not.toContain('cover.started');
    expect(JSON.stringify(msgs.json)).not.toContain(backup().name);
    const list = await http(p, 'GET', '/conversations');
    expect(JSON.stringify(list.json)).not.toContain(backup().name);
    expect(list.json.conversations.find((x: { id: string }) => x.id === group).unreadCount).toBe(unreadBefore); // no badge
    expect((await http(p, 'GET', `/conversations/${group}/messages/${row[0]!.id}/info`)).status).toBeGreaterThanOrEqual(400);
    // staff still read it
    const staff = await http(primary().subject, 'GET', `/conversations/${group}/messages`);
    expect(JSON.stringify(staff.json)).toContain('cover.started');
  });
});

describe('shift handover: a parent never sees the substitute, in the group or in the private chat', () => {
  it('nothing a parent can GET carries the substitute; staff still see sentBy', async () => {
    const { group, direct } = chats();
    const made = await http(`owner@${DOMAIN}`, 'POST', '/org/shift-handovers', { primaryStaffId: primary().id, substituteStaffId: backup().id });
    expect(made.status).toBe(201);
    try {
      expect((await write(backup().subject, group, 'hello substitute group')).status).toBe(201);
      expect((await write(backup().subject, direct, 'hello substitute private')).status).toBe(201);
      const seen = await parentResponses();
      for (const [label, r] of Object.entries(seen)) {
        expect({ label, leaks: leaks(JSON.stringify(r.json)) }).toEqual({ label, leaks: [] });
      }
      for (const [feed, text] of [['group messages', 'hello substitute group'], ['direct messages', 'hello substitute private']] as const) {
        const msg = (seen[feed]!.json.messages as any[]).find((x) => x.body === text);
        expect(msg.authorId).toBe(primary().id);
        expect(msg.authorDisplayName).toBe(primary().name);
        expect(msg.sentBy ?? null).toBeNull();
      }
      const staff = await http(primary().subject, 'GET', `/conversations/${direct}/messages`);
      expect((staff.json.messages as any[]).find((x) => x.body === 'hello substitute private').sentBy).toEqual({ id: backup().id, name: backup().name });
    } finally {
      await http(`owner@${DOMAIN}`, 'POST', `/org/shift-handovers/${made.json.id}/end`);
    }
  });
});

describe('push and notification text never names a person or a cover', () => {
  it('the current message and summary templates, and the notification-center ones, are generic', async () => {
    const rows = await g.prisma.$queryRawUnsafe<Array<{ key: string; locale: string; title: string; body: string }>>(
      `select distinct on (key, locale) key, locale, title, body from chat.notification_template
        where key in ('new_message', 'new_messages_summary', 'mention_summons', 'inbox.new_messages') or key like 'inbox.new_message%'
        order by key, locale, version desc`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(`${r.title} ${r.body}`).not.toMatch(/\{(sender_name|sender|preview|supervisor|cover|name|author)\}/);
      expect(`${r.title} ${r.body}`).not.toMatch(/cover|covering|تغطي|بدلًا/i);
    }
  });
});
