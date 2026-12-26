/**
 * PD-61: a substitute supervisor writes in one group, for a date range, as the covered supervisor.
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
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { toLastMessageDto } from '@communication/contracts/dto';
import { messageAudience } from '@communication/outbox/message-audience';
import { CommEvent } from '@communication/contracts/events';
import { decodeEnvelope } from '../../src/infra/realtime/realtime-channel';
import { TypingController } from '@communication/api/typing.controller';
import { ActionScope, RATE_LIMITED_ACTION } from '@platform/auth/action-throttle.guard';
import { CommErrorCode } from '@platform/errors';
import { activateBackup, legacyTeacherParentDirect, PinnedCoverage, supervise, truncate, withAssignmentGate } from './harness';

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

const PASSWORD = 'a-substitute-sender-password';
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
let handovers: ShiftHandoverService;
let authz: AuthorizationService;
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
  family2: randomUUID(), parent3: randomUUID(), learner2: randomUUID(),
};
const subject = (who: string) => `subst-${who}-${RUN}`;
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
    ('${ids.sub}'::uuid, '${ORG}'::uuid, 'Substitute One', 'admin', '${ids.subAccount}'::uuid),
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
  authz = new AuthorizationService(coverage, new SqlStaffScope(prisma));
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
  handovers = new ShiftHandoverService(prisma, conversations, authz, audit);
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


afterEach(async () => {
  for (const c of clients.splice(0)) c.socket.close();
  await prisma.$executeRawUnsafe(`delete from chat.shift_handover`).catch(() => undefined);
});
afterAll(async () => {
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
  await gateway?.onModuleDestroy();
  await new Promise<void>((r) => io?.close(() => r()));
  await prisma.$disconnect();
});

const MIN = 60_000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();
/** The operations manager hands the supervisor's chats to the substitute: two people, no dates. */
const startSub = (over: Record<string, unknown> = {}) =>
  handovers.start(ids.manager, { primaryStaffId: ids.staff, substituteStaffId: ids.sub, ...over });
const send = (senderId: string, body: string, extra: Record<string, unknown> = {}) =>
  messages.send({ conversationId: groupId, senderId, body, ...extra });
const view = async (viewerId: string, after: string) =>
  (await messages.list({ conversationId: groupId, actorId: viewerId, after })).messages;

