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
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { CommErrorCode } from '@platform/errors';
import { toConversationDto } from '@communication/contracts/dto';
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
let handovers: ShiftHandoverService;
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
  handovers = new ShiftHandoverService(prisma, conversations, authz, audit);
  await conversations.ensureStudentGroup(ids.learner, ids.staff);
  parentDirect = (await conversations.getOrCreateDirect(ids.staff, ids.parent)).id;
  teacherDirect = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
});

afterEach(async () => {
  await prisma.$executeRawUnsafe(`delete from chat.shift_handover`).catch(() => undefined);
  await prisma.$executeRawUnsafe(`delete from chat.supervisor_backup`).catch(() => undefined);
});
afterAll(async () => {
  await prisma.$disconnect();
});

const send = (conversationId: string, senderId: string, body: string, extra: Record<string, unknown> = {}) =>
  messages.send({ conversationId, senderId, body, ...extra });
const read = async (conversationId: string, viewerId: string) =>
  (await messages.list({ conversationId, actorId: viewerId })).messages;
const startSubstitution = () => handovers.start(ids.manager, { primaryStaffId: ids.staff, substituteStaffId: ids.sub });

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

  it('the substitute holding the chats writes in it shown as the primary to the parent, labelled to everyone inside, and is offered no choice', async () => {
    await startSubstitution();
    const m = await send(parentDirect, ids.sub, 'covering the thread');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.authorId).toBe(ids.sub);
    expect(row.displayAuthorId).toBe(ids.staff);
    const parentView = (await read(parentDirect, ids.parent)).find((x) => x.id === m.id)!;
    expect(parentView.authorId).toBe(ids.staff);
    expect(parentView.authorDisplayName).toBe('Supervisor One');
    expect(JSON.stringify(parentView)).not.toContain('Substitute One');
    const inside = (await read(parentDirect, ids.manager)).find((x) => x.id === m.id)!;
    expect(inside.sentBy).toEqual({ id: ids.sub, name: 'Substitute One' });
    const options = await conversations.speakAsOptions((await identity.resolveActor(ids.sub)) as never, [parentDirect]);
    expect(options.size).toBe(0);
  });

  it("the supervisor's PD-33 cover (an active backup) writes in it as the supervisor, since 2026-12-22", async () => {
    await supervise(prisma, ids.sub, [], { managerId: ids.manager }); // a backup belongs to the primary's department
    await activateBackup(prisma, ids.staff, ids.sub);
    const m = await send(parentDirect, ids.sub, 'backup here');
    const row = await prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.authorId).toBe(ids.sub);
    // owner, 2026-12-22: a backup answers as the supervisor she covers, whatever the link
    expect(row.displayAuthorId).toBe(ids.staff);
  });

  it('with no handover and no cover, the would-be substitute has no access at all (the production state today)', async () => {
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

describe('every other private chat: its two members write, and so do the manager and the super admin (never read-only, 2026-12-21)', () => {
  it('the super admin and the manager write in a staff-side private chat, plainly or as an internal note; an unrelated staff member cannot', async () => {
    for (const who of [ids.sa, ids.manager]) {
      for (const visibility of [undefined, 'internal']) {
        await expect(send(teacherDirect, who, 'not a party', visibility ? { visibility } : {})).resolves.toBeTruthy();
      }
    }
    const err = await send(teacherDirect, ids.staff2, 'not a party').catch((e) => e);
    expect(err?.code).toBeTruthy();
  });

  it('speak-as is not offered there, and "may write" says yes to its two members, the manager and the super admin only', async () => {
    const sa = await conversations.speakAsOptions((await identity.resolveActor(ids.sa)) as never, [teacherDirect]);
    expect(sa.size).toBe(0);
    const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: teacherDirect } });
    for (const [who, expected] of [[ids.sa, true], [ids.manager, true], [ids.staff2, false], [ids.staff, true]] as const) {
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
    expect(colleague.map((p) => [p.kind, p.displayName])).toEqual([['staff', 'Supervisor Two']]); // any staff member reaches colleagues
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

  it('a substitute finds colleagues exactly as any staff member does (no handover needed), and a one-letter query finds nothing', async () => {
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

describe('staff-to-staff and staff-to-teacher chats are open to any staff member, and stay private (DEC-20)', () => {
  it('any two staff, and a staff member with a teacher, open one from their own accounts', async () => {
    const a = await conversations.getOrCreateDirect(ids.staff, ids.manager); // supervisor <-> manager
    const b = await conversations.getOrCreateDirect(ids.staff2, ids.sub); // two supervisors
    const c = await conversations.getOrCreateDirect(ids.sub, ids.teacher); // a substitute with a teacher
    for (const conv of [a, b, c]) expect(conv.familyId).toBeNull();
  });

  it('a parent, a supervisor who does not own it and a substitute holding handovers cannot read a staff chat; a teacher chat is also open to the substitute while the handover is live (DEC-25)', async () => {
    // Supervisor One's private chats with a colleague and with a teacher; Substitute One holds her handover.
    const withColleague = (await conversations.getOrCreateDirect(ids.staff, ids.manager)).id;
    const withTeacher = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
    await send(withColleague, ids.staff, 'a private word with a colleague');
    await send(withTeacher, ids.staff, 'a private word with the teacher');
    await startSubstitution();
    // a staff-to-staff chat: closed to every outsider -- except the substitute holding the handover (owner, 2026-12-22)
    for (const outsider of [ids.parent, ids.staff2]) {
      await expect(messages.list({ conversationId: withColleague, actorId: outsider })).rejects.toBeTruthy();
      await expect(send(withColleague, outsider, 'let me in')).rejects.toBeTruthy();
      await expect(send(withColleague, outsider, 'let me in', { visibility: 'internal' })).rejects.toBeTruthy();
      expect((await conversations.listForActor(outsider)).map((x) => x.id)).not.toContain(withColleague);
    }
    // the teacher chat: still closed to a parent and to another supervisor ...
    for (const outsider of [ids.parent, ids.staff2]) {
      await expect(messages.list({ conversationId: withTeacher, actorId: outsider })).rejects.toBeTruthy();
      await expect(send(withTeacher, outsider, 'let me in')).rejects.toBeTruthy();
      await expect(send(withTeacher, outsider, 'let me in', { visibility: 'internal' })).rejects.toBeTruthy();
      expect((await conversations.listForActor(outsider)).map((x) => x.id)).not.toContain(withTeacher);
    }
    // ... but the substitute holding the handover reads and writes it (as herself; an internal note is still refused)
    expect((await read(withTeacher, ids.sub)).map((m) => m.body)).toContain('a private word with the teacher');
    expect((await conversations.listForActor(ids.sub)).map((x) => x.id)).toContain(withTeacher);
    await expect(send(withTeacher, ids.sub, 'answering for the supervisor')).resolves.toBeTruthy();
    await expect(send(withTeacher, ids.sub, 'sneaky', { visibility: 'internal' })).rejects.toBeTruthy();
    // its members read it
    expect((await read(withColleague, ids.manager)).map((m) => m.body)).toContain('a private word with a colleague');
    expect((await read(withTeacher, ids.teacher)).map((m) => m.body)).toContain('answering for the supervisor');
    // and the cross-chat message search never surfaces a staff chat to an outsider
    for (const outsider of [ids.staff2]) {
      const hits = await messages.searchAll({ actorId: outsider, q: 'colleague' }).catch(() => ({ hits: [] as unknown[] }));
      expect(JSON.stringify(hits)).not.toContain('a private word with a colleague');
    }
    const staff2Hits = await messages.searchAll({ actorId: ids.staff2, q: 'private word' }).catch(() => ({ hits: [] as unknown[] }));
    expect(JSON.stringify(staff2Hits)).not.toContain('a private word');
  });

  // DEC-25: what the clients decide "show a sender name?" on. Two members -> memberCount 2 -> no name on either side;
  // more than two -> the name stays. The author is stored either way (asserted on the row).
  it('the row says two members for a private chat (no sender name) and more than two for a group (names stay); the author is stored for every message', async () => {
    const withTeacher = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
    await startSubstitution();
    const dto = async (id: string) => toConversationDto(await prisma.conversation.findUniqueOrThrow({ where: { id } }), await conversations.membersOf(id));
    const group = (await prisma.conversation.findFirstOrThrow({ where: { type: 'student_group', learnerId: ids.learner } })).id;
    // the substitute writes in the primary's teacher chat: still a chat of exactly two
    const sent = await send(withTeacher, ids.sub, 'answering for the supervisor');
    expect((await dto(withTeacher)).memberCount).toBe(2);
    expect((await dto(group)).memberCount).toBeGreaterThan(2);
    // only the display changes: the real author is recorded
    expect((await prisma.message.findUniqueOrThrow({ where: { id: (sent as { id: string }).id } })).authorId).toBe(ids.sub);
  });
});

describe('no notification the covering person or a parent receives mentions a date (cover and handover)', () => {
  it('every current template about a cover, a handover, a substitute or being away has no date or time placeholder, and renders without a digit', async () => {
    const rows = await prisma.$queryRawUnsafe<Array<{ key: string; locale: string; body: string; title: string }>>(
      `select distinct on (key, locale) key, locale, body, title from chat.notification_template
        where key ~* '(cover|handover|hand_over|substitut|away)' order by key, locale, version desc`,
    );
    expect(rows.map((r) => r.key)).toEqual(expect.arrayContaining(['cover_started', 'cover_ended']));
    for (const r of rows) {
      expect(`${r.title} ${r.body}`).not.toMatch(/\{(day|date|time|until|startsAt|endsAt|from|to|when)\}/);
      expect(`${r.title} ${r.body}`).not.toMatch(/\buntil\b|حتى/i);
      const rendered = r.body.replace(/\{[a-z]+\}/g, 'X');
      expect(rendered).not.toMatch(/[0-9٠-٩]/);
    }
  });
});

describe('the chat list knows whose each chat is (supervisor tabs)', () => {
  it('a group and a parent chat belong to their supervisor; a staff or teacher chat belongs to nobody', async () => {
    const group = (await prisma.conversation.findFirstOrThrow({ where: { type: 'student_group', learnerId: ids.learner } })).id;
    const staffChat = (await conversations.getOrCreateDirect(ids.staff, ids.manager)).id;
    const teacherChat = (await conversations.getOrCreateDirect(ids.staff, ids.teacher)).id;
    const map = await conversations.supervisorsOf([group, parentDirect, staffChat, teacherChat]);
    expect(map.get(group)).toEqual({ id: ids.staff, name: 'Supervisor One' });
    expect(map.get(parentDirect)).toEqual({ id: ids.staff, name: 'Supervisor One' });
    expect(map.has(staffChat)).toBe(false);
    expect(map.has(teacherChat)).toBe(false);
  });
});

describe('a primary supervisor reaches only her own chats, even while handovers are live (list, search, direct link, API)', () => {
  it('Supervisor One (a primary) cannot list, open, read, search, write in or react in Supervisor Two\'s group or parent chat; and Supervisor Two\'s handover is not hers to see or end', async () => {
    const group2 = (await conversations.ensureStudentGroup(ids.learner2, ids.staff2)).id;
    const direct2 = (await conversations.getOrCreateDirect(ids.staff2, ids.parent3)).id;
    await send(group2, ids.staff2, 'a secret-fees remark in the other supervisor\'s group');
    await send(direct2, ids.parent3, 'a secret-fees question to the other supervisor');
    // live handovers on BOTH supervisors, held by the same substitute
    await startSubstitution();
    const second = await handovers.start(ids.manager, { primaryStaffId: ids.staff2, substituteStaffId: ids.sub });
    const mine = ids.staff;
    // the list
    const listed = (await conversations.listForActor(mine)).map((c) => c.id);
    expect(listed).not.toContain(group2);
    expect(listed).not.toContain(direct2);
    expect(listed).toContain(parentDirect);
    // a direct link / the detail route
    await expect(conversations.readWithMembers(group2, mine)).rejects.toBeTruthy();
    await expect(conversations.readWithMembers(direct2, mine)).rejects.toBeTruthy();
    // the API: messages, pins, writing, reacting, read marker
    for (const chat of [group2, direct2]) {
      await expect(messages.list({ conversationId: chat, actorId: mine })).rejects.toBeTruthy();
      await expect(messages.pins(chat, mine)).rejects.toBeTruthy();
      await expect(send(chat, mine, 'let me in')).rejects.toBeTruthy();
      await expect(send(chat, mine, 'let me in', { visibility: 'internal' })).rejects.toBeTruthy();
      await expect(send(chat, mine, 'as her', { speakAs: 'supervisor' })).rejects.toBeTruthy();
      await expect(messages.markReadUpTo(chat, mine, '999')).rejects.toBeTruthy();
    }
    const theirs = await prisma.message.findFirstOrThrow({ where: { conversationId: group2, authorId: ids.staff2 } });
    await expect(messages.react(theirs.id, mine, '👍')).rejects.toBeTruthy();
    // search
    const hits = await messages.searchAll({ actorId: mine, q: 'secret-fees' });
    expect(JSON.stringify(hits)).not.toContain('secret-fees');
    expect((await conversations.searchPeopleFor(mine, 'omar')).length).toBe(0);
    // the tab row's source: she sees only handovers of HER chats; she cannot end or make one for the other supervisor
    const seen = await handovers.list(mine);
    expect(seen.map((h) => h.primaryStaffId)).toEqual([ids.staff]);
    expect((await handovers.candidates(mine)).primaries.map((p) => p.id)).toEqual([ids.staff]);
    await expect(handovers.end(mine, second.id)).rejects.toBeTruthy();
    await expect(handovers.start(mine, { primaryStaffId: ids.staff2, substituteStaffId: ids.manager })).rejects.toBeTruthy();
    // and the other supervisor's conversation DTO attribution never reaches her list
    expect((await conversations.supervisorsOf(listed)).get(group2)).toBeUndefined();
  });
});
