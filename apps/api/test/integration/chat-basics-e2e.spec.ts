/**
 * Chat basics, end to end over the real stack (owner, 2026-12-18): the real
 * Nest app, real login over HTTP, real socket.io clients, real Redis and
 * Postgres, the QA seed. The owner's case: a TEACHER and the SUPER ADMIN (staff
 * with standing, NOT a seated member) in a teacher<->supervisor conversation.
 *
 * For each of ticks, typing, recording, edit and presence it proves BOTH
 * directions with real HTTP calls and the frames the sockets actually receive.
 * Voice-note recording is client-only and is not covered here.
 *
 * The outbox worker runs in its own process in production; here the test
 * drains it by hand (in-process publisher) right after each action.
 *
 * Requires Redis: AUTH_TEST_REDIS_URL / REDIS_URL, your own instance.
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { RealtimeGateway } from '@communication/realtime/realtime.gateway';
import { PRESENCE_OFFLINE_GRACE_MS } from '@communication/realtime/presence.service';
import { SupervisionModule } from '../../src/supervision/supervision.module';
import { SupervisionConversationService } from '../../src/supervision/supervision-conversation.service';
import { CommEvent } from '@communication/contracts/events';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ioClient: (url: string, opts: Record<string, unknown>) => ClientSocket = require(
  path.join(path.dirname(require.resolve('socket.io')), '..', 'client-dist', 'socket.io.js'),
);
interface ClientSocket {
  on(event: string, fn: (...a: unknown[]) => void): void;
  onAny(fn: (event: string, ...a: unknown[]) => void): void;
  emit(event: string, ...a: unknown[]): void;
  close(): void;
}

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'chat-basics-e2e-password-1';
const DOMAIN = 'chatbasics.qa.jawwid.test';
const SLUG = 'cbe2e-';

const g = buildGraph();
let app: INestApplication;
let worker: OutboxWorker;
let gateway: RealtimeGateway;
let supervisionConversationId: string;
let origin: string;
let base: string;
let m: SeedManifest;
const sockets: ClientSocket[] = [];
const tokens = new Map<string, string>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Frame = { event: string; payload: Record<string, unknown> };
interface Listener {
  socket: ClientSocket;
  inbox: Frame[];
  /** Resolves with the first matching frame (already received or yet to come); fails after 8 s. */
  waitFor(event: string, pred?: (p: Record<string, unknown>) => boolean): Promise<Record<string, unknown>>;
  has(event: string, pred?: (p: Record<string, unknown>) => boolean): boolean;
}

async function login(subject: string): Promise<string> {
  const cached = tokens.get(subject);
  if (cached) return cached;
  const r = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: subject, password: PASSWORD }),
  });
  if (r.status !== 200) throw new Error(`login ${subject}: ${r.status}`);
  const token = ((await r.json()) as { accessToken: string }).accessToken;
  tokens.set(subject, token);
  return token;
}