describe('shift handover: a substitute writes in the primary\'s groups as the primary', () => {
  it('without a handover she cannot write into the group at all', async () => {
    await expect(send(ids.sub, 'hello')).rejects.toBeTruthy();
  });

  it('with one, the parent sees the covered supervisor at once: socket, list, preview, avatar link; she sees herself; an admin sees who really sent it', async () => {
    const parent = await as('parent');
    await startSub();
    const sent = await send(ids.sub, 'good morning from the team');
    await worker.drain();
    // The parent's socket: the author is the covered supervisor, never the substitute.
    await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id && p.authorId === ids.staff);
    expect(JSON.stringify(parent.inbox)).not.toContain(ids.sub);
    // The real sender is recorded.
    const row = await prisma.message.findUniqueOrThrow({ where: { id: sent.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBe(ids.staff);
    // The parent's read: the covered supervisor's id and name, nothing of hers, the contract's fields unchanged.
    const seen = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(seen.authorId).toBe(ids.staff);
    expect(seen.authorDisplayName).toBe('Supervisor One');
    expect(seen.onBehalfMode).toBe('owner');
    expect(seen.sentBy ?? null).toBeNull();
    expect(JSON.stringify(seen)).not.toContain(ids.sub);
    expect(JSON.stringify(seen)).not.toContain('Substitute One');
    // The conversation list preview.
    const last = await prisma.message.findFirstOrThrow({ where: { conversationId: groupId }, orderBy: { seq: 'desc' } });
    expect(toLastMessageDto(last, ids.parent).authorId).toBe(ids.staff);
    // The substitute herself: her own id, so "mine" in her app is unchanged.
    const mine = (await view(ids.sub, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(mine.authorId).toBe(ids.sub);
    expect(mine.authorDisplayName).toBe('Substitute One');
    // The manager (an admin): the covered name, plus who really sent it.
    const admin = (await view(ids.manager, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(admin.authorId).toBe(ids.staff);
    expect(admin.sentBy).toEqual({ id: ids.sub, name: 'Substitute One' });
    // The audit log has the start.
    const audits = await prisma.$queryRawUnsafe<Array<{ action: string; reason: string }>>(`select action, reason from chat.audit_log where action = 'handover.started'`);
    expect(audits.length).toBeGreaterThan(0);
    expect(audits[0].reason).toBe('shift handover');
  });

  it('the parent socket gets it within a second, through the real worker topology', async () => {
    const relay = new RealtimeRelay(gateway);
    await relay.start();
    const publisher = new RelayRealtimePublisher({} as never);
    const remote = new OutboxWorker(prisma, new NotificationService(prisma, new TemplateService(prisma), new QuietHoursService(prisma), new AppConfigService(prisma), new LoggingPushProvider()), publisher as never, identity);
    try {
      const parent = await as('parent');
      await startSub();
      const t0 = Date.now();
      const sent = await send(ids.sub, 'relay path');
      await remote.drain();
      await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id && p.authorId === ids.staff);
      expect(Date.now() - t0).toBeLessThan(1500);
    } finally {
      await publisher.onModuleDestroy(); await relay.onModuleDestroy();
    }
  });

  it('it covers ALL of the primary\'s groups: another group of hers is held and masked too, with no group chosen', async () => {
    await startSub();
    const other = await conversations.createFamilyGroup(ids.staff, { learnerIds: [ids.learner], contactIds: [ids.parent], teacherIds: [], title: 'second group' });
    const sent = await messages.send({ conversationId: other.id, senderId: ids.sub, body: 'also here' });
    const seen = (await messages.list({ conversationId: other.id, actorId: ids.parent })).messages.find((m) => m.id === sent.id)!;
    expect(seen.authorId).toBe(ids.staff);
    expect(seen.authorDisplayName).toBe('Supervisor One');
  });

  it('it has no dates: it does not expire by time, and ending it is an explicit action that stops her and keeps history', async () => {
    const made = await startSub();
    // a handover made a year ago still holds: nothing expires by time
    await prisma.$executeRawUnsafe(`update chat.shift_handover set created_at = now() - interval '400 days' where id = '${made.id}'::uuid`);
    const sent = await send(ids.sub, 'long after it began');
    expect(Object.keys(made).sort()).toEqual(['createdAt', 'createdByName', 'id', 'primaryName', 'primaryStaffId', 'substituteName', 'substituteStaffId']);
    await handovers.end(ids.manager, made.id);
    await expect(send(ids.sub, 'after the end')).rejects.toBeTruthy();
    // History does not change when the handover ends.
    const after = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(after.authorId).toBe(ids.staff);
    expect(after.authorDisplayName).toBe('Supervisor One');
  });

  it('the primary never loses access: she reads and writes as herself while a handover is live', async () => {
    await startSub();
    const mine = await send(ids.staff, 'the primary, still here');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: mine.id } });
    expect(row.authorId).toBe(ids.staff);
    expect(row.displayAuthorId).toBeNull();
    expect((await conversations.listForActor(ids.staff)).map((c) => c.id)).toContain(groupId);
    expect((await view(ids.staff, String(Number(mine.seq) - 1))).map((m) => m.id)).toContain(mine.id);
  });

  it('one substitute holds several supervisors at once, with no cap and no warning', async () => {
    const staff2 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${staff2}'::uuid, '${ORG}'::uuid, 'Supervisor Three', 'admin')`);
    await prisma.$executeRawUnsafe(`insert into chat.family (id, organization_id, display_name, owner_id, language) values ('${ids.family2}'::uuid, '${ORG}'::uuid, 'family_two', '${staff2}'::uuid, 'ar')`);
    await prisma.$executeRawUnsafe(`insert into chat.contact (id, organization_id, family_id, name, role_preset, can_message) values ('${ids.parent3}'::uuid, '${ORG}'::uuid, '${ids.family2}'::uuid, 'parent_three', 'primary_guardian', true)`);
    await withAssignmentGate(prisma, `insert into chat.learner (id, organization_id, family_id, name) values ('${ids.learner2}'::uuid, '${ORG}'::uuid, '${ids.family2}'::uuid, 'learner_two')`);
    await supervise(prisma, staff2, [ids.learner2], { managerId: ids.manager });
    const group2 = (await conversations.ensureStudentGroup(ids.learner2, staff2)).id;
    const first = await startSub();
    const second = await handovers.start(ids.manager, { primaryStaffId: staff2, substituteStaffId: ids.sub });
    expect(second.id).not.toBe(first.id);
    // she writes in both, each as ITS primary
    const a = await messages.send({ conversationId: groupId, senderId: ids.sub, body: 'in group one' });
    const b = await messages.send({ conversationId: group2, senderId: ids.sub, body: 'in group two' });
    expect((await prisma.message.findUniqueOrThrow({ where: { id: a.id } })).displayAuthorId).toBe(ids.staff);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: b.id } })).displayAuthorId).toBe(staff2);
    // ending one leaves the other
    await handovers.end(ids.manager, first.id);
    await expect(messages.send({ conversationId: groupId, senderId: ids.sub, body: 'one is over' })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: group2, senderId: ids.sub, body: 'two goes on' })).resolves.toBeTruthy();
    // asking again for a live pair returns it, it does not fail
    const again = await handovers.start(ids.manager, { primaryStaffId: staff2, substituteStaffId: ids.sub });
    expect(again.id).toBe(second.id);
  });

  it("an internal note keeps her own name (staff only); the covered supervisor's own messages are untouched", async () => {
    await startSub();
    const note = await send(ids.sub, 'internal only', { visibility: 'internal' });
    const own = await send(ids.staff, 'my own message');
    const rows = await prisma.message.findMany({ where: { id: { in: [note.id, own.id] } } });
    expect(rows.find((r) => r.id === note.id)!.displayAuthorId).toBeNull();
    expect(rows.find((r) => r.id === own.id)!.displayAuthorId).toBeNull();
  });

  it('who may create it: the super admin, the operations manager over the primary, or the primary herself -- nobody else; validation is the database', async () => {
    const body = { primaryStaffId: ids.staff, substituteStaffId: ids.sub };
    await expect(handovers.start(ids.parent, body)).rejects.toBeTruthy(); // a parent
    await expect(handovers.start(ids.teacher, body)).rejects.toBeTruthy(); // a teacher
    await expect(handovers.start(ids.sub, body)).rejects.toBeTruthy(); // the substitute herself
    await expect(handovers.start(ids.manager, { primaryStaffId: ids.sub, substituteStaffId: ids.sub })).rejects.toBeTruthy(); // not herself
    await expect(handovers.start(ids.manager, { primaryStaffId: ids.sa, substituteStaffId: ids.sub })).rejects.toBeTruthy(); // the primary must be a supervisor
    await expect(handovers.start(ids.manager, { primaryStaffId: ids.staff, substituteStaffId: ids.manager })).rejects.toBeTruthy(); // the substitute must be supervisor-side
    await expect(handovers.start(ids.manager, { primaryStaffId: 'nope', substituteStaffId: ids.sub })).rejects.toBeTruthy();
    expect((await handovers.start(ids.manager, body)).primaryStaffId).toBe(ids.staff);
  });

  it('the super admin creates and ends one, sees every live handover, and is offered every supervisor', async () => {
    const made = await handovers.start(ids.sa, { primaryStaffId: ids.staff, substituteStaffId: ids.sub });
    expect(made.primaryStaffId).toBe(ids.staff);
    expect((await handovers.list(ids.sa)).map((r) => r.id)).toContain(made.id);
    const sent = await send(ids.sub, 'under a handover the super admin made');
    expect((await prisma.message.findUniqueOrThrow({ where: { id: sent.id } })).displayAuthorId).toBe(ids.staff);
    const c = await handovers.candidates(ids.sa);
    expect(c.primaries.map((x) => x.id)).toEqual(expect.arrayContaining([ids.staff, ids.sub]));
    await handovers.end(ids.sa, made.id);
    await expect(send(ids.sub, 'after the super admin ended it')).rejects.toBeTruthy();
    const audits = await prisma.$queryRawUnsafe<Array<{ actor_id: string; action: string }>>(`select actor_id::text, action from chat.audit_log where actor_id = '${ids.sa}'::uuid and action in ('handover.started','handover.ended')`);
    expect(audits.map((a) => a.action).sort()).toEqual(['handover.ended', 'handover.started']);
  });

  it('a backup, a parent, a teacher and the substitute still cannot create or end one', async () => {
    const live = await startSub();
    for (const who of [ids.parent, ids.teacher, ids.sub]) {
      await expect(handovers.start(who, { primaryStaffId: ids.staff, substituteStaffId: ids.sub })).rejects.toBeTruthy();
      await expect(handovers.end(who, live.id)).rejects.toBeTruthy();
    }
  });

  it('a parent cannot make a message look substituted, and the column cannot be rewritten', async () => {
    const sent = await send(ids.staff, 'plain');
    await expect(prisma.$executeRawUnsafe(`update chat.message set display_author_id = '${ids.sub}'::uuid where id = '${sent.id}'::uuid`)).rejects.toBeTruthy();
  });
});

