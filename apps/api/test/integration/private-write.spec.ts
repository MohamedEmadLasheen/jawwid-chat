/**
 * Owner decisions of 2026-12-08, on the chat release:
 *
 *   1. SEARCH FINDS PEOPLE. A staff member types a teacher's, a colleague's or a parent's name and gets that registered
 *      person even when no conversation exists yet -- but only people they may really open a 1:1 with (the same
 *      decision as opening one), never someone from another organization, never themselves.
 *   2. A parent-facing private chat (a supervisor's direct with a parent) is WRITABLE by the live substitute (under the
 *      supervisor's name), by the supervisor's PD-33 cover and -- new -- by the super admin and the operations manager,
 *      who choose per message: their own name, or the supervisor's.
 *   3. Every other private chat (staff <-> staff, teacher <-> staff) stays answerable by its two members ONLY, and the
 *      "internal note" write path that was closed in this release stays closed.
 *   4. The cover notice says who is covering and never until when.
 *
 * Service-level, against the real database (no sockets: the realtime path is proven in substitute-sender.spec.ts).
 */
import { randomUUID } from 'node:crypto';
import { PrismaService } from '@platform/prisma.service';
import { SqlStaffScope } from '@platform/staff-scope';
import { PrismaIdentityService } from '@platform/identity.service';
import { PrismaAuditService } from '@platform/audit.service';
import { AuthorizationService } from '@platform/authorization.service';
import { PrismaRelationshipService } from '@platform/relationship.service';
import { RealtimeRevocationHub } from '@platform/realtime-revocation';
import { ConversationService } from '@communication/conversations/conversation.service';
import { MessageService } from '@communication/messages/message.service';
import { AttachmentService } from '@communication/attachments/attachment.service';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { OutboxService } from '@communication/outbox/outbox.service';
import { AppConfigService } from '@platform/app-config.service';
import { GroupSubstitutionService } from '../../src/org/group-substitution.service';
import { parseSystemEvent, systemBodyForClient } from '@communication/contracts/dto';
import { CommErrorCode } from '@platform/errors';
import { activateBackup, PinnedCoverage, supervise, truncate, withAssignmentGate } from './harness';

jest.setTimeout(60_000);

const ORG = '00000000-0000-0000-0000-000000000001';
const prisma = new PrismaService();
const identity = new PrismaIdentityService(prisma);
const audit = new PrismaAuditService();

const ids = {
  staff: randomUUID(), staffAccount: randomUUID(),
  staff2: randomUUID(), staff2Account: randomUUID(),
  sub: randomUUID(), subAccount: randomUUID(),
  manager: randomUUID(), managerAccount: randomUUID(),
  sa: randomUUID(), saAccount: randomUUID(),
  parent: randomUUID(), parentAccount: randomUUID(),
  parent3: randomUUID(), parent3Account: randomUUID(),
  teacher: randomUUID(), teacherAccount: randomUUID(),
  family: randomUUID(), family2: randomUUID(), learner: randomUUID(), learner2: randomUUID(),
};
const RUN = randomUUID().slice(0, 6);

let conversations: ConversationService;
let messages: MessageService;
let authz: AuthorizationService;
let substitutions: GroupSubstitutionService;
let parentDirect: string; // Supervisor One <-> parent
let teacherDirect: string; // Supervisor One <-> teacher (a staff-side private chat: no family)

