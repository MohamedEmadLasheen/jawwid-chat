/**
 * Staff sends reach the parents' socket at once (repro of the 'arrives with the next message' report).
 * A staff sender who is NOT a member (the department manager by standing; the super admin) sends into a
 * family group; the real OutboxWorker drains and a parent's real socket must get message.created at once.
 *
 *   - "is typing" comes only from a SEATED member (live, not silent, not
 *     observer) and reaches only seated members -- never the manager who reads
 *     the group through PD-8 standing without a seat.
 *   - `message.status` (an audience of one) reaches its author only, and not
 *     even them once they have lost access.
 *
 * A lean single-node copy of realtime-revocation.spec's harness (which is
 * protected, so it is not edited here): one family -- a supervisor admin (a
 * member), two parents, a teacher -- and the department's manager.
 */
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Server, Socket } from 'socket.io';
import { PrismaService } from '@platform/prisma.service';
import { SqlStaffScope } from '@platform/staff-scope';
import { PrismaIdentityService } from '@platform/identity.service';
import { PrismaAuditService } from '@platform/audit.service';
import { AuthService } from '@platform/auth/auth.service';
import { AuthorizationService } from '@platform/authorization.service';
import { PrismaRelationshipService } from '@platform/relationship.service';
import { RealtimeRevocationHub } from '@platform/realtime-revocation';
import { ConversationService } from '@communication/conversations/conversation.service';
import { MessageService } from '@communication/messages/message.service';
import { AttachmentService } from '@communication/attachments/attachment.service';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { OutboxService } from '@communication/outbox/outbox.service';
import { AppConfigService } from '@platform/app-config.service';
import { RealtimeGateway } from '@communication/realtime/realtime.gateway';
import type { TypingService } from '@communication/realtime/typing.service';
import type { PresenceService } from '@communication/realtime/presence.service';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import { TemplateService } from '@communication/notifications/template.service';
import { QuietHoursService } from '@communication/notifications/quiet-hours.service';
import { LoggingPushProvider } from '@communication/notifications/push.provider';
import { RelayRealtimePublisher } from '../../src/infra/realtime/relay.publisher';
import { RealtimeRelay } from '../../src/infra/realtime/realtime-relay.service';
import { listenForOutboxWake, OutboxPacer } from '@communication/outbox/outbox-wake';
import { CommEvent } from '@communication/contracts/events';
import { decodeEnvelope } from '../../src/infra/realtime/realtime-channel';
import { TypingController } from '@communication/api/typing.controller';
import { ActionScope, RATE_LIMITED_ACTION } from '@platform/auth/action-throttle.guard';
import { CommErrorCode } from '@platform/errors';
import { legacyTeacherParentDirect, PinnedCoverage, supervise, truncate, withAssignmentGate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';

jest.setTimeout(60_000);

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

const PASSWORD = 'a-staff-send-realtime-password';
const RUN = randomUUID().slice(0, 8);
const ORG = '00000000-0000-0000-0000-000000000001';
const GRACE_MS = 150;

// The relay tests need Redis. CI maps it to 6410 and sets no REDIS_URL for this job (realtime-delivery.spec.ts does the
// same): the spec names the endpoint itself and restores the environment afterwards.
const RELAY_REDIS_URL = process.env.REALTIME_TEST_REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;

const prisma = new PrismaService();
const identity = new PrismaIdentityService(prisma);
const audit = new PrismaAuditService();

// Typing's Redis debounce is TypingService's own concern; here every ping is new.
const typing = { start: async () => true, stop: async () => true } as unknown as TypingService;
const presence = {
  online: async () => undefined,
  offline: async () => undefined,
  heartbeat: async () => undefined,
} as unknown as PresenceService;

interface Client {
  socket: ClientSocket;
  inbox: Array<{ event: string; payload: unknown }>;
  subscribe(conversationId: string): Promise<{ ok: boolean }>;
  emitAck(event: string, body: unknown): Promise<{ ok: boolean }>;
  got(event: string, pred?: (p: Record<string, unknown>) => boolean): boolean;
  waitFor(event: string, pred?: (p: Record<string, unknown>) => boolean): Promise<void>;
}

const clients: Client[] = [];
let gateway: RealtimeGateway;
let messages: MessageService;
let worker: OutboxWorker;
let conversations: ConversationService;
let auth: AuthService;
let io: Server;
let url: string;

function connect(token: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token } });
    const inbox: Client['inbox'] = [];
    socket.onAny((event, payload) => inbox.push({ event, payload }));
    const got: Client['got'] = (event, pred) =>
      inbox.some((e) => e.event === event && (!pred || pred(e.payload as Record<string, unknown>)));
    const client: Client = {
      socket,
      inbox,
      subscribe: (conversationId) => new Promise((r) => socket.emit('conversation.subscribe', { conversationId }, r)),
      emitAck: (event, body) => new Promise((r) => socket.emit(event, body, r)),
      got,
      waitFor: (event, pred) =>
        new Promise((r, j) => {
          const t = setTimeout(() => j(new Error(`timed out waiting for ${event}`)), 5_000);
          const tick = () => (got(event, pred) ? (clearTimeout(t), r()) : setTimeout(tick, 10));
          tick();
        }),
    };
    clients.push(client);
    socket.on('test.ready', () => resolve(client));
    socket.on('connect_error', (e) => reject(e));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ids = {
  staffAccount: randomUUID(), staff: randomUUID(), saAccount: randomUUID(), sa: randomUUID(),
  managerAccount: randomUUID(), manager: randomUUID(),
  parentAccount: randomUUID(), parent: randomUUID(),
  parent2Account: randomUUID(), parent2: randomUUID(),
  teacherAccount: randomUUID(), teacher: randomUUID(),
  family: randomUUID(), learner: randomUUID(),
};
const subject = (who: string) => `stafsend-${who}-${RUN}`;
let groupId: string;