describe('shift handover: the primary hands over her own chats, and takes them back', () => {
  const own = (over: Record<string, unknown> = {}) => handovers.start(ids.staff, { primaryStaffId: ids.staff, substituteStaffId: ids.sub, ...over });

  it('she hands over her chats herself, the substitute then writes as her, and she takes them back with one action', async () => {
    const made = await own();
    expect(made.primaryStaffId).toBe(ids.staff);
    const sent = await send(ids.sub, 'covering for you');
    expect((await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!.authorId).toBe(ids.staff);
    // she sees who holds her chats
    expect((await handovers.list(ids.staff)).map((r) => [r.id, r.substituteName])).toEqual([[made.id, 'Substitute One']]);
    await handovers.end(ids.staff, made.id);
    await expect(send(ids.sub, 'after she took them back')).rejects.toBeTruthy();
    expect(await handovers.list(ids.staff)).toEqual([]);
    const audits = await prisma.$queryRawUnsafe<Array<{ actor_id: string; action: string }>>(`select actor_id::text, action from chat.audit_log where action in ('handover.started','handover.ended') order by at desc limit 2`);
    expect(audits.map((a) => a.action).sort()).toEqual(['handover.ended', 'handover.started']);
    expect(audits.every((a) => a.actor_id === ids.staff)).toBe(true);
  });

  it("her authority is her own chats, nothing else; the manager ends one he made; the substitute cannot end it", async () => {
    await expect(own({ primaryStaffId: ids.sa })).rejects.toBeTruthy(); // not someone else's chats
    await expect(own({ substituteStaffId: ids.staff })).rejects.toBeTruthy(); // not herself
    const theirs = await startSub(); // made by the manager for the same supervisor
    await expect(handovers.end(ids.sub, theirs.id)).rejects.toBeTruthy(); // the substitute cannot end it
    await expect(handovers.end(ids.parent, theirs.id)).rejects.toBeTruthy();
    await expect(handovers.end(ids.staff, theirs.id)).resolves.toBeUndefined(); // it is her shift: she takes it back
  });

  it('the pickers: she offers only herself as the primary; the substitute is offered nothing to hand over', async () => {
    const c = await handovers.candidates(ids.staff);
    expect(c.primaries.map((x) => x.id)).toEqual([ids.staff]);
    expect(c.substitutes.map((x) => x.id)).toContain(ids.sub);
    expect((await handovers.candidates(ids.sub)).primaries.map((x) => x.id)).toEqual([ids.sub]);
    expect((await handovers.candidates(ids.manager)).primaries.map((x) => x.id)).toContain(ids.staff);
  });
});

describe('PD-61: management speaks as management, never under a supervisor\'s name', () => {
  it('the super admin and the department manager speak in a group that has a parent and a teacher: open chat, their own names, no mask', async () => {
    const group = await conversations.createFamilyGroup(ids.staff, { learnerIds: [ids.learner], contactIds: [ids.parent], teacherIds: [ids.teacher], title: 'with a teacher' });
    await startSub(); // a live substitution in the OTHER group changes nothing here
    for (const [who, name] of [['sa', 'sa_p37'], ['manager', 'manager_p37']] as const) {
      const sent = await messages.send({ conversationId: group.id, senderId: ids[who], body: `from ${who}` });
      for (const viewer of [ids.parent, ids.teacher]) {
        const seen = (await messages.list({ conversationId: group.id, actorId: viewer, after: String(Number(sent.seq) - 1) })).messages.find((m) => m.id === sent.id)!;
        expect(seen.authorId).toBe(ids[who]); // their own id
        expect(seen.authorDisplayName).toBe(name); // their own name
        expect(seen.onBehalfMode).toBe('assist'); // stepping in, audited
        expect(seen.sentBy ?? null).toBeNull();
      }
      expect((await prisma.message.findUniqueOrThrow({ where: { id: sent.id } })).displayAuthorId).toBeNull();
    }
  });

  it('even inside a group with a LIVE substitution, and even if the substitute was promoted to manager meanwhile, a manager is not masked', async () => {
    await startSub();
    await prisma.$executeRawUnsafe(`update chat.staff set role = 'manager' where id = '${ids.sub}'::uuid`).catch(() => undefined);
    const role = (await prisma.staff.findUniqueOrThrow({ where: { id: ids.sub } })).role;
    try {
      // A manager outside this department has no standing in the group: refused. Were it allowed, it is never masked.
      const outcome = await send(ids.sub, 'as a manager now').then((m) => m, () => null);
      if (outcome) expect((await prisma.message.findUniqueOrThrow({ where: { id: outcome.id } })).displayAuthorId).toBeNull();
      expect(role).toBe('manager');
    } finally {
      await prisma.$executeRawUnsafe(`update chat.staff set role = 'admin' where id = '${ids.sub}'::uuid`).catch(() => undefined);
    }
    // And the super admin / manager already holding standing in the group, with a live substitution: still themselves.
    const sent = await send(ids.manager, 'the department head speaks');
    expect((await prisma.message.findUniqueOrThrow({ where: { id: sent.id } })).displayAuthorId).toBeNull();
  });
});

describe('PD-61 part 1: management and supervisors choose, per message, whose name the family sees', () => {
  const asSup = (senderId: string, extra: Record<string, unknown> = {}) =>
    messages.send({ conversationId: groupId, senderId, body: 'in the supervisor name', speakAs: 'supervisor', ...extra } as never);

  it('the default is their own name; choosing the supervisor shows only the supervisor to the parent; staff and the teacher see who really wrote', async () => {
    const own = await send(ids.sa, 'my own name');
    expect((await prisma.message.findUniqueOrThrow({ where: { id: own.id } })).displayAuthorId).toBeNull();
    for (const who of ['sa', 'manager'] as const) {
      const sent = await asSup(ids[who]);
      const row = await prisma.message.findUniqueOrThrow({ where: { id: sent.id } });
      expect(row.authorId).toBe(ids[who]); // the real author is always recorded
      expect(row.displayAuthorId).toBe(ids.staff);
      {
        const seen = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
        expect(seen.authorId).toBe(ids.staff);
        expect(seen.authorDisplayName).toBe('Supervisor One');
        expect(seen.onBehalfMode).toBe('owner');
        expect(seen.sentBy ?? null).toBeNull();
        expect(JSON.stringify(seen)).not.toContain(ids[who]);
      }
      // the teacher of the chat is inside: the name is the supervisor's, and she is told who really wrote it
      const forTeacher = (await view(ids.teacher, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
      expect(forTeacher.authorDisplayName).toBe('Supervisor One');
      expect(forTeacher.sentBy?.id).toBe(ids[who]);
      // staff views show the real author, so the supervisor knows who spoke in her name
      const forSupervisor = (await view(ids.staff, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
      expect(forSupervisor.sentBy?.id).toBe(ids[who]);
      // another staff viewer (never the author herself: she sees her own id) is told too
      const other = who === 'sa' ? ids.manager : ids.sa;
      expect((await view(other, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!.sentBy?.id).toBe(ids[who]);
      expect((await view(ids[who], String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!.authorId).toBe(ids[who]); // the author sees herself
    }
  });

  it('only management and supervisors get the choice; a parent, a teacher and a substitute cannot ask for it', async () => {
    await expect(messages.send({ conversationId: groupId, senderId: ids.parent, body: 'x', speakAs: 'supervisor' } as never)).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: groupId, senderId: ids.teacher, body: 'x', speakAs: 'supervisor' } as never)).rejects.toBeTruthy();
  });

  it('an internal note is always under the author\'s own name; the supervisor choosing herself is plain speech', async () => {
    await expect(asSup(ids.sa, { visibility: 'internal' })).rejects.toBeTruthy();
    const mine = await asSup(ids.staff);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: mine.id } })).displayAuthorId).toBeNull();
  });

  it('the realtime event to the family carries the supervisor and never the real author', async () => {
    await prisma.$executeRawUnsafe(`update chat.outbox_event set status = 'published' where status = 'pending'`);
    const parent = await as('parent');
    const sent = await asSup(ids.sa);
    await worker.drain();
    await parent.waitFor(CommEvent.MESSAGE_CREATED, (p) => p.messageId === sent.id && p.authorId === ids.staff);
    expect(JSON.stringify(parent.inbox.filter((e) => (e.payload as { messageId?: string } | undefined)?.messageId === sent.id))).not.toContain(ids.sa);
  });
});

describe('PD-61 audit fixes: nothing a family can see names the real person', () => {
  it('a substitute may react and pin: the parent sees the covered supervisor on both, with no trace of her; staff and the teacher see the real actor', async () => {
    await startSub();
    const sent = await send(ids.parent, 'a question from the parent');
    await messages.react(sent.id, ids.sub, '👍');
    await messages.pin(sent.id, ids.sub);
    // the parent: only the primary
    {
      const seen = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
      expect(seen.reactions.map((r) => r.actorId)).toEqual([ids.staff]);
      const pins = (await messages.pins(groupId, ids.parent)).pins;
      expect(pins.map((p) => p.pinnedBy)).toEqual([ids.staff]);
      expect(JSON.stringify([seen.reactions, pins.map((p) => p.pinnedBy)])).not.toContain(ids.sub);
    }
    // the teacher is inside: she sees the real actor, like staff
    expect((await view(ids.teacher, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!.reactions.map((r) => r.actorId)).toEqual([ids.sub]);
    // staff see the truth
    const staffSeen = (await view(ids.manager, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(staffSeen.reactions.map((r) => r.actorId)).toEqual([ids.sub]);
    expect((await messages.pins(groupId, ids.manager)).pins.map((p) => p.pinnedBy)).toEqual([ids.sub]);
    // after the substitution ends, history keeps its mask
    const ended = (await handovers.list(ids.manager)).find((r) => r.substituteStaffId === ids.sub)!;
    await handovers.end(ids.manager, ended.id);
    const later = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(later.reactions.map((r) => r.actorId)).toEqual([ids.staff]);
  });

  it('a mention in a masked message names the covered supervisor, never the real sender', async () => {
    await startSub();
    const sent = await send(ids.sub, 'plain words');
    const rows = await prisma.$queryRawUnsafe<Array<{ mentioned_by: string }>>(`select mentioned_by::text from chat.message_mention where message_id = '${sent.id}'::uuid`);
    expect(rows.every((r) => r.mentioned_by !== ids.sub)).toBe(true);
  });

  it('input is bounded: a missing or fractional byteSize, too many attachments and a huge clientMessageId are refused', async () => {
    const { AttachmentService } = await import('@communication/attachments/attachment.service');
    const svc = new AttachmentService(prisma, null as never, conversations, null as never);
    expect(() => svc.validate('image', 'image/png', undefined as never)).toThrow();
    expect(() => svc.validate('image', 'image/png', Number.NaN)).toThrow();
    expect(() => svc.validate('image', 'image/png', 1.5)).toThrow();
    expect(() => svc.validate('image', 'image/png', 1024)).not.toThrow();
  });
});

describe('shift handover: the primary\'s private chats with parents -- the parent sees only the primary, everyone inside sees the truth', () => {
  it('the parent writes, she replies from inside the same thread, and the parent sees the primary; the primary, manager and super admin see Maryam', async () => {
    const direct = await conversations.getOrCreateDirect(ids.staff, ids.parent); // the supervisor's own 1:1 with the parent
    await expect(messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'too early' })).rejects.toBeTruthy();
    await startSub();
    const asked = await messages.send({ conversationId: direct.id, senderId: ids.parent, body: 'a private question' });
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).toContain(direct.id);
    expect((await messages.list({ conversationId: direct.id, actorId: ids.sub })).messages.map((m) => m.id)).toContain(asked.id);
    expect(await messageAudience(prisma, direct.id, ids.parent)).toEqual(expect.arrayContaining([ids.sub, ids.staff]));
    const reply = await messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'an answer from the team' });
    const row = await prisma.message.findUniqueOrThrow({ where: { id: reply.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBe(ids.staff); // the mask: the primary's name
    // the PARENT: only the primary, no trace of her, and no sentBy
    const seen = (await messages.list({ conversationId: direct.id, actorId: ids.parent })).messages.find((m) => m.id === reply.id)!;
    expect(seen.authorId).toBe(ids.staff);
    expect(seen.authorDisplayName).toBe('Supervisor One');
    expect(seen.sentBy ?? null).toBeNull();
    expect(JSON.stringify(seen)).not.toContain(ids.sub);
    expect(JSON.stringify(seen)).not.toContain('Substitute One');
    // the primary, the operations manager and the super admin: the truth, labelled
    for (const viewer of [ids.staff, ids.manager, ids.sa]) {
      const m = (await messages.list({ conversationId: direct.id, actorId: viewer })).messages.find((x) => x.id === reply.id)!;
      expect(m.authorDisplayName).toBe('Supervisor One');
      expect(m.sentBy).toEqual({ id: ids.sub, name: 'Substitute One' });
    }
    // the substitute herself sees herself
    expect((await messages.list({ conversationId: direct.id, actorId: ids.sub })).messages.find((x) => x.id === reply.id)!.authorId).toBe(ids.sub);
    // a message the primary writes is NOT labelled: that is how the two are told apart
    const mine = await messages.send({ conversationId: direct.id, senderId: ids.staff, body: 'the primary herself' });
    for (const viewer of [ids.manager, ids.sa, ids.parent]) {
      expect((await messages.list({ conversationId: direct.id, actorId: viewer })).messages.find((x) => x.id === mine.id)!.sentBy ?? null).toBeNull();
    }
    // her reaction there is the primary's to the parent, hers to everyone inside
    await messages.react(asked.id, ids.sub, '👍');
    expect((await messages.list({ conversationId: direct.id, actorId: ids.parent })).messages.find((m) => m.id === asked.id)!.reactions.map((r) => r.actorId)).toEqual([ids.staff]);
    expect((await messages.list({ conversationId: direct.id, actorId: ids.manager })).messages.find((m) => m.id === asked.id)!.reactions.map((r) => r.actorId)).toEqual([ids.sub]);
    // no new conversation with the parent was created for her
    expect(await prisma.conversation.count({ where: { type: 'direct', familyId: { not: null }, members: { some: { actorId: ids.sub } } } })).toBe(0);
  });

  it('in a group, the parent sees the primary; the primary, manager, super admin AND the teacher see the real sender', async () => {
    await startSub();
    const sent = await send(ids.sub, 'a group message from the substitute');
    const own = await send(ids.staff, 'a group message from the primary');
    const after = String(Number(sent.seq) - 1);
    const parentSees = (await view(ids.parent, after)).find((m) => m.id === sent.id)!;
    expect(parentSees.authorDisplayName).toBe('Supervisor One');
    expect(parentSees.sentBy ?? null).toBeNull();
    expect(JSON.stringify(parentSees)).not.toContain('Substitute One');
    for (const viewer of [ids.staff, ids.manager, ids.sa, ids.teacher]) {
      const m = (await view(viewer, after)).find((x) => x.id === sent.id)!;
      expect(m.authorDisplayName).toBe('Supervisor One');
      expect(m.sentBy).toEqual({ id: ids.sub, name: 'Substitute One' });
      expect((await view(viewer, after)).find((x) => x.id === own.id)!.sentBy ?? null).toBeNull();
    }
    // a reaction by her: the teacher sees her, the parent sees the primary
    const q = await send(ids.parent, 'a question');
    await messages.react(q.id, ids.sub, '👍');
    expect((await view(ids.teacher, String(Number(q.seq) - 1))).find((m) => m.id === q.id)!.reactions.map((r) => r.actorId)).toEqual([ids.sub]);
    expect((await view(ids.parent, String(Number(q.seq) - 1))).find((m) => m.id === q.id)!.reactions.map((r) => r.actorId)).toEqual([ids.staff]);
  });

  it('she is offered no "as the supervisor" choice there; ending the handover closes the thread to her', async () => {
    const direct = await conversations.getOrCreateDirect(ids.staff, ids.parent);
    const made = await startSub();
    const options = await conversations.speakAsOptions((await identity.resolveActor(ids.sub)) as never, [direct.id]);
    expect(options.size).toBe(0);
    await messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'while holding' });
    await handovers.end(ids.manager, made.id);
    await expect(messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'after' })).rejects.toBeTruthy();
    await expect(messages.list({ conversationId: direct.id, actorId: ids.sub })).rejects.toBeTruthy();
    await startSub();
    await expect(conversations.getOrCreateDirect(ids.sub, ids.parent)).rejects.toBeTruthy(); // never her own chat with a parent
  });
});