beforeAll(async () => {
  await prisma.$connect();
  await truncate(prisma);
  const exec = (sql: string) => prisma.$executeRawUnsafe(sql);
  const accounts: Array<[string, string, string]> = [
    [ids.staffAccount, 'staff', 's1'], [ids.staff2Account, 'staff', 's2'], [ids.subAccount, 'staff', 'sub'],
    [ids.managerAccount, 'staff', 'mgr'], [ids.saAccount, 'staff', 'sa'],
    [ids.parentAccount, 'family', 'p1'], [ids.parent3Account, 'family', 'p3'], [ids.teacherAccount, 'teacher', 't1'],
  ];
  for (const [id, kind, who] of accounts) {
    await exec(`insert into chat.account (id, organization_id, subject, kind, status, is_active)
                values ('${id}'::uuid, '${ORG}'::uuid, 'pw-${who}-${RUN}', '${kind}', 'active', true)`);
  }
  await exec(`insert into chat.staff (id, organization_id, name, role, account_id) values
    ('${ids.staff}'::uuid, '${ORG}'::uuid, 'Supervisor One', 'admin', '${ids.staffAccount}'::uuid),
    ('${ids.staff2}'::uuid, '${ORG}'::uuid, 'Supervisor Two', 'admin', '${ids.staff2Account}'::uuid),
    ('${ids.sub}'::uuid, '${ORG}'::uuid, 'Substitute One', 'admin', '${ids.subAccount}'::uuid),
    ('${ids.manager}'::uuid, '${ORG}'::uuid, 'Manager One', 'manager', '${ids.managerAccount}'::uuid)`);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    await tx.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role, account_id) values
      ('${ids.sa}'::uuid, '${ORG}'::uuid, 'Super Admin One', 'super_admin', '${ids.saAccount}'::uuid)`);
  });
  await exec(`insert into chat.teacher (id, organization_id, name, is_active, account_id) values
    ('${ids.teacher}'::uuid, '${ORG}'::uuid, 'Teacher Hala Nour', true, '${ids.teacherAccount}'::uuid)`);
  await exec(`insert into chat.family (id, organization_id, display_name, owner_id, language) values
    ('${ids.family}'::uuid, '${ORG}'::uuid, 'family_one', '${ids.staff}'::uuid, 'ar'),
    ('${ids.family2}'::uuid, '${ORG}'::uuid, 'family_two', '${ids.staff2}'::uuid, 'ar')`);
  await exec(`insert into chat.contact (id, organization_id, family_id, name, role_preset, can_message, account_id) values
    ('${ids.parent}'::uuid, '${ORG}'::uuid, '${ids.family}'::uuid, 'Parent Sara Ali', 'primary_guardian', true, '${ids.parentAccount}'::uuid),
    ('${ids.parent3}'::uuid, '${ORG}'::uuid, '${ids.family2}'::uuid, 'Parent Omar Saleh', 'primary_guardian', true, '${ids.parent3Account}'::uuid)`);
  await withAssignmentGate(prisma, `insert into chat.learner (id, organization_id, family_id, name, teacher_id) values
    ('${ids.learner}'::uuid, '${ORG}'::uuid, '${ids.family}'::uuid, 'learner_one', '${ids.teacher}'::uuid),
    ('${ids.learner2}'::uuid, '${ORG}'::uuid, '${ids.family2}'::uuid, 'learner_two', null)`);
  await supervise(prisma, ids.staff, [ids.learner], { managerId: ids.manager });
  await supervise(prisma, ids.staff2, [ids.learner2], { managerId: ids.manager });

  const hub = new RealtimeRevocationHub();
  const coverage = new PinnedCoverage();
  authz = new AuthorizationService(coverage, new SqlStaffScope(prisma));
  conversations = new ConversationService(prisma, authz, new OutboxService(), identity, coverage, audit, new PrismaRelationshipService(prisma), hub);
  messages = new MessageService(
    prisma, authz, conversations, new OutboxService(), new AppConfigService(prisma),
    new AttachmentService(prisma, authz, conversations, new SignedLocalObjectStorage()), audit, identity,
  );
  substitutions = new GroupSubstitutionService(prisma, conversations, audit);
  await conversations.ensureStudentGroup(ids.learner, ids.staff);
  parentDirect = (await conversations.getOrCreateDirect(ids.staff, ids.parent)).id;
  teacherDirect = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
});

afterEach(async () => {
  await prisma.$executeRawUnsafe(`delete from chat.group_substitution`).catch(() => undefined);
  await prisma.$executeRawUnsafe(`delete from chat.supervisor_backup`).catch(() => undefined);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const send = (conversationId: string, senderId: string, body: string, extra: Record<string, unknown> = {}) =>
  messages.send({ conversationId, senderId, body, ...extra });
const read = async (conversationId: string, viewerId: string) =>
  (await messages.list({ conversationId, actorId: viewerId })).messages;
const MIN = 60_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
let groupIdCache: string | null = null;
async function startSubstitution() {
  groupIdCache ??= (await prisma.conversation.findFirstOrThrow({ where: { type: 'student_group', learnerId: ids.learner } })).id;
  return substitutions.start(ids.manager, {
    conversationId: groupIdCache, mainStaffId: ids.staff, substituteStaffId: ids.sub, startsAt: iso(-MIN), endsAt: iso(60 * MIN), reason: 'leave',
  });
}

describe('a parent-facing private chat is writable by oversight, with the supervisor-name choice', () => {
  it('the super admin writes in it under his own name; the parent and the supervisor see him', async () => {
    const m = await send(parentDirect, ids.sa, 'from the super admin');
    expect(m.authorId).toBe(ids.sa);
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.displayAuthorId).toBeNull();
    const parentView = (await read(parentDirect, ids.parent)).find((x) => x.id === m.id)!;
    expect(parentView.authorId).toBe(ids.sa);
    expect(parentView.authorDisplayName).toBe('Super Admin One');
  });

  it('the super admin, choosing the supervisor: the parent sees the supervisor only, staff see who really sent it', async () => {
    const m = await send(parentDirect, ids.sa, 'in the supervisor name', { speakAs: 'supervisor' });
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.authorId).toBe(ids.sa);
    expect(row.displayAuthorId).toBe(ids.staff);
    const parentView = (await read(parentDirect, ids.parent)).find((x) => x.id === m.id)!;
    expect(parentView.authorId).toBe(ids.staff);
    expect(parentView.authorDisplayName).toBe('Supervisor One');
    expect(JSON.stringify(parentView)).not.toContain('Super Admin One');
    const staffView = (await read(parentDirect, ids.manager)).find((x) => x.id === m.id)!;
    expect(staffView.sentBy).toEqual({ id: ids.sa, name: 'Super Admin One' });
  });

  it('the operations manager has the same two choices', async () => {
    const own = await send(parentDirect, ids.manager, 'manager, own name');
    const asSup = await send(parentDirect, ids.manager, 'manager, as supervisor', { speakAs: 'supervisor' });
    expect((await prisma.message.findUniqueOrThrow({ where: { id: own.id } })).displayAuthorId).toBeNull();
    const row = await prisma.message.findUniqueOrThrow({ where: { id: asSup.id } });
    expect(row.authorId).toBe(ids.manager);
    expect(row.displayAuthorId).toBe(ids.staff);
  });

  it('the composer is told the choice exists for them, and not for the supervisor herself', async () => {
    const sa = await conversations.speakAsOptions(await identity.resolveActor(ids.sa) as never, [parentDirect]);
    expect(sa.get(parentDirect)).toEqual({ supervisorId: ids.staff, supervisorName: 'Supervisor One' });
    const mgr = await conversations.speakAsOptions(await identity.resolveActor(ids.manager) as never, [parentDirect]);
    expect(mgr.get(parentDirect)?.supervisorId).toBe(ids.staff);
    const own = await conversations.speakAsOptions(await identity.resolveActor(ids.staff) as never, [parentDirect]);
    expect(own.size).toBe(0);
  });

  it('the live substitute writes in it under the supervisor name, and is offered no choice (she is always masked)', async () => {
    await startSubstitution();
    const m = await send(parentDirect, ids.sub, 'covering the thread');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBe(ids.staff);
    const parentView = (await read(parentDirect, ids.parent)).find((x) => x.id === m.id)!;
    expect(parentView.authorDisplayName).toBe('Supervisor One');
    expect(JSON.stringify(parentView)).not.toContain('Substitute One');
    const options = await conversations.speakAsOptions(await identity.resolveActor(ids.sub) as never, [parentDirect]);
    expect(options.size).toBe(0);
  });

  it("the supervisor's PD-33 cover (an active backup) writes in it under her own name, as before", async () => {
    await supervise(prisma, ids.sub, [], { managerId: ids.manager }); // a backup belongs to the primary's department
    await activateBackup(prisma, ids.staff, ids.sub);
    const m = await send(parentDirect, ids.sub, 'backup here');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBeNull();
  });

  it('with no substitution and no cover, the would-be substitute has no access at all (the production state today)', async () => {
    await expect(send(parentDirect, ids.sub, 'no row')).rejects.toBeTruthy();
    const hint = await authz.staffMayWrite(
      (await identity.resolveActor(ids.sub)) as never,
      await prisma.conversation.findUniqueOrThrow({ where: { id: parentDirect } }) as never,
      false,
      new Date(),
    );
    expect(hint).toBe(false);
  });

  it('a supervisor with no relation to the family (and not a member) cannot write in it', async () => {
    await expect(send(parentDirect, ids.staff2, 'not mine')).rejects.toBeTruthy();
  });
});

describe('every other private chat stays answerable by its two members only', () => {
  it('the super admin and the manager cannot write in a staff-side private chat, plainly or as an internal note', async () => {
    for (const who of [ids.sa, ids.manager]) {
      for (const visibility of [undefined, 'internal']) {
        const err = await send(teacherDirect, who, 'not a party', visibility ? { visibility } : {}).catch((e) => e);
        expect(err?.code).toBe(CommErrorCode.NOT_CONVERSATION_MEMBER);
      }
    }
  });

  it('speak-as is not offered there, and "may write" says no to everyone but its two members', async () => {
    const sa = await conversations.speakAsOptions((await identity.resolveActor(ids.sa)) as never, [teacherDirect]);
    expect(sa.size).toBe(0);
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: teacherDirect } });
    for (const [who, expected] of [[ids.sa, false], [ids.manager, false], [ids.staff2, false], [ids.staff, true]] as const) {
      const actor = (await identity.resolveActor(who)) as never;
      expect(await authz.staffMayWrite(actor, conv as never, who === ids.staff, new Date())).toBe(expected);
    }
    // ...and its two members do write.
    await expect(send(teacherDirect, ids.staff, 'member write')).resolves.toBeTruthy();
    await expect(send(teacherDirect, ids.teacher, 'teacher reply')).resolves.toBeTruthy();
  });

  it('the "may write" hint always agrees with what a real send does, for every viewer of the parent chat', async () => {
    await startSubstitution();
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: parentDirect } });
    for (const who of [ids.sa, ids.manager, ids.sub, ids.staff2, ids.staff]) {
      const actor = (await identity.resolveActor(who)) as never;
      const member = who === ids.staff;
      const hint = await authz.staffMayWrite(actor, conv as never, member, new Date());
      const sent = await send(parentDirect, who, `probe ${who.slice(0, 4)}`).then(() => true, () => false);
      expect(hint).toBe(sent);
    }
  });

  it('the direct list tells each staff viewer whether they may write', async () => {
    const sa = await identity.resolveActor(ids.sa);
    expect(await authz.staffMayWrite(sa as never, (await prisma.conversation.findUniqueOrThrow({ where: { id: parentDirect } })) as never, false, new Date())).toBe(true);
  });
});

describe('search finds registered people before any conversation exists', () => {
  it('the super admin finds a teacher, a parent and a colleague by a part of the name, in any order', async () => {
    const teacher = await conversations.searchPeopleFor(ids.sa, 'hala');
    expect(teacher.map((p) => p.displayName)).toEqual(['Teacher Hala Nour']);
    expect(teacher[0]).toMatchObject({ kind: 'teacher', conversationId: null });
    const reversed = await conversations.searchPeopleFor(ids.sa, 'nour HALA');
    expect(reversed).toHaveLength(1);
    const parent = await conversations.searchPeopleFor(ids.sa, 'sara');
    expect(parent[0]).toMatchObject({ kind: 'contact', displayName: 'Parent Sara Ali', familyName: 'family_one' });
    const colleague = await conversations.searchPeopleFor(ids.sa, 'supervisor two');
    expect(colleague).toEqual([]); // staff <-> staff is closed for the super admin: not offered
  });

  it('a hit carries the existing 1:1 when there is one, and never the searcher', async () => {
    const parent = await conversations.searchPeopleFor(ids.staff, 'sara');
    expect(parent[0].conversationId).toBe(parentDirect);
    expect((await conversations.searchPeopleFor(ids.staff, 'supervisor one')).length).toBe(0);
  });

  it("a supervisor finds only the parents she reaches, never another supervisor's family", async () => {
    expect((await conversations.searchPeopleFor(ids.staff, 'omar')).length).toBe(0);
    expect((await conversations.searchPeopleFor(ids.staff2, 'omar'))[0]?.displayName).toBe('Parent Omar Saleh');
    expect((await conversations.searchPeopleFor(ids.staff, 'sara'))[0]?.displayName).toBe('Parent Sara Ali');
  });

  it('a live substitute also finds colleagues (staff private chats open for her), and a one-letter query finds nothing', async () => {
    await startSubstitution();
    const found = await conversations.searchPeopleFor(ids.sub, 'manager');
    expect(found.map((p) => p.displayName)).toContain('Manager One');
    expect(await conversations.searchPeopleFor(ids.sa, 'h')).toEqual([]);
    expect(await conversations.searchPeopleFor(ids.sa, '   ')).toEqual([]);
  });

  it('a teacher or a parent gets nothing from it', async () => {
    expect(await conversations.searchPeopleFor(ids.teacher, 'sara')).toEqual([]);
    expect(await conversations.searchPeopleFor(ids.parent, 'hala')).toEqual([]);
  });

  it('a hit really opens: the result and the open agree', async () => {
    const [hit] = await conversations.searchPeopleFor(ids.sa, 'hala');
    const opened = await conversations.getOrCreateDirect(ids.sa, hit.id);
    expect(opened.id).toBeTruthy();
    expect((await conversations.searchPeopleFor(ids.sa, 'hala'))[0].conversationId).toBe(opened.id);
  });
});

describe('the cover notice names who covers and never until when', () => {
  const body = JSON.stringify({ kind: 'cover.started', supervisor: 'Noor', cover: 'Amira', until: '2026-12-09T21:59:00.000Z' });
  it('an old line (written with an until) is served without it, in the event and in the raw body', () => {
    expect(parseSystemEvent(body)).toEqual({ kind: 'cover.started', supervisor: 'Noor', cover: 'Amira' });
    expect(JSON.parse(systemBodyForClient(body) as string)).toEqual({ kind: 'cover.started', supervisor: 'Noor', cover: 'Amira' });
    const extended = JSON.stringify({ kind: 'cover.extended', supervisor: 'Noor', cover: 'Amira', until: '2026-12-10T21:59:00.000Z' });
    expect(parseSystemEvent(extended)).not.toHaveProperty('until');
  });
  it('other system lines are untouched', () => {
    const other = JSON.stringify({ kind: 'cover.ended', supervisor: 'Noor' });
    expect(systemBodyForClient(other)).toBe(other);
    expect(parseSystemEvent(JSON.stringify({ kind: 'seat.joined', name: 'X', until: 'kept' }))).toHaveProperty('until', 'kept');
  });
});