async function api<T = Record<string, any>>(
  who: string,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: T; code?: string }> {
  const r = await fetch(`${base}${url}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await login(who)}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await r.json().catch(() => ({}))) as T & { error?: { code?: string } };
  return { status: r.status, json, code: (json as { error?: { code?: string } }).error?.code };
}

/** Delivers whatever the actions above put on the outbox, to the connected sockets. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) if ((await worker.drain()) === 0) break;
}

/** A socket for [who], subscribed to [conversationId] (if given), recording every frame. */
async function listener(who: string, conversationId?: string): Promise<Listener> {
  const token = await login(who);
  const socket = ioClient(origin, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token } });
  sockets.push(socket);
  const inbox: Frame[] = [];
  socket.onAny((event, payload) => inbox.push({ event, payload: (payload ?? {}) as Record<string, unknown> }));
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', () => resolve());
    socket.on('connect_error', (e) => reject(e));
  });
  if (conversationId) {
    let answer: { ok: boolean; code?: string } = { ok: false };
    for (let attempt = 0; attempt < 10; attempt++) {
      answer = await new Promise((r) => socket.emit('conversation.subscribe', { conversationId }, r));
      if (answer.ok || answer.code !== 'COMM.UNKNOWN_ACTOR') break;
      await sleep(100);
    }
    if (!answer.ok) throw new Error(`${who} could not subscribe: ${answer.code}`);
  }
  const has: Listener['has'] = (event, pred) => inbox.some((e) => e.event === event && (!pred || pred(e.payload)));
  return {
    socket,
    inbox,
    has,
    waitFor: (event, pred) =>
      new Promise((resolve, reject) => {
        const deadline = Date.now() + 8_000;
        const tick = () => {
          const hit = inbox.find((e) => e.event === event && (!pred || pred(e.payload)));
          if (hit) return resolve(hit.payload);
          if (Date.now() > deadline) return reject(new Error(`timed out waiting for ${event}; got ${inbox.map((e) => e.event).join(',')}`));
          setTimeout(tick, 20);
        };
        tick();
      }),
  };
}

const statusOf = (messageId: string, status: string) => (p: Record<string, unknown>) =>
  ((p.items as Array<{ messageId: string; status: string }>) ?? []).some((i) => i.messageId === messageId && i.status === status);

async function send(who: string, conversationId: string, body: string) {
  const r = await api<{ id: string; seq: string }>(who, 'POST', `/conversations/${conversationId}/messages`, {
    body,
    clientMessageId: randomUUID(),
  });
  expect(r.status).toBe(201);
  return r.json;
}

async function ownStatus(who: string, conversationId: string, messageId: string): Promise<string | null> {
  const r = await api<{ messages: Array<{ id: string; status: string | null }> }>(who, 'GET', `/conversations/${conversationId}/messages?limit=50`);
  return r.json.messages.find((x) => x.id === messageId)?.status ?? null;
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  const orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'Chat basics e2e academy')`,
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
    imports: [PlatformModule, AuthModule, CommunicationModule, SupervisionModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  worker = app.get(OutboxWorker, { strict: false });
  gateway = app.get(RealtimeGateway, { strict: false });
  // The owner's real case: the teacher's TEACHER_SUPERVISION conversation (teacher + the Teachers department seated;
  // the super admin is NOT seated and writes by standing). Not the seed's private teacher<->supervisor direct, which
  // only its two members may write in.
  supervisionConversationId = (
    await app.get(SupervisionConversationService, { strict: false }).ensureOwn(m.teachers[0]!.id)
  ).conversationId;
  origin = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}`;
  base = `${origin}/api/v1`;
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  await sleep(100);
});

afterAll(async () => {
  const redis = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && redis && redis.status !== 'end'; i++) await sleep(50);
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

/** The owner's case: a teacher's supervision conversation; the super admin is NOT seated (standing only). */
const supervision = () => ({
  conversationId: supervisionConversationId,
  teacher: m.teachers[0]!,
  admin: m.superAdmin,
});

describe('chat basics e2e: ticks', () => {
  it('teacher -> super admin: sent, then delivered, then read reach the teacher live', async () => {
    const { conversationId, teacher, admin } = supervision();
    const t = await listener(teacher.subject, conversationId);
    await listener(admin.subject, conversationId);

    const msg = await send(teacher.subject, conversationId, 'ticks: teacher to supervision');
    expect(await ownStatus(teacher.subject, conversationId, msg.id)).toBe('sent');

    expect((await api(admin.subject, 'POST', `/conversations/${conversationId}/messages/delivered`, { upToSeq: msg.seq })).status).toBe(201);
    await flush();
    await t.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'delivered'));
    expect(await ownStatus(teacher.subject, conversationId, msg.id)).toBe('delivered');

    expect((await api(admin.subject, 'POST', `/conversations/${conversationId}/messages/read`, { upToSeq: msg.seq })).status).toBe(201);
    await flush();
    await t.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'read'));
    expect(await ownStatus(teacher.subject, conversationId, msg.id)).toBe('read');
  });

  it('super admin -> teacher: the teacher reading turns the super admin ticks, live', async () => {
    const { conversationId, teacher, admin } = supervision();
    await listener(teacher.subject, conversationId);
    const a = await listener(admin.subject, conversationId);

    const msg = await send(admin.subject, conversationId, 'ticks: super admin to teacher');
    expect(await ownStatus(admin.subject, conversationId, msg.id)).toBe('sent');

    await api(teacher.subject, 'POST', `/conversations/${conversationId}/messages/delivered`, { upToSeq: msg.seq });
    await flush();
    await a.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'delivered'));

    await api(teacher.subject, 'POST', `/conversations/${conversationId}/messages/read`, { upToSeq: msg.seq });
    await flush();
    await a.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'read'));
    expect(await ownStatus(admin.subject, conversationId, msg.id)).toBe('read');
  });

  // The group rule (every non-staff recipient must have it) is covered by the unit spec pd037-message-status; here the
  // family direct chat has exactly one non-staff recipient, so one parent drives the ticks end to end.
  it('a family direct chat: the supervisor sees delivered then read once the parent has it', async () => {
    const family = m.families.find((f) => f.directs.length > 0)!;
    const group = family.directs[0]!;
    const supervisor = [...m.supervisors, ...m.backups].find((s) => s.id === group.supervisorId)!;
    const s = await listener(supervisor.subject, group.conversationId);
    await listener(family.parent.subject, group.conversationId);

    const msg = await send(supervisor.subject, group.conversationId, 'ticks: group');
    expect(await ownStatus(supervisor.subject, group.conversationId, msg.id)).toBe('sent');

    await api(family.parent.subject, 'POST', `/conversations/${group.conversationId}/messages/delivered`, { upToSeq: msg.seq });
    await flush();
    await s.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'delivered'));

    await api(family.parent.subject, 'POST', `/conversations/${group.conversationId}/messages/read`, { upToSeq: msg.seq });
    await flush();
    await s.waitFor(CommEvent.MESSAGE_STATUS, statusOf(msg.id, 'read'));
  });
});

describe('chat basics e2e: typing and recording', () => {
  it('typing and recording flow both ways between the teacher and the super admin (HTTP in, socket out)', async () => {
    const { conversationId, teacher, admin } = supervision();
    const t = await listener(teacher.subject, conversationId);
    const a = await listener(admin.subject, conversationId);
    const ping = (who: string, typing: boolean, activity?: string) =>
      api(who, 'POST', `/conversations/${conversationId}/typing`, { typing, ...(activity ? { activity } : {}) });

    // teacher -> super admin
    expect((await ping(teacher.subject, true)).status).toBe(201);
    const typing = await a.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === teacher.id);
    expect(typing.activity ?? 'typing').toBe('typing');
    expect((await ping(teacher.subject, true, 'recording')).status).toBe(201);
    await a.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === teacher.id && p.activity === 'recording');
    expect((await ping(teacher.subject, false)).status).toBe(201);
    await a.waitFor(CommEvent.TYPING_STOPPED, (p) => p.actorId === teacher.id);
    // (over HTTP the server cannot tell which socket is the typist's: clients ignore their own actorId)

    // super admin -> teacher
    expect((await ping(admin.subject, true)).status).toBe(201);
    await t.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === admin.id);
    expect((await ping(admin.subject, true, 'recording')).status).toBe(201);
    await t.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === admin.id && p.activity === 'recording');
    expect((await ping(admin.subject, false)).status).toBe(201);
    await t.waitFor(CommEvent.TYPING_STOPPED, (p) => p.actorId === admin.id);
    expect(a.has(CommEvent.TYPING_STARTED, (p) => p.actorId === admin.id)).toBe(false);
  });

  it('the same over the socket frames the apps use (typing.start with activity, typing.stop)', async () => {
    // The previous test left this pair's 3 s broadcast floor in Redis: wait it out.
    await sleep(3_200);
    const { conversationId, teacher, admin } = supervision();
    const t = await listener(teacher.subject, conversationId);
    const a = await listener(admin.subject, conversationId);
    t.socket.emit('typing.start', { conversationId, activity: 'recording' });
    await a.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === teacher.id && p.activity === 'recording');
    t.socket.emit('typing.stop', { conversationId });
    await a.waitFor(CommEvent.TYPING_STOPPED, (p) => p.actorId === teacher.id);
    a.socket.emit('typing.start', { conversationId });
    await t.waitFor(CommEvent.TYPING_STARTED, (p) => p.actorId === admin.id);
    a.socket.emit('typing.stop', { conversationId });
    await t.waitFor(CommEvent.TYPING_STOPPED, (p) => p.actorId === admin.id);
  });
});

describe('chat basics e2e: edit your own message', () => {
  async function editFlow(author: string, authorId: string, viewer: string, conversationId: string) {
    // Someone with no part in the conversation at all must be refused (a supervisor may moderate, so is no test of that).
    const outsider = m.teachers[m.teachers.length - 1]!;
    const v = await listener(viewer, conversationId);
    const msg = await send(author, conversationId, 'before edit');
    const r = await api<{ body: string; editedAt: string | null }>(author, 'PATCH', `/conversations/${conversationId}/messages/${msg.id}`, { body: 'after edit' });
    expect(r.status).toBe(200);
    expect(r.json.body).toBe('after edit');
    await flush();
    const frame = await v.waitFor(CommEvent.MESSAGE_UPDATED, (p) => p.messageId === msg.id);
    expect(frame.editedAt).toEqual(expect.any(String));
    const list = await api<{ messages: Array<{ id: string; body: string; editedAt: string | null }> }>(viewer, 'GET', `/conversations/${conversationId}/messages?limit=50`);
    const got = list.json.messages.find((x) => x.id === msg.id)!;
    expect(got.body).toBe('after edit');
    expect(got.editedAt).toEqual(expect.any(String));
    // not someone else's message: a stranger is refused
    const other = await api(outsider.subject, 'PATCH', `/conversations/${conversationId}/messages/${msg.id}`, { body: 'hijack' });
    expect(other.status).toBeGreaterThanOrEqual(400);
    return msg;
  }

  it('a teacher edits their own message; the super admin gets message.updated and GET shows editedAt', async () => {
    const { conversationId, teacher, admin } = supervision();
    await editFlow(teacher.subject, teacher.id, admin.subject, conversationId);
  });

  it('a parent edits their own message in the direct chat with the supervisor', async () => {
    const family = m.families.find((f) => f.directs.length > 0)!;
    const direct = family.directs[0]!;
    const supervisor = [...m.supervisors, ...m.backups].find((s) => s.id === direct.supervisorId)!;
    await editFlow(family.parent.subject, family.parent.id, supervisor.subject, direct.conversationId);
  });

  it('staff (the super admin) edits their own message; the teacher sees it', async () => {
    const { conversationId, teacher, admin } = supervision();
    await editFlow(admin.subject, admin.id, teacher.subject, conversationId);
  });

  it('an edit past the 15-minute window is refused', async () => {
    const { conversationId, teacher } = supervision();
    const msg = await send(teacher.subject, conversationId, 'too old to edit');
    await g.prisma.$executeRawUnsafe(
      `update chat.message set created_at = now() - interval '16 minutes' where id = '${msg.id}'::uuid`,
    );
    const r = await api(teacher.subject, 'PATCH', `/conversations/${conversationId}/messages/${msg.id}`, { body: 'late' });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.code).toBe('COMM.EDIT_WINDOW_EXPIRED');
  });
});

describe('chat basics e2e: online / last seen', () => {
  const presenceOf = async (who: string, query: string) => {
    const r = await api<{ presence: Array<{ actorId: string; online: boolean; lastSeenAt: string | null }> }>(who, 'GET', `/presence?${query}`);
    expect(r.status).toBe(200);
    return r.json.presence;
  };

  it('teacher and super admin see each other online, and the disconnect announces offline with last seen', async () => {
    const { conversationId, teacher, admin } = supervision();
    const t = await listener(teacher.subject, conversationId);
    const a = await listener(admin.subject, conversationId);

    // The teacher asks about the super admin (as staff, as the app does for a message author); the super admin about the teacher.
    const seenByTeacher = (await presenceOf(teacher.subject, `staff=${admin.id}`)).find((p) => p.actorId === admin.id);
    expect(seenByTeacher).toMatchObject({ online: true });
    const seenByAdmin = (await presenceOf(admin.subject, `teachers=${teacher.id}`)).find((p) => p.actorId === teacher.id);
    expect(seenByAdmin).toMatchObject({ online: true });

    // The other side drops. "Offline" is announced once the grace has passed (the sweep runs every 5 s in production):
    // run the sweep as of just after the grace.
    a.socket.close();
    await sleep(400);
    await gateway.sweepPresence(Date.now() + PRESENCE_OFFLINE_GRACE_MS + 1_000);
    const gone = await t.waitFor(CommEvent.PRESENCE_CHANGED, (p) => p.actorId === admin.id && p.state === 'offline');
    expect(typeof gone.lastSeenAt).toBe('string');
    const after = (await presenceOf(teacher.subject, `staff=${admin.id}`)).find((p) => p.actorId === admin.id);
    expect(after?.online).toBe(false);
    expect(after?.lastSeenAt).toEqual(expect.any(String));

    t.socket.close();
    const a2 = await listener(admin.subject, conversationId);
    await sleep(400);
    await gateway.sweepPresence(Date.now() + PRESENCE_OFFLINE_GRACE_MS + 1_000);
    await a2.waitFor(CommEvent.PRESENCE_CHANGED, (p) => p.actorId === teacher.id && p.state === 'offline');
    const teacherGone = (await presenceOf(admin.subject, `teachers=${teacher.id}`)).find((p) => p.actorId === teacher.id);
    expect(teacherGone?.online).toBe(false);
    expect(teacherGone?.lastSeenAt).toEqual(expect.any(String));
  });

  it('a parent sees the staff peer in their direct chat as online', async () => {
    const family = m.families.find((f) => f.directs.length > 0)!;
    const direct = family.directs[0]!;
    const supervisor = [...m.supervisors, ...m.backups].find((s) => s.id === direct.supervisorId)!;
    await listener(family.parent.subject, direct.conversationId);
    await listener(supervisor.subject, direct.conversationId);
    const seen = (await presenceOf(family.parent.subject, `contacts=${supervisor.id}`)).find((p) => p.actorId === supervisor.id);
    expect(seen).toMatchObject({ online: true });
    // and the supervisor sees the parent
    const back = (await presenceOf(supervisor.subject, `contacts=${family.parent.id}`)).find((p) => p.actorId === family.parent.id);
    expect(back).toMatchObject({ online: true });
  });
});