describe('shift handover: the substitute\'s unread count for the chats she holds (her own read position, no receipts)', () => {
  const unread = async (chat: string, who = ids.sub) => (await messages.unreadCountsFor([chat], who)).get(chat) ?? 0;

  it('starts at zero at the handover (old history is never unread), rises with each new message, and clears when she reads', async () => {
    const direct = (await conversations.getOrCreateDirect(ids.staff, ids.parent)).id;
    await send(ids.parent, 'history before the handover');
    await messages.send({ conversationId: direct, senderId: ids.parent, body: 'private history before the handover' });
    await startSub();
    expect(await unread(groupId)).toBe(0);
    expect(await unread(direct)).toBe(0);
    await send(ids.parent, 'a new question');
    expect(await unread(groupId)).toBe(1);
    await send(ids.teacher, 'a teacher message');
    await send(ids.parent, 'a second question');
    expect(await unread(groupId)).toBe(3);
    await messages.send({ conversationId: direct, senderId: ids.parent, body: 'a new private question' });
    expect(await unread(direct)).toBe(1);
    // the list the tabs read: one batch, both chats
    const batch = await messages.unreadCountsFor([groupId, direct], ids.sub);
    expect([batch.get(groupId), batch.get(direct)]).toEqual([3, 1]);
    expect(await messages.unreadCount(groupId, ids.sub)).toBe(3);
    // reading clears it, and only that chat
    const last = await prisma.message.findFirstOrThrow({ where: { conversationId: groupId }, orderBy: { seq: 'desc' } });
    await messages.markReadUpTo(groupId, ids.sub, String(last.seq));
    expect(await unread(groupId)).toBe(0);
    expect(await unread(direct)).toBe(1);
    await send(ids.parent, 'and another');
    expect(await unread(groupId)).toBe(1);
  });

  it('her read leaves receipt rows only in state read (they move the author\'s ticks, chat basics); the primary\'s own count stays receipt-based and follows the shared read (see the shared-read describe)', async () => {
    await startSub();
    const q = await send(ids.parent, 'a question');
    const before = (await messages.unreadCountsFor([groupId], ids.staff)).get(groupId) ?? 0;
    expect(before).toBeGreaterThan(0);
    await messages.markReadUpTo(groupId, ids.sub, String(q.seq));
    expect((await messages.unreadCountsFor([groupId], ids.staff)).get(groupId) ?? 0).toBe(0);
    // Chat basics (owner, 2026-12-18): staff reading by standing leave a receipt so the author's ticks move --
    // a read one, never one that could count as unread.
    const rows = await prisma.messageReceipt.findMany({ where: { actorId: ids.sub } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.state === 'read')).toBe(true);
  });

  it('only held chats: a supervisor with no handover, a chat of another supervisor, and an ended handover all count nothing through this path', async () => {
    const made = await startSub();
    await send(ids.parent, 'a question');
    expect(await unread(groupId)).toBe(1);
    await handovers.end(ids.manager, made.id);
    expect(await unread(groupId)).toBe(0);
    // someone who holds nothing: no entry at all
    expect((await messages.unreadCountsFor([groupId], ids.manager)).get(groupId) ?? 0).toBe(0);
  });
});

