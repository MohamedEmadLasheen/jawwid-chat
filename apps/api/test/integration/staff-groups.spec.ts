/**
 * Staff groups (owner, 2026-12-17) -- WhatsApp-style staff-only groups.
 *
 *   who creates     any conversation staff member WITH the feature; never a teacher, never a parent
 *   who is in it    active staff and teachers of the organization; never a family contact (service AND database)
 *   who manages     the group's admins and the super admin: rename, add, remove; any member may leave
 *   who posts       every member
 *   privacy         a member's backup or manager does not read it; only members and the super admin
 *   the flag        chat.config 'feature.staff_groups' {"staff": [ids]}; off hides create, list, read, post and the picker
 *
 * Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { messageAudience } from '@communication/outbox/message-audience';
import { buildGraph, seed, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
let s: Scenario;
let sa: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}
const setFlag = (ids: string[]) =>
  g.prisma.$executeRawUnsafe(
    `insert into chat.config (key, value, scope, description) values ('feature.staff_groups', $1::jsonb, 'global', 'test')
       on conflict (key) do update set value = excluded.value`,
    JSON.stringify({ staff: ids }),
  );
const live = async (conversationId: string) =>
  (await g.prisma.conversationMember.findMany({ where: { conversationId, leftAt: null } })).map((m) => m.actorId).sort();

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key = 'feature.staff_groups'`);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  sa = await seedSuperAdmin(g.prisma);
  await setFlag([s.ownerId, s.otherAdminId, s.managerId, sa]);
});

describe('who can create a staff group', () => {
  it('a staff member with the feature can; they become the group admin', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, {
      title: 'Ops chat',
      members: [{ actorId: s.otherAdminId, actorKind: 'staff' }, { actorId: s.teacherId, actorKind: 'teacher' }],
    });
    expect(conv.type).toBe('staff_group');
    expect(await live(conv.id)).toEqual([s.ownerId, s.otherAdminId, s.teacherId].sort());
    const creator = await g.prisma.conversationMember.findFirst({ where: { conversationId: conv.id, actorId: s.ownerId } });
    expect(creator?.isGroupAdmin).toBe(true);
    const other = await g.prisma.conversationMember.findFirst({ where: { conversationId: conv.id, actorId: s.otherAdminId } });
    expect(other?.isGroupAdmin).toBe(false);
  });

  it('a manager and the super admin can too', async () => {
    expect((await g.conversations.createStaffGroup(s.managerId, { title: 'Managers', members: [] })).type).toBe('staff_group');
    expect((await g.conversations.createStaffGroup(sa, { title: 'All', members: [{ actorId: s.teacherId, actorKind: 'teacher' }] })).type).toBe('staff_group');
  });

  it('a teacher can never create one, nor a parent', async () => {
    const body = { title: 'x', members: [{ actorId: s.ownerId, actorKind: 'staff' }] };
    expect(await code(g.conversations.createStaffGroup(s.teacherId, body))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await code(g.conversations.createStaffGroup(s.parentId, body))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    // even if the feature were somehow listed for them
    await setFlag([s.teacherId, s.parentId]);
    expect(await code(g.conversations.createStaffGroup(s.teacherId, body))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await code(g.conversations.createStaffGroup(s.parentId, body))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
  });

  it('a name is required', async () => {
    expect(await code(g.conversations.createStaffGroup(s.ownerId, { title: '  ', members: [] }))).toBe(CommErrorCode.VALIDATION);
  });
});

describe('a parent can never be a member', () => {
  it('is refused at creation, whatever kind the request claims', async () => {
    expect(await code(g.conversations.createStaffGroup(s.ownerId, { title: 'x', members: [{ actorId: s.parentId, actorKind: 'contact' }] })))
      .toBe(CommErrorCode.VALIDATION);
    expect(await code(g.conversations.createStaffGroup(s.ownerId, { title: 'x', members: [{ actorId: s.parentId, actorKind: 'staff' }] })))
      .toBe(CommErrorCode.INVALID_PARTICIPANTS);
  });

  it('is refused when added later, and the database refuses the row too', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, { title: 'x', members: [] });
    expect(await code(g.conversations.setStaffGroupMember(conv.id, s.ownerId, { action: 'add', actorId: s.parentId, actorKind: 'contact' })))
      .toBe(CommErrorCode.VALIDATION);
    await expect(
      g.prisma.conversationMember.create({ data: { conversationId: conv.id, actorId: s.parentId, actorKind: 'contact', memberRole: 'parent' } }),
    ).rejects.toThrow(/never a family contact/);
  });
});

describe('add, remove, rename, leave', () => {
  it('the group admin adds, removes and renames', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, { title: 'Old', members: [] });
    await g.conversations.setStaffGroupMember(conv.id, s.ownerId, { action: 'add', actorId: s.otherAdminId, actorKind: 'staff' });
    await g.conversations.setStaffGroupMember(conv.id, s.ownerId, { action: 'add', actorId: s.teacherId, actorKind: 'teacher' });
    expect(await live(conv.id)).toEqual([s.ownerId, s.otherAdminId, s.teacherId].sort());
    await g.conversations.setStaffGroupMember(conv.id, s.ownerId, { action: 'remove', actorId: s.teacherId, actorKind: 'teacher' });
    expect(await live(conv.id)).toEqual([s.ownerId, s.otherAdminId].sort());
    await g.conversations.renameStaffGroup(conv.id, s.ownerId, '  New name ');
    expect((await g.prisma.conversation.findUnique({ where: { id: conv.id } }))?.title).toBe('New name');
  });

  it('a plain member cannot manage; the super admin can, without being a member', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, { title: 'G', members: [{ actorId: s.otherAdminId, actorKind: 'staff' }] });
    expect(await code(g.conversations.renameStaffGroup(conv.id, s.otherAdminId, 'hijack'))).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
    expect(await code(g.conversations.setStaffGroupMember(conv.id, s.otherAdminId, { action: 'add', actorId: s.managerId, actorKind: 'staff' })))
      .toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
    await g.conversations.renameStaffGroup(conv.id, sa, 'By the super admin');
    await g.conversations.setStaffGroupMember(conv.id, sa, { action: 'add', actorId: s.managerId, actorKind: 'staff' });
    expect(await live(conv.id)).toContain(s.managerId);
  });

  it('a manager outside the group cannot manage it just by being a manager', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, { title: 'G', members: [] });
    expect(await code(g.conversations.renameStaffGroup(conv.id, s.managerId, 'x'))).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
  });

  it('any member leaves; a non-member cannot', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, {
      title: 'G',
      members: [{ actorId: s.otherAdminId, actorKind: 'staff' }, { actorId: s.teacherId, actorKind: 'teacher' }],
    });
    await g.conversations.leaveStaffGroup(conv.id, s.otherAdminId);
    expect(await live(conv.id)).toEqual([s.ownerId, s.teacherId].sort());
    expect(await code(g.conversations.leaveStaffGroup(conv.id, s.managerId))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
  });
});

describe('posting and privacy', () => {
  it('every member posts, staff and teacher; an outsider does not', async () => {
    // A teacher sees the feature only when listed too (the flag is per person, off for everyone else).
    await setFlag([s.ownerId, s.otherAdminId, s.managerId, sa, s.teacherId]);
    const conv = await g.conversations.createStaffGroup(s.ownerId, {
      title: 'G',
      members: [{ actorId: s.otherAdminId, actorKind: 'staff' }, { actorId: s.teacherId, actorKind: 'teacher' }],
    });
    for (const senderId of [s.ownerId, s.otherAdminId, s.teacherId]) {
      const sent = await g.messages.send({ conversationId: conv.id, senderId, body: 'hello', clientMessageId: randomUUID() });
      expect(sent.id).toBeTruthy();
    }
    expect(await code(g.messages.send({ conversationId: conv.id, senderId: s.managerId, body: 'x', clientMessageId: randomUUID() }))).toBeTruthy();
  });

  it('is on the chat list of its members and the super admin only', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, { title: 'G', members: [{ actorId: s.otherAdminId, actorKind: 'staff' }] });
    const listed = async (id: string) => (await g.conversations.listForActor(id)).some((c) => c.id === conv.id);
    expect(await listed(s.ownerId)).toBe(true);
    expect(await listed(s.otherAdminId)).toBe(true);
    expect(await listed(sa)).toBe(true);
    expect(await listed(s.managerId)).toBe(false);
  });
});

describe('the picker', () => {
  it('offers active staff and teachers, never a parent, never the caller', async () => {
    const { people } = await g.conversations.staffGroupCandidates(s.ownerId);
    const ids = people.map((p) => p.actorId);
    expect(ids).toContain(s.otherAdminId);
    expect(ids).toContain(s.teacherId);
    expect(ids).not.toContain(s.parentId);
    expect(ids).not.toContain(s.ownerId);
    expect(people.every((p) => p.actorKind === 'staff' || p.actorKind === 'teacher')).toBe(true);
  });
});

describe('the flag off hides everything', () => {
  it('for someone not listed: no access, no create, no picker, no list, no read, no post, no manage', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, {
      title: 'G',
      members: [{ actorId: s.otherAdminId, actorKind: 'staff' }, { actorId: s.teacherId, actorKind: 'teacher' }],
    });
    await setFlag([s.ownerId]); // otherAdmin is a member but does not have the feature; the teacher neither
    for (const id of [s.otherAdminId, s.teacherId]) {
      expect((await g.conversations.staffGroupsAccess(id)).enabled).toBe(false);
      expect((await g.conversations.listForActor(id)).some((c) => c.id === conv.id)).toBe(false);
      expect(await code(g.conversations.readWithMembers(conv.id, id))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
      expect(await code(g.messages.send({ conversationId: conv.id, senderId: id, body: 'x', clientMessageId: randomUUID() }))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    }
    expect(await code(g.conversations.createStaffGroup(s.otherAdminId, { title: 'x', members: [] }))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await code(g.conversations.staffGroupCandidates(s.otherAdminId))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await code(g.conversations.renameStaffGroup(conv.id, s.otherAdminId, 'x'))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await code(g.conversations.leaveStaffGroup(conv.id, s.otherAdminId))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    // the owner, who has it, still sees everything
    expect((await g.conversations.staffGroupsAccess(s.ownerId)).enabled).toBe(true);
  });

  it('for everyone when the list is empty', async () => {
    await setFlag([]);
    for (const id of [s.ownerId, sa, s.managerId]) expect((await g.conversations.staffGroupsAccess(id)).enabled).toBe(false);
  });

  it('message search never returns staff group messages to someone without the feature, even a member', async () => {
    const conv = await g.conversations.createStaffGroup(s.ownerId, {
      title: 'G',
      members: [{ actorId: s.otherAdminId, actorKind: 'staff' }, { actorId: s.teacherId, actorKind: 'teacher' }],
    });
    await setFlag([s.ownerId, s.otherAdminId, s.teacherId]);
    await g.messages.send({ conversationId: conv.id, senderId: s.ownerId, body: 'zebrafish budget note', clientMessageId: randomUUID() });
    // with the feature: found, in this chat and across chats
    expect((await g.messages.search({ actorId: s.otherAdminId, conversationId: conv.id, q: 'zebrafish' })).hits).toHaveLength(1);
    expect((await g.messages.searchAll({ actorId: s.otherAdminId, q: 'zebrafish' })).hits).toHaveLength(1);
    expect((await g.messages.searchAll({ actorId: s.teacherId, q: 'zebrafish' })).hits).toHaveLength(1);
    // the flag goes off for the members: nothing, in every search
    await setFlag([s.ownerId]);
    for (const id of [s.otherAdminId, s.teacherId]) {
      expect((await g.messages.searchAll({ actorId: id, q: 'zebrafish' })).hits).toEqual([]);
      expect(await code(g.messages.search({ actorId: id, conversationId: conv.id, q: 'zebrafish' }))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
      expect((await g.messages.starred(id)).items).toEqual([]);
    }
    // someone who is not a member never finds it either, flag or not
    expect((await g.messages.searchAll({ actorId: s.managerId, q: 'zebrafish' })).hits).toEqual([]);
  });
});

describe('a two-person group is never hidden by the archive (production bug, 2026-12-27)', () => {
  // The archive counted a manager or super admin who adds themselves as a visitor, so a group they create with ONE other person
  // had a single "live" member, counted as dead, and left every list, the Groups tab and the search for BOTH people.
  const cases: Array<[string, () => string, () => string]> = [
    ['an admin creates, the super admin is in it', () => s.ownerId, () => sa],
    ['the super admin creates, a manager is in it', () => sa, () => s.managerId],
    ['a manager creates, an admin is in it', () => s.managerId, () => s.otherAdminId],
    ['a manager creates, the super admin is in it', () => s.managerId, () => sa],
  ];
  it.each(cases)('%s: both see it, unread, push, search', async (_name, creator, member) => {
    const [a, b] = [creator(), member()];
    const conv = await g.conversations.createStaffGroup(a, { title: 'Two of us', members: [{ actorId: b, actorKind: 'staff' }] });
    await g.messages.send({ conversationId: conv.id, senderId: a, body: 'zebrafish hello', clientMessageId: randomUUID() });

    for (const who of [a, b]) {
      const main = (await g.conversations.listForActor(who)).map((c) => c.id);
      expect(main).toContain(conv.id);
      const archived = await g.conversations.listArchiveForActor(who);
      expect(archived.rows.map((c) => c.id)).not.toContain(conv.id);
    }
    // unread for the receiver, none for the sender
    expect((await g.messages.unreadCountsFor([conv.id], b)).get(conv.id)).toBe(1);
    expect((await g.messages.unreadCountsFor([conv.id], a)).get(conv.id) ?? 0).toBe(0);
    // push audience: the other member, never the author
    expect(await messageAudience(g.prisma, conv.id, a)).toEqual([b]);
    // found by search
    expect((await g.messages.searchAll({ actorId: b, q: 'zebrafish' })).hits).toHaveLength(1);
    // a staff member outside the group still sees none of it (the super admin's own groups are no exception)
    const outsider = [s.otherAdminId, s.managerId, s.ownerId].find((x) => x !== a && x !== b)!;
    expect((await g.conversations.listForActor(outsider)).map((c) => c.id)).not.toContain(conv.id);
    expect(await messageAudience(g.prisma, conv.id, a)).not.toContain(outsider);
  });

  it('a group whose only other member left is still dead (the rule itself is unchanged)', async () => {
    const conv = await g.conversations.createStaffGroup(s.managerId, { title: 'Solo', members: [{ actorId: s.otherAdminId, actorKind: 'staff' }] });
    await g.conversations.leaveStaffGroup(conv.id, s.otherAdminId);
    expect((await g.conversations.listForActor(s.managerId)).map((c) => c.id)).not.toContain(conv.id);
    expect((await g.conversations.listArchiveForActor(s.managerId)).rows.map((c) => c.id)).toContain(conv.id);
  });
});