async function as(who: 'staff' | 'sa' | 'manager' | 'parent' | 'parent2' | 'teacher'): Promise<Client> {
  const c = await connect((await auth.login(subject(who), PASSWORD)).accessToken);
  expect((await c.subscribe(groupId)).ok).toBe(true);
  return c;
}

beforeAll(async () => {
  process.env.REDIS_URL = RELAY_REDIS_URL;
  await prisma.$connect();
  await truncate(prisma);
  const exec = (sql: string) => prisma.$executeRawUnsafe(sql);
  const accounts: Array<[string, string, string]> = [
    [ids.staffAccount, 'staff', 'staff'],
    [ids.managerAccount, 'staff', 'manager'],
    [ids.saAccount, 'staff', 'sa'],
    [ids.parentAccount, 'family', 'parent'],
    [ids.parent2Account, 'family', 'parent2'],
    [ids.teacherAccount, 'teacher', 'teacher'],
  ];
  for (const [id, kind, who] of accounts) {
    await exec(`insert into chat.account (id, organization_id, subject, kind, status, is_active)
                values ('${id}'::uuid, '${ORG}'::uuid, '${subject(who)}', '${kind}', 'active', true)`);
  }
  await exec(`insert into chat.staff (id, organization_id, name, role, account_id) values
    ('${ids.staff}'::uuid, '${ORG}'::uuid, 'admin_p37', 'admin', '${ids.staffAccount}'::uuid),
    ('${ids.manager}'::uuid, '${ORG}'::uuid, 'manager_p37', 'manager', '${ids.managerAccount}'::uuid)`);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    await tx.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role, account_id) values
      ('${ids.sa}'::uuid, '${ORG}'::uuid, 'sa_p37', 'super_admin', '${ids.saAccount}'::uuid)`);
  });
  await exec(`insert into chat.teacher (id, organization_id, name, is_active, account_id) values
    ('${ids.teacher}'::uuid, '${ORG}'::uuid, 'teacher_p37', true, '${ids.teacherAccount}'::uuid)`);
  await exec(`insert into chat.family (id, organization_id, display_name, owner_id, language) values
    ('${ids.family}'::uuid, '${ORG}'::uuid, 'family_p37', '${ids.staff}'::uuid, 'ar')`);
  await exec(`insert into chat.contact (id, organization_id, family_id, name, role_preset, can_message, account_id) values
    ('${ids.parent}'::uuid, '${ORG}'::uuid, '${ids.family}'::uuid, 'parent_p37', 'primary_guardian', true, '${ids.parentAccount}'::uuid),
    ('${ids.parent2}'::uuid, '${ORG}'::uuid, '${ids.family}'::uuid, 'parent_p37b', 'authorized_contact', true, '${ids.parent2Account}'::uuid)`);
  await withAssignmentGate(prisma, `insert into chat.learner (id, organization_id, family_id, name, teacher_id)
    values ('${ids.learner}'::uuid, '${ORG}'::uuid, '${ids.family}'::uuid, 'learner_p37', '${ids.teacher}'::uuid)`);
  // PD-8: the admin supervises the child; the manager runs their department.
  await supervise(prisma, ids.staff, [ids.learner], { managerId: ids.manager });

  const hub = new RealtimeRevocationHub();
  auth = new AuthService(prisma, identity, audit, hub);
  const coverage = new PinnedCoverage();
  const authz = new AuthorizationService(coverage, new SqlStaffScope(prisma));
  conversations = new ConversationService(
    prisma, authz, new OutboxService(), identity, coverage, audit, new PrismaRelationshipService(prisma), hub,
  );
  messages = new MessageService(
    prisma, authz, conversations, new OutboxService(), new AppConfigService(prisma),
    new AttachmentService(prisma, authz, conversations, new SignedLocalObjectStorage()), audit, identity,
  );
  gateway = new RealtimeGateway(authz, conversations, typing, presence, messages, auth, hub);
  const server = http.createServer();
  io = new Server(server, { transports: ['websocket'] });
  worker = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), gateway as never, identity);
  gateway.server = io;
  gateway.afterInit();
  io.on('connection', (s: Socket) => {
    const ready = gateway.handleConnection(s as never);
    s.on('conversation.subscribe', async (body: unknown, ack?: (r: unknown) => void) =>
      ack?.(await gateway.subscribe(s as never, body as never)));
    s.on('typing.start', async (body: unknown, ack?: (r: unknown) => void) =>
      ack?.(await gateway.typingStart(s as never, body as never)));
    s.on('typing.stop', async (body: unknown, ack?: (r: unknown) => void) =>
      ack?.(await gateway.typingStop(s as never, body as never)));
    s.on('message.delivered', async (body: unknown, ack?: (r: unknown) => void) =>
      ack?.(await gateway.delivered(s as never, body as never)));
    s.on('disconnect', () => void gateway.handleDisconnect(s as never));
    void ready.then(() => s.connected && s.emit('test.ready'));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  for (const [id] of accounts) await auth.setPassword(id, PASSWORD);
  groupId = (await conversations.ensureStudentGroup(ids.learner, ids.staff)).id;
});

afterEach(async () => { for (const c of clients.splice(0)) c.socket.close(); });
afterAll(async () => {
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  await gateway?.onModuleDestroy();
  await new Promise<void>((r) => io?.close(() => r()));
  await prisma.$disconnect();
});

describe('a staff message reaches the parents at once', () => {
  it.each([['manager'], ['sa']] as const)('%s sends into the group: the parent socket gets message.created and the next list shows it', async (who) => {
    const parent = await as('parent');
    const sender = ids[who];
    expect(await conversations.membershipOf(groupId, sender)).toBeNull(); // really a non-member
    const sent = await messages.send({ conversationId: groupId, senderId: sender, body: `hello from ${who}` });
    await worker.drain();
    await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id);
    const page = await messages.list({ conversationId: groupId, actorId: ids.parent, after: String(Number(sent.seq) - 1) });
    expect(page.messages.map((m) => m.id)).toContain(sent.id);
  });
});

describe('the production topology: the worker has no socket server and relays through Redis', () => {
  it.each([['manager'], ['sa'], ['staff']] as const)('%s: send -> worker drain -> Redis relay -> the parent socket', async (who) => {
    const relay = new RealtimeRelay(gateway);
    await relay.start();
    const publisher = new RelayRealtimePublisher({} as never); // a worker process: no local server
    const remote = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), publisher as never, identity);
    try {
      const parent = await as('parent');
      const t0 = Date.now();
      const sent = await messages.send({ conversationId: groupId, senderId: ids[who], body: `relay ${who}` });
      await remote.drain();
      await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id);
      expect(Date.now() - t0).toBeLessThan(3000);
    } finally {
      await publisher.onModuleDestroy();
      await relay.onModuleDestroy();
    }
  });
});

describe('latency with the real worker loop (wake hints + pacer), worker and API apart', () => {
  it('every staff message arrives within 2 s, sent one after another', async () => {
    const relay = new RealtimeRelay(gateway);
    await relay.start();
    const publisher = new RelayRealtimePublisher({} as never);
    const remote = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), publisher as never, identity);
    const pacer = new OutboxPacer({ pollMs: 1000, idleMs: 5000, wakePollMs: 50, wakeWindowMs: 2000 });
    const closeWake = await listenForOutboxWake(() => pacer.wake());
    let running = true;
    const loop = (async () => {
      while (running) {
        let n = 0;
        try { n = await remote.drain(100); } catch { /* retried */ }
        await pacer.pause(pacer.delayAfter(n));
      }
    })();
    try {
      const parent = await as('parent');
      const lat: number[] = [];
      for (const who of ['manager', 'sa', 'manager', 'sa', 'manager', 'sa'] as const) {
        const t0 = Date.now();
        const sent = await messages.send({ conversationId: groupId, senderId: ids[who], body: `loop ${who} ${lat.length}` });
        await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id);
        lat.push(Date.now() - t0);
        await sleep(2500 + 100 * lat.length); // quiet gaps longer than the wake window: the idle backoff is in play
      }
      // eslint-disable-next-line no-console
      console.log('staff send -> parent socket latency (ms):', lat.join(', '));
      expect(Math.max(...lat)).toBeLessThan(2000);
    } finally {
      running = false; pacer.wake(); await loop; await closeWake?.();
      await publisher.onModuleDestroy(); await relay.onModuleDestroy();
    }
  }, 60_000);
});

describe('the same, in a FAMILY group (a group about children of one family, made by their supervisor)', () => {
  it.each([['manager'], ['sa'], ['staff']] as const)('%s sends: the parent socket gets message.created, in the real worker topology', async (who) => {
    const family = await conversations.createFamilyGroup(ids.staff, { learnerIds: [ids.learner], contactIds: [ids.parent, ids.parent2], teacherIds: [], title: 'family group' });
    const relay = new RealtimeRelay(gateway);
    await relay.start();
    const publisher = new RelayRealtimePublisher({} as never);
    const remote = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), publisher as never, identity);
    try {
      const c = await connect((await auth.login(subject('parent'), PASSWORD)).accessToken);
      expect((await c.subscribe(family.id)).ok).toBe(true);
      const sent = await messages.send({ conversationId: family.id, senderId: ids[who], body: `family ${who}` });
      await remote.drain();
      await c.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id);
      const page = await messages.list({ conversationId: family.id, actorId: ids.parent, after: String(Number(sent.seq) - 1) });
      expect(page.messages.map((m) => m.id)).toContain(sent.id);
    } finally {
      await publisher.onModuleDestroy(); await relay.onModuleDestroy();
    }
  });
});

describe('a delivery that fails once on the API node is retried, not lost', () => {
  it('a lock timeout on the first attempt still reaches the parent socket (the outbox row is already published)', async () => {
    const relay = new RealtimeRelay(gateway);
    await relay.start();
    const publisher = new RelayRealtimePublisher({} as never);
    const remote = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), publisher as never, identity);
    const spy = jest.spyOn(gateway, 'deliverToConversationLocally').mockRejectedValueOnce(new Error('lock timeout'));
    try {
      const parent = await as('parent');
      const sent = await messages.send({ conversationId: groupId, senderId: ids.sa, body: 'retry me' });
      await remote.drain();
      await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id);
      expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      spy.mockRestore();
      await publisher.onModuleDestroy(); await relay.onModuleDestroy();
    }
  });
});
