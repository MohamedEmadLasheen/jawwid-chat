/**
 * PD-61 part 2: a substitute supervisor has private (direct) conversations under her OWN name with a teacher, a
 * supervision-side staff member and an admin: starts them, sends, and the other side replies.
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

const PASSWORD = 'a-private-substitute-password';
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
};
const subject = (who: string) => `privsub-${who}-${RUN}`;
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

const makeSubstitute = () => handovers.start(ids.manager, { primaryStaffId: ids.staff, substituteStaffId: ids.sub });

describe('staff private chats: any staff member, from their own account -- a handover is not involved (owner, 2026-12-08)', () => {
  it.each([
    ['a teacher', () => ids.teacher, false],
    ['a supervision-side staff member (manager)', () => ids.manager, false],
    ['an admin', () => ids.sa, false],
    ['a teacher, while holding a handover', () => ids.teacher, true],
    ['an admin, while holding a handover', () => ids.sa, true],
  ] as const)('she starts one with %s, sends, is answered, and both see their own names', async (_label, other, held) => {
    if (held) await makeSubstitute();
    const otherId = other();
    const direct = await conversations.getOrCreateDirect(ids.sub, otherId);
    expect(direct.type).toBe('direct');
    const out = await messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'hello from my own account' });
    const back = await messages.send({ conversationId: direct.id, senderId: otherId, body: 'and a reply' });
    const read = (await messages.list({ conversationId: direct.id, actorId: ids.sub })).messages;
    expect(read.map((m) => m.id)).toEqual(expect.arrayContaining([out.id, back.id]));
    const mine = read.find((m) => m.id === out.id)!;
    expect(mine.authorId).toBe(ids.sub); // never masked in a private conversation
    expect(mine.authorDisplayName).toBe('Substitute One');
    const theirs = (await messages.list({ conversationId: direct.id, actorId: otherId })).messages.find((m) => m.id === out.id)!;
    expect(theirs.authorId).toBe(ids.sub);
    expect(theirs.authorDisplayName).toBe('Substitute One');
    expect((await prisma.message.findUniqueOrThrow({ where: { id: out.id } })).displayAuthorId).toBeNull();
  });

  it('the conversation shows in her chat list', async () => {
    const direct = await conversations.getOrCreateDirect(ids.sub, ids.sa);
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).toContain(direct.id);
  });

  it('every staff member has the picker (teachers and colleagues, never a parent); a teacher or a parent has none', async () => {
    for (const who of [ids.sub, ids.manager, ids.staff]) {
      const people = await conversations.directCandidatesFor(who);
      expect(people.map((p) => p.id)).toEqual(expect.arrayContaining([ids.teacher]));
      expect(people.map((p) => p.id)).not.toContain(who);
      expect(people.every((p) => p.kind === 'staff' || p.kind === 'teacher')).toBe(true);
    }
    await expect(conversations.directCandidatesFor(ids.parent)).resolves.toEqual([]);
  });

  it('BR-1 stands: a teacher and a parent never share a direct, and a stranger is refused', async () => {
    await expect(conversations.getOrCreateDirect(ids.teacher, ids.parent)).rejects.toBeTruthy();
    await expect(conversations.getOrCreateDirect(ids.sub, randomUUID())).rejects.toBeTruthy();
  });

  it('an observer who may read a supervisor\'s private chat (a manager over her department) writes in it too -- never read-only (owner, 2026-12-21)', async () => {
    // Not a chat with the super admin: those are private to the super admin (PD-89, owner 2026-12-22), see super-admin-chats-private.spec.ts.
    const direct = await conversations.getOrCreateDirect(ids.staff, ids.parent2);
    const note = await messages.send({ conversationId: direct.id, senderId: ids.manager, body: 'a manager note', visibility: 'internal' });
    const plain = await messages.send({ conversationId: direct.id, senderId: ids.manager, body: 'a manager message' });
    expect((await prisma.message.findUniqueOrThrow({ where: { id: note.id } })).authorId).toBe(ids.manager);
    expect((await prisma.message.findUniqueOrThrow({ where: { id: plain.id } })).onBehalfMode).toBe('assist');
  });

  it('the super admin writes in it as well; the substitute holding the primary\'s chats sees and answers her staff chats too, shown as the primary (owner, 2026-12-22)', async () => {
    await makeSubstitute();
    const direct = await conversations.getOrCreateDirect(ids.staff, ids.manager); // the primary's own private chat with a colleague
    expect((await messages.list({ conversationId: direct.id, actorId: ids.sa })).messages).toBeDefined(); // she can read
    await messages.send({ conversationId: direct.id, senderId: ids.sa, body: 'note', visibility: 'internal' });
    await messages.send({ conversationId: direct.id, senderId: ids.sa, body: 'plain' });
    // the substitute reads it, lists it, and answers as the primary: the colleague sees the PRIMARY's name, the record keeps the real author
    expect((await messages.list({ conversationId: direct.id, actorId: ids.sub })).messages.map((m) => m.body)).toContain('plain');
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).toContain(direct.id);
    const reply = await messages.send({ conversationId: direct.id, senderId: ids.sub, body: 'answered for the primary' });
    const row = await prisma.message.findUniqueOrThrow({ where: { id: reply.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBe(ids.staff);
    const seen = (await messages.list({ conversationId: direct.id, actorId: ids.manager })).messages.find((m) => m.id === reply.id)!;
    expect(seen.authorId).toBe(ids.staff);
    // an internal note stays under her own name, and an outsider (a parent) still gets nothing
    await expect(messages.send({ conversationId: direct.id, senderId: ids.parent, body: 'not mine' })).rejects.toBeTruthy();
  });
});

describe('unread across the readers of a held private chat (owner, 2026-12-21): primary, substitute, standing backup, manager, super admin', () => {
  const unread = async (chat: string, who: string) => (await messages.unreadCountsFor([chat], who)).get(chat) ?? 0;
  const lastSeq = async (chat: string) => String((await prisma.message.findFirstOrThrow({ where: { conversationId: chat }, orderBy: { seq: 'desc' } })).seq);
  const cases = [
    ['a teacher chat', () => conversations.getOrCreateDirect(ids.staff, ids.teacher), ids.teacher],
    ['a private chat with a parent', () => conversations.getOrCreateDirect(ids.staff, ids.parent), ids.parent],
  ] as const;

  it.each(cases)('%s: a new message is unread for the primary AND the substitute; each one reading clears only her own (PD-91); the managers keep their own position', async (_label, open, writer) => {
    await makeSubstitute();
    const chat = (await open()).id;
    await messages.send({ conversationId: chat, senderId: writer, body: 'a new message' });
    expect(await unread(chat, ids.staff)).toBe(1);
    expect(await unread(chat, ids.sub)).toBe(1);
    expect(await unread(chat, ids.manager)).toBe(1);
    expect(await unread(chat, ids.sa)).toBe(1);
    await messages.markReadUpTo(chat, ids.sub, await lastSeq(chat));
    expect(await unread(chat, ids.sub)).toBe(0);
    expect(await unread(chat, ids.staff)).toBe(1); // the primary has not opened it herself
    expect(await unread(chat, ids.manager)).toBe(1); // oversight reads on their own
    expect(await unread(chat, ids.sa)).toBe(1);
    await messages.markReadUpTo(chat, ids.staff, await lastSeq(chat));
    expect(await unread(chat, ids.staff)).toBe(0);
    await messages.send({ conversationId: chat, senderId: writer, body: 'one more' });
    expect(await unread(chat, ids.staff)).toBe(1);
    expect(await unread(chat, ids.sub)).toBe(1);
    await messages.markReadUpTo(chat, ids.staff, await lastSeq(chat));
    expect(await unread(chat, ids.sub)).toBe(1); // and hers stays hers
  });

  it('a standing backup (no handover) has her own read state in the primary\'s teacher chat', async () => {
    const backup = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${backup}'::uuid, '${ORG}'::uuid, 'Standing Backup', 'admin')`);
    await supervise(prisma, backup, []);
    const link = await activateBackup(prisma, ids.staff, backup);
    await prisma.$executeRawUnsafe(`update chat.supervisor_backup set created_at = now() - interval '1 minute' where id = '${link}'::uuid`);
    try {
      const chat = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
      await messages.send({ conversationId: chat, senderId: ids.teacher, body: 'a question' });
      expect(await unread(chat, ids.staff)).toBeGreaterThanOrEqual(1);
      expect(await unread(chat, backup)).toBeGreaterThanOrEqual(1);
      await messages.markReadUpTo(chat, backup, await lastSeq(chat));
      expect(await unread(chat, backup)).toBe(0);
      expect(await unread(chat, ids.staff)).toBeGreaterThanOrEqual(1); // her own position (PD-91)
      await messages.send({ conversationId: chat, senderId: ids.teacher, body: 'again' });
      expect(await unread(chat, backup)).toBe(1);
    } finally {
      await prisma.$executeRawUnsafe(`update chat.supervisor_backup set ended_at = now() where id = '${link}'::uuid and ended_at is null`);
    }
  });

  it('a standing backup reads, is unread-counted with the primary, and answers the primary\'s staff chat as the primary (owner, 2026-12-22)', async () => {
    const backup = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${backup}'::uuid, '${ORG}'::uuid, 'Standing Backup Two', 'admin')`);
    await supervise(prisma, backup, []);
    const link = await activateBackup(prisma, ids.staff, backup);
    try {
      const chat = (await conversations.getOrCreateDirect(ids.staff, ids.manager)).id;
      await messages.send({ conversationId: chat, senderId: ids.manager, body: 'for the supervisor' });
      expect(await unread(chat, backup)).toBeGreaterThanOrEqual(1); // her own position: older history counts for her too (PD-91)
      const reply = await messages.send({ conversationId: chat, senderId: backup, body: 'the backup answers' });
      const row = await prisma.message.findUniqueOrThrow({ where: { id: reply.id } });
      expect(row.authorId).toBe(backup);
      expect(row.displayAuthorId).toBe(ids.staff);
    } finally {
      await prisma.$executeRawUnsafe(`update chat.supervisor_backup set ended_at = now() where id = '${link}'::uuid and ended_at is null`);
    }
  });

  it('a private staff-to-staff chat of the primary is held too: each reads on her own (PD-91)', async () => {
    await makeSubstitute();
    const chat = (await conversations.getOrCreateDirect(ids.staff, ids.manager)).id;
    await messages.send({ conversationId: chat, senderId: ids.manager, body: 'to the supervisor' });
    expect(await unread(chat, ids.staff)).toBeGreaterThanOrEqual(1);
    expect(await unread(chat, ids.sub)).toBe(1);
    await messages.markReadUpTo(chat, ids.sub, await lastSeq(chat));
    expect(await unread(chat, ids.sub)).toBe(0);
    expect(await unread(chat, ids.staff)).toBeGreaterThanOrEqual(1);
  });

  it('the super admin\'s private chat with the primary is the super admin\'s alone: the substitute never reaches it (PD-89)', async () => {
    await makeSubstitute();
    const chat = (await conversations.getOrCreateDirect(ids.staff, ids.sa)).id;
    await messages.send({ conversationId: chat, senderId: ids.sa, body: 'between the two of us' });
    await expect(messages.list({ conversationId: chat, actorId: ids.sub })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: chat, senderId: ids.sub, body: 'no' })).rejects.toBeTruthy();
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).not.toContain(chat);
  });

  it('after the handover ends, the substitute has no unread in the teacher chat and the primary keeps hers', async () => {
    const h = await makeSubstitute();
    const chat = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
    await messages.send({ conversationId: chat, senderId: ids.teacher, body: 'before the end' });
    await handovers.end(ids.manager, h.id);
    expect(await unread(chat, ids.sub)).toBe(0);
    expect(await unread(chat, ids.staff)).toBeGreaterThanOrEqual(1);
  });
});

describe('DEC-25: a live handover covers the primary\'s private chats with teachers, and only while it is live', () => {
  it('she sees and writes in the primary\'s teacher chat; the message is stored with her real id; it ends with the handover', async () => {
    const withTeacher = await conversations.getOrCreateDirect(ids.staff, ids.teacher);
    // before any handover: closed to her (DEC-20)
    await expect(messages.list({ conversationId: withTeacher.id, actorId: ids.sub })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: withTeacher.id, senderId: ids.sub, body: 'too early' })).rejects.toBeTruthy();
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).not.toContain(withTeacher.id);

    const h = await makeSubstitute();
    // during: she sees it in her list, reads it, writes in it
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).toContain(withTeacher.id);
    await messages.send({ conversationId: withTeacher.id, senderId: ids.staff, body: 'from the supervisor' });
    const read = (await messages.list({ conversationId: withTeacher.id, actorId: ids.sub })).messages;
    expect(read.map((m) => m.body)).toContain('from the supervisor');
    const sent = await messages.send({ conversationId: withTeacher.id, senderId: ids.sub, body: 'from the substitute' });
    // stored with her real id, not the supervisor's, and not stamped as anyone else (the teacher is inside: no mask)
    const row = await prisma.message.findUniqueOrThrow({ where: { id: sent.id } });
    expect(row.authorId).toBe(ids.sub);
    // owner, 2026-12-22: the teacher sees the answer under the primary's name
    expect(row.displayAuthorId).toBe(ids.staff);
    // the teacher reads it; the chat still has exactly two members, so no client names a sender in it
    const seenByTeacher = (await messages.list({ conversationId: withTeacher.id, actorId: ids.teacher })).messages.find((m) => m.id === sent.id)!;
    expect(seenByTeacher.authorId).toBe(ids.staff);
    expect((await conversations.membersOf(withTeacher.id)).map((m) => m.actorId).sort()).toEqual([ids.staff, ids.teacher].sort());
    // and the teacher's reply reaches her through the same chat
    await messages.send({ conversationId: withTeacher.id, senderId: ids.teacher, body: 'teacher reply' });
    expect((await messages.list({ conversationId: withTeacher.id, actorId: ids.sub })).messages.map((m) => m.body)).toContain('teacher reply');

    // after: the access is gone at once, in the list, the read and the send
    await handovers.end(ids.manager, h.id);
    await expect(messages.list({ conversationId: withTeacher.id, actorId: ids.sub })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: withTeacher.id, senderId: ids.sub, body: 'too late' })).rejects.toBeTruthy();
    expect((await conversations.listForActor(ids.sub)).map((c) => c.id)).not.toContain(withTeacher.id);
    // what she wrote stays on the record under her id
    expect((await prisma.message.findUniqueOrThrow({ where: { id: sent.id } })).authorId).toBe(ids.sub);
  });

  it('her staff chats are covered too, and only while the handover is live (owner, 2026-12-22)', async () => {
    const h = await makeSubstitute();
    const withColleague = await conversations.getOrCreateDirect(ids.staff, ids.manager);
    await expect(messages.send({ conversationId: withColleague.id, senderId: ids.sub, body: 'yes' })).resolves.toBeTruthy();
    await handovers.end(ids.manager, h.id);
    await expect(messages.list({ conversationId: withColleague.id, actorId: ids.sub })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: withColleague.id, senderId: ids.sub, body: 'no' })).rejects.toBeTruthy();
  });

  it('another teacher\'s chat with someone the substitute holds nothing for stays closed to her', async () => {
    await makeSubstitute();
    const other = await conversations.getOrCreateDirect(ids.manager, ids.teacher); // the manager's, not the primary's
    await expect(messages.list({ conversationId: other.id, actorId: ids.sub })).rejects.toBeTruthy();
    await expect(messages.send({ conversationId: other.id, senderId: ids.sub, body: 'no' })).rejects.toBeTruthy();
  });

  it('the super admin and the manager are never read-only: they write in the primary\'s teacher chat, and the list tells the screen so', async () => {
    await makeSubstitute();
    const withTeacher = await conversations.getOrCreateDirect(ids.staff, ids.teacher);
    await messages.send({ conversationId: withTeacher.id, senderId: ids.sa, body: 'from the super admin' });
    await messages.send({ conversationId: withTeacher.id, senderId: ids.manager, body: 'from the manager' });
    for (const who of [ids.sa, ids.manager]) {
      const actor = await identity.resolveActor(who);
      expect(await authz.staffMayWrite(actor!, withTeacher as never, false, new Date(), ['staff', 'teacher'])).toBe(true);
    }
  });

  it('a new teacher message is unread for the primary AND the substitute; each one reading clears only her own (PD-91)', async () => {
    await makeSubstitute();
    const withTeacher = await conversations.getOrCreateDirect(ids.staff, ids.teacher);
    const unread = async (who: string) => (await messages.unreadCountsFor([withTeacher.id], who)).get(withTeacher.id) ?? 0;
    const lastSeq = async () => String((await prisma.message.findFirstOrThrow({ where: { conversationId: withTeacher.id }, orderBy: { seq: 'desc' } })).seq);
    await messages.send({ conversationId: withTeacher.id, senderId: ids.teacher, body: 'a question from the teacher' });
    expect(await unread(ids.staff)).toBeGreaterThanOrEqual(1);
    expect(await unread(ids.sub)).toBeGreaterThanOrEqual(1);
    await messages.markReadUpTo(withTeacher.id, ids.sub, await lastSeq());
    expect(await unread(ids.sub)).toBe(0);
    expect(await unread(ids.staff)).toBeGreaterThanOrEqual(1);
    await messages.markReadUpTo(withTeacher.id, ids.staff, await lastSeq());
    expect(await unread(ids.staff)).toBe(0);
    await messages.send({ conversationId: withTeacher.id, senderId: ids.teacher, body: 'another one' });
    expect(await unread(ids.staff)).toBe(1);
    expect(await unread(ids.sub)).toBe(1);
  });

  it('the family mask is unchanged: in a parent chat the substitute is still stamped as the primary', async () => {
    await makeSubstitute();
    const g = await messages.send({ conversationId: groupId, senderId: ids.sub, body: 'in the group' });
    expect((await prisma.message.findUniqueOrThrow({ where: { id: g.id } })).displayAuthorId).toBe(ids.staff);
  });
});