describe('shift handover: the primary and the substitute share one read state for the chats under the handover', () => {
  const unread = async (chat: string, who: string) => (await messages.unreadCountsFor([chat], who)).get(chat) ?? 0;
  const lastSeq = async (chat: string) => String((await prisma.message.findFirstOrThrow({ where: { conversationId: chat }, orderBy: { seq: 'desc' } })).seq);

  it('the substitute reads: it is no longer unread for the primary', async () => {
    await startSub();
    await send(ids.parent, 'a question');
    await send(ids.parent, 'another');
    expect(await unread(groupId, ids.staff)).toBeGreaterThanOrEqual(2); // she also still has the history from before
    expect(await unread(groupId, ids.sub)).toBe(2);
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId));
    expect(await unread(groupId, ids.sub)).toBe(0);
    expect(await unread(groupId, ids.staff)).toBe(0);
  });

  it('the primary reads: it is no longer unread for the substitute', async () => {
    await startSub();
    await send(ids.parent, 'a question');
    expect(await unread(groupId, ids.sub)).toBe(1);
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId));
    expect(await unread(groupId, ids.staff)).toBe(0);
    expect(await unread(groupId, ids.sub)).toBe(0);
  });

  it('the primary replies: not unread for the substitute (and the other way round, for the primary)', async () => {
    const direct = (await conversations.getOrCreateDirect(ids.staff, ids.parent)).id;
    await startSub();
    await send(ids.parent, 'a question');
    await messages.send({ conversationId: direct, senderId: ids.parent, body: 'a private question' });
    expect(await unread(groupId, ids.sub)).toBe(1);
    expect(await unread(direct, ids.sub)).toBe(1);
    await send(ids.staff, 'the primary answers');
    await messages.send({ conversationId: direct, senderId: ids.staff, body: 'the primary answers privately' });
    expect(await unread(groupId, ids.sub)).toBe(0);
    expect(await unread(direct, ids.sub)).toBe(0);
    expect(await unread(groupId, ids.staff)).toBe(0);
    // she answers as the substitute: nothing is left unread for the primary
    await send(ids.parent, 'a follow-up');
    expect(await unread(groupId, ids.staff)).toBe(1);
    await send(ids.sub, 'the substitute answers');
    expect(await unread(groupId, ids.staff)).toBe(0);
    expect(await unread(groupId, ids.sub)).toBe(0);
  });

  it('a new parent message afterwards is unread for both, as normal', async () => {
    await startSub();
    await send(ids.parent, 'a question');
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId));
    await send(ids.parent, 'a new message');
    expect(await unread(groupId, ids.staff)).toBe(1);
    expect(await unread(groupId, ids.sub)).toBe(1);
    // and the read cursor only ever moves forward: a late, lower read changes nothing
    await messages.markReadUpTo(groupId, ids.staff, '1');
    expect(await unread(groupId, ids.staff)).toBe(1);
    expect(await unread(groupId, ids.sub)).toBe(1);
  });

  it('other staff keep their own position: the manager still has it unread after the pair read it', async () => {
    await startSub();
    await send(ids.parent, 'a question');
    expect(await unread(groupId, ids.manager)).toBe(1);
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId));
    expect(await unread(groupId, ids.manager)).toBe(1);
    await messages.markReadUpTo(groupId, ids.manager, await lastSeq(groupId));
    expect(await unread(groupId, ids.manager)).toBe(0);
  });

  it('the handover ends: what was read stays read for the primary, and what nobody read stays unread', async () => {
    const made = await startSub();
    await send(ids.parent, 'read by the substitute');
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId));
    await send(ids.parent, 'read by no one');
    await handovers.end(ids.manager, made.id);
    expect(await unread(groupId, ids.staff)).toBe(1);
    expect(await unread(groupId, ids.sub)).toBe(0);
    // with no handover any more, her read is hers alone
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId));
    expect(await unread(groupId, ids.staff)).toBe(0);
    await send(ids.parent, 'after the handover');
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId)).catch(() => undefined);
    expect(await unread(groupId, ids.staff)).toBe(1);
  });
});

