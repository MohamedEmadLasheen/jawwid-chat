/**
 * A supervisor writes only in, and sees only, the groups she runs: another supervisor's group never surfaces in her
 * list, search, notification audience or realtime.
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
import { GroupSubstitutionService } from '../../src/org/group-substitution.service';
import { toLastMessageDto } from '@communication/contracts/dto';
import { messageAudience } from '@communication/outbox/message-audience';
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

const PASSWORD = 'a-supervisor-visibility-password';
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
let substitutions: GroupSubstitutionService;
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
  staffAccount: randomUUID(), staff: randomUUID(), saAccount: randomUUID(), sa: randomUUID(), subAccount: randomUUID(), sub: randomUUID(),
  managerAccount: randomUUID(), manager: randomUUID(),
  parentAccount: randomUUID(), parent: randomUUID(),
  parent2Account: randomUUID(), parent2: randomUUID(),
  teacherAccount: randomUUID(), teacher: randomUUID(),
  family: randomUUID(), learner: randomUUID(),
};
const subject = (who: string) => `vis-${who}-${RUN}`;
let groupId: string;

async function as(who: 'staff' | 'sa' | 'sub' | 'manager' | 'parent' | 'parent2' | 'teacher'): Promise<Client> {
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
    [ids.subAccount, 'staff', 'sub'],
    [ids.parentAccount, 'family', 'parent'],
    [ids.parent2Account, 'family', 'parent2'],
    [ids.teacherAccount, 'teacher', 'teacher'],
  ];
  for (const [id, kind, who] of accounts) {
    await exec(`insert into chat.account (id, organization_id, subject, kind, status, is_active)
                values ('${id}'::uuid, '${ORG}'::uuid, '${subject(who)}', '${kind}', 'active', true)`);
  }
  await exec(`insert into chat.staff (id, organization_id, name, role, account_id) values
    ('${ids.staff}'::uuid, '${ORG}'::uuid, 'Supervisor One', 'admin', '${ids.staffAccount}'::uuid),
    ('${ids.sub}'::uuid, '${ORG}'::uuid, 'Supervisor Two', 'admin', '${ids.subAccount}'::uuid),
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
  substitutions = new GroupSubstitutionService(prisma, conversations, audit);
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




let otherGroupId: string;
let otherFamily: string; let otherLearner: string;
beforeAll(async () => {
  otherFamily = randomUUID(); otherLearner = randomUUID();
  const exec = (sql: string) => prisma.$executeRawUnsafe(sql);
  await exec(`insert into chat.family (id, organization_id, display_name, owner_id, language) values ('${otherFamily}'::uuid, '${ORG}'::uuid, 'family_two', '${ids.sub}'::uuid, 'ar')`);
  await withAssignmentGate(prisma, `insert into chat.learner (id, organization_id, family_id, name, teacher_id) values ('${otherLearner}'::uuid, '${ORG}'::uuid, '${otherFamily}'::uuid, 'learner_two', '${ids.teacher}'::uuid)`);
  await supervise(prisma, ids.sub, [otherLearner], { managerId: ids.manager });
  otherGroupId = (await conversations.ensureStudentGroup(otherLearner, ids.sub)).id;
});
afterEach(() => { for (const c of clients.splice(0)) c.socket.close(); });
afterAll(async () => {
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  await gateway?.onModuleDestroy();
  await new Promise<void>((r) => io?.close(() => r()));
  await prisma.$disconnect();
});

describe('supervisor visibility: Supervisor Two runs her own group and sees no one else\'s', () => {
  it('her list, cross-chat search and starred never surface the other supervisor\'s group', async () => {
    await messages.send({ conversationId: groupId, senderId: ids.staff, body: 'quokka confidential' });
    await messages.send({ conversationId: otherGroupId, senderId: ids.sub, body: 'quokka my own' });
    const mine = (await conversations.listForActor(ids.sub)).map((c) => c.id);
    expect(mine).toContain(otherGroupId);
    expect(mine).not.toContain(groupId);
    const hits = (await messages.searchAll({ actorId: ids.sub, q: 'quokka' })).hits;
    expect(hits.every((h) => h.conversationId === otherGroupId)).toBe(true);
    expect(hits.length).toBeGreaterThan(0);
    await expect(messages.send({ conversationId: groupId, senderId: ids.sub, body: 'not mine' })).rejects.toBeTruthy();
    await expect(messages.list({ conversationId: groupId, actorId: ids.sub })).rejects.toBeTruthy();
  });

  it('realtime: her socket cannot subscribe to the other group, and never receives its events', async () => {
    const two = await connect((await auth.login(subject('sub'), PASSWORD)).accessToken);
    expect((await two.subscribe(groupId)).ok).toBe(false);
    expect((await two.subscribe(otherGroupId)).ok).toBe(true);
    const sent = await messages.send({ conversationId: groupId, senderId: ids.staff, body: 'for my own family only' });
    await worker.drain();
    await sleep(400);
    expect(two.got(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id)).toBe(false);
    expect(JSON.stringify(two.inbox)).not.toContain(groupId);
  });

  it('notifications: she is not in the audience of the other supervisor\'s group', async () => {
    expect(await messageAudience(prisma, groupId, null)).not.toContain(ids.sub);
    expect(await messageAudience(prisma, otherGroupId, null)).not.toContain(ids.staff);
  });

  it('she cannot open a private conversation with a parent of a family she does not run', async () => {
    await expect(conversations.getOrCreateDirect(ids.sub, ids.parent)).rejects.toBeTruthy();
  });
});