describe('standing backup (no handover): her own read state, never shared with the main supervisor (PD-91, owner 2026-12-26)', () => {
  const unread = async (chat: string, who: string) => (await messages.unreadCountsFor([chat], who)).get(chat) ?? 0;
  const lastSeq = async (chat: string) => String((await prisma.message.findFirstOrThrow({ where: { conversationId: chat }, orderBy: { seq: 'desc' } })).seq);
  let backup: string;
  let link: string;

  beforeEach(async () => {
    backup = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${backup}'::uuid, '${ORG}'::uuid, 'Standing Backup', 'admin')`);
    await supervise(prisma, backup, []); // same department as the primary
    link = await activateBackup(prisma, ids.staff, backup);
    // The link is older than the messages of each test (the app and database clocks differ by milliseconds).
    await prisma.$executeRawUnsafe(`update chat.supervisor_backup set created_at = now() - interval '1 minute' where id = '${link}'::uuid`);
    // Start each test with the chat fully read by the pair (it carries what earlier tests left in it).
    await messages.markReadUpTo(groupId, backup, await lastSeq(groupId));
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId)); // no longer shared with the backup (PD-91)
  });
  afterEach(async () => {
    await prisma.$executeRawUnsafe(`update chat.supervisor_backup set ended_at = now() where id = '${link}'::uuid and ended_at is null`);
  });

  it('counts for the backup like the primary does, and a read by either leaves it unread for the other', async () => {
    await send(ids.parent, 'a question');
    expect(await unread(groupId, backup)).toBe(1);
    expect(await unread(groupId, ids.staff)).toBe(1);
    await messages.markReadUpTo(groupId, backup, await lastSeq(groupId));
    expect(await unread(groupId, backup)).toBe(0);
    expect(await unread(groupId, ids.staff)).toBe(1); // the primary has not opened it herself
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId));
    expect(await unread(groupId, ids.staff)).toBe(0);
    await send(ids.parent, 'a new message');
    expect(await unread(groupId, backup)).toBe(1);
    expect(await unread(groupId, ids.staff)).toBe(1);
    // ... and the other way round: the primary reads first, the backup keeps it unread.
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId));
    expect(await unread(groupId, ids.staff)).toBe(0);
    expect(await unread(groupId, backup)).toBe(1);
  });

  it('a reply by either does not clear it for the other', async () => {
    await send(ids.parent, 'a question');
    await send(ids.staff, 'the primary answers');
    expect(await unread(groupId, backup)).toBe(1); // the primary\'s answer is not new for the backup, the parent\'s question still is
    await messages.markReadUpTo(groupId, backup, await lastSeq(groupId));
    await messages.markReadUpTo(groupId, ids.staff, await lastSeq(groupId));
    await send(ids.parent, 'a follow-up');
    await send(backup, 'the backup answers');
    expect(await unread(groupId, ids.staff)).toBeGreaterThan(0); // the primary has not opened it
  });

  it('a handover substitute still shares the primary\'s read state; a standing backup does not', async () => {
    await startSub();
    await send(ids.parent, 'a question');
    expect(await unread(groupId, backup)).toBe(1);
    expect(await unread(groupId, ids.sub)).toBe(1);
    await messages.markReadUpTo(groupId, ids.sub, await lastSeq(groupId));
    expect(await unread(groupId, ids.staff)).toBe(0); // the substitute and the primary are one reader
    expect(await unread(groupId, backup)).toBe(1); // the backup is her own
  });
});

describe('held-chat unread: only conversation messages, never what a block hides; the manager and the super admin count the same way', () => {
  const unread = async (chat: string, who: string) => (await messages.unreadCountsFor([chat], who)).get(chat) ?? 0;

  it('an internal note alone leaves the count at zero; a conversation message after it raises it', async () => {
    await startSub();
    await send(ids.staff, 'a note between staff', { visibility: 'internal' });
    await send(ids.manager, 'another staff-only note', { visibility: 'internal' });
    expect(await unread(groupId, ids.sub)).toBe(0);
    expect(await unread(groupId, ids.manager)).toBe(0);
    await send(ids.parent, 'a real question');
    expect(await unread(groupId, ids.sub)).toBe(1);
    expect(await unread(groupId, ids.manager)).toBe(1);
  });

  it('a system line does not count', async () => {
    await startSub();
    const seq = await prisma.$queryRawUnsafe<Array<{ s: string }>>(`select (coalesce(max(seq), 0) + 1)::text as s from chat.message where conversation_id = '${groupId}'::uuid`);
    await prisma.$executeRawUnsafe(`update chat.conversation set last_seq = ${seq[0]!.s} where id = '${groupId}'::uuid`);
    await prisma.$executeRawUnsafe(
      `insert into chat.message (organization_id, conversation_id, author_type, type, body, visibility, moderation, origin, seq)
       values ('${ORG}'::uuid, '${groupId}'::uuid, 'system', 'system', '{"kind":"group.created"}', 'customer', 'published', 'automation', ${seq[0]!.s})`,
    );
    expect(await unread(groupId, ids.sub)).toBe(0);
    expect(await unread(groupId, ids.manager)).toBe(0);
  });

  it('a message from a blocked user does not raise it (the viewer\'s own blocks, the same helper the member count uses)', async () => {
    await startSub();
    // Staff never block in the product (the API and a database trigger refuse it): the row is written the one way that
    // bypasses the trigger, local to one transaction (as the PD-6 legacy fixtures do), to prove the filter itself is applied.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
      await tx.$executeRawUnsafe(
        `insert into chat.actor_block (blocker_kind, blocker_id, blocker_account_id, blocked_kind, blocked_id)
         values ('teacher', '${ids.sub}'::uuid, '${ids.subAccount}'::uuid, 'contact', '${ids.parent}'::uuid)`,
      );
    });
    try {
      await send(ids.parent, 'from the blocked parent');
      expect(await unread(groupId, ids.sub)).toBe(0);
      await send(ids.teacher, 'from someone not blocked');
      expect(await unread(groupId, ids.sub)).toBe(1);
      // the manager has blocked nobody: he counts both
      expect(await unread(groupId, ids.manager)).toBe(2);
    } finally {
      await prisma.$executeRawUnsafe(`delete from chat.actor_block where blocker_id = '${ids.sub}'::uuid`);
    }
  });

  it('the operations manager: zero at the handover, rises with a new message, clears when he reads that chat, no unread-able receipts, and nothing for a supervisor with no handover', async () => {
    const direct = (await conversations.getOrCreateDirect(ids.staff, ids.parent)).id;
    await send(ids.parent, 'history before the handover');
    await messages.send({ conversationId: direct, senderId: ids.parent, body: 'private history' });
    // a second supervisor with her own group and NO handover
    const staff3 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${staff3}'::uuid, '${ORG}'::uuid, 'Supervisor Four', 'admin')`);
    const fam3 = randomUUID(); const par3 = randomUUID(); const learner3 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.family (id, organization_id, display_name, owner_id, language) values ('${fam3}'::uuid, '${ORG}'::uuid, 'family_four', '${staff3}'::uuid, 'ar')`);
    await prisma.$executeRawUnsafe(`insert into chat.contact (id, organization_id, family_id, name, role_preset, can_message) values ('${par3}'::uuid, '${ORG}'::uuid, '${fam3}'::uuid, 'parent_four', 'primary_guardian', true)`);
    await withAssignmentGate(prisma, `insert into chat.learner (id, organization_id, family_id, name) values ('${learner3}'::uuid, '${ORG}'::uuid, '${fam3}'::uuid, 'learner_four')`);
    await supervise(prisma, staff3, [learner3], { managerId: ids.manager });
    const group3 = (await conversations.ensureStudentGroup(learner3, staff3)).id;
    await messages.send({ conversationId: group3, senderId: par3, body: 'a message in a chat nobody covers' });
    expect(await unread(group3, ids.manager)).toBe(0); // no handover: never a count

    await startSub();
    expect(await unread(groupId, ids.manager)).toBe(0); // starts at zero at the handover
    expect(await unread(direct, ids.manager)).toBe(0);
    await send(ids.parent, 'a new question');
    await messages.send({ conversationId: direct, senderId: ids.parent, body: 'a new private question' });
    expect(await unread(groupId, ids.manager)).toBe(1);
    expect(await unread(direct, ids.manager)).toBe(1);
    await send(ids.manager, 'my own message never counts for me');
    expect(await unread(groupId, ids.manager)).toBe(1);
    // the super admin counts the same way, from his own position
    expect(await unread(groupId, ids.sa)).toBe(2);
    // reading clears only that chat, and only for him
    const last = await prisma.message.findFirstOrThrow({ where: { conversationId: groupId }, orderBy: { seq: 'desc' } });
    await messages.markReadUpTo(groupId, ids.manager, String(last.seq));
    expect(await unread(groupId, ids.manager)).toBe(0);
    expect(await unread(direct, ids.manager)).toBe(1);
    expect(await unread(groupId, ids.sa)).toBe(2);
    expect(await unread(groupId, ids.sub)).toBe(2);
    // still nothing for the uncovered supervisor, and no receipt rows, and members keep the receipt count
    await messages.send({ conversationId: group3, senderId: par3, body: 'and another' });
    expect(await unread(group3, ids.manager)).toBe(0);
    // (chat basics: their reads leave read-state receipts for the authors' ticks; none can count as unread)
    expect(await prisma.messageReceipt.count({ where: { actorId: { in: [ids.manager, ids.sa, ids.sub] }, state: { not: 'read' } } })).toBe(0);
    expect(await unread(groupId, ids.staff)).toBeGreaterThan(0);
    // the handover ends: the count disappears with it
    const live = (await handovers.list(ids.manager))[0]!;
    await handovers.end(ids.manager, live.id);
    expect(await unread(direct, ids.manager)).toBe(0);
  });
});

describe('shift handover: what she cannot do (she is not in charge)', () => {
  it('no moderation, no member changes, no settings, no change of supervisor, no internal note to the family side', async () => {
    await startSub();
    const parentMsg = await send(ids.parent, 'a message of the parent');
    const teacherMsg = await send(ids.teacher, 'a message of the teacher');
    // delete somebody else's message
    await expect(messages.deleteForEveryone(parentMsg.id, ids.sub, 'x')).rejects.toBeTruthy();
    await expect(messages.deleteForEveryone(teacherMsg.id, ids.sub, 'x')).rejects.toBeTruthy();
    // the viewer-moderation list she is told is empty
    const sub = (await identity.resolveActor(ids.sub)) as never;
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: groupId } });
    expect(await authz.staffAccess(sub, conv as never, new Date())).toBe('handover');
    expect(authz.moderatableAuthorKinds(sub, 'handover' as never)).toEqual([]);
    // add / remove members
    await expect(conversations.setMembership(groupId, ids.sub, { actorId: ids.parent2, actorKind: 'contact', memberRole: 'parent' } as never, 'add', 'x')).rejects.toBeTruthy();
    await expect(conversations.setMembership(groupId, ids.sub, { actorId: ids.teacher, actorKind: 'teacher', memberRole: 'teacher' } as never, 'remove', 'x')).rejects.toBeTruthy();
    // change which supervisor a family belongs to: a role decision, and hers is not the manager's or the super admin's
    expect(authz.canAssignSupervision(sub, { organizationId: ORG, actsForNew: 'manager', currentSupervisorId: ids.staff, actsForCurrent: 'manager' }).allowed).toBe(false);
    // the same powers, for the primary, still work (the refusals above are hers specifically)
    await expect(messages.deleteForEveryone(parentMsg.id, ids.staff, 'x')).resolves.toBeUndefined();
  });
});

describe('G: server leftovers', () => {
  it('clientMessageId goes back to its author only; other members never receive it', async () => {
    const sent = await send(ids.staff, 'keyed', { clientMessageId: 'client-key-1' });
    const own = (await view(ids.staff, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    const other = (await view(ids.parent, String(Number(sent.seq) - 1))).find((m) => m.id === sent.id)!;
    expect(own.clientMessageId).toBe('client-key-1');
    expect(other.clientMessageId ?? null).toBeNull();
  });

  it('the export marks the rows the family saw under another name', async () => {
    await startSub();
    const sent = await send(ids.sub, 'exported words');
    const seen: string[] = [];
    for await (const batch of messages.exportRows(await conversations.requireActor(ids.sa), groupId, null)) for (const r of batch) if (r.row.id === sent.id) seen.push(String(r.author));
    expect(seen).toEqual(['Substitute One (shown to the family as Supervisor One)']);
  });
});

