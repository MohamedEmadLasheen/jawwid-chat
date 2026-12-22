/**
 * The chat archive (owner, 2026-12-21). A conversation is archived by rule: `dead` (fewer than two live members) or `idle`
 * (two live members, no message for 30 days). Staff see the archive; the main list never shows it; a person's private chat is
 * always THE live one (an archived chat is never reused); only the super admin and department managers may delete an
 * archived chat for good, and never one in the main list.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { ConversationArchiveService } from '@communication/conversations/conversation-archive.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(60_000);
const g = buildGraph();
const archives = () => new ConversationArchiveService(g.prisma, g.authz, g.conversations, g.audit, g.storage);
let s: Scenario;
let superId: string;

const send = (senderId: string, conversationId: string, body: string) => g.messages.send({ conversationId, senderId, body, clientMessageId: randomUUID() });
const mainIds = async (id: string) => (await g.conversations.listForActor(id)).map((c) => c.id);
const archiveOf = async (id: string) => {
  const r = await g.conversations.listArchiveForActor(id);
  return new Map(r.rows.map((c) => [c.id, r.kinds.get(c.id)]));
};
async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}
const backdate = (conversationId: string, days: number) =>
  g.prisma.$executeRawUnsafe(`update chat.message set created_at = now() - ($2 || ' days')::interval where conversation_id = $1::uuid`, conversationId, String(days));

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  superId = await seedSuperAdmin(g.prisma);
});

describe('dead: fewer than two live members', () => {
  it('a private chat whose other side was deactivated leaves every list and appears in the archive, messages kept', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'hello');
    expect(await mainIds(s.ownerId)).toContain(direct.id);

    await g.prisma.$executeRawUnsafe(`update chat.teacher set is_active = false where id = $1::uuid`, s.teacherId);

    expect(await mainIds(s.ownerId)).not.toContain(direct.id);
    expect(await mainIds(superId)).not.toContain(direct.id);
    expect((await archiveOf(superId)).get(direct.id)).toBe('dead');
    expect(await g.prisma.message.count({ where: { conversationId: direct.id } })).toBe(1);
  });

  it('a member who left makes the chat dead; the next send to that person opens a NEW chat and never reuses the archived one', async () => {
    const old = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, old.id, 'before');
    await g.prisma.$executeRawUnsafe(`update chat.conversation_member set left_at = now() where conversation_id = $1::uuid and actor_id = $2::uuid`, old.id, s.teacherId);
    expect((await archiveOf(superId)).get(old.id)).toBe('dead');

    const fresh = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    expect(fresh.id).not.toBe(old.id);
    expect(await mainIds(s.ownerId)).toContain(fresh.id);
    // Asking again returns that same live chat, not a third one.
    expect((await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId)).id).toBe(fresh.id);
    expect(await g.prisma.message.count({ where: { conversationId: old.id } })).toBe(1);
    expect((await archiveOf(superId)).get(old.id)).toBe('dead');
  });

  it('a deactivated parent archives the private chat; it leaves the supervisor list', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.parentId);
    expect(await mainIds(s.parentId)).toContain(direct.id);
    await g.prisma.$executeRawUnsafe(`update chat.contact set is_active = false where id = $1::uuid`, s.parentId);
    expect((await archiveOf(superId)).get(direct.id)).toBe('dead');
    expect(await mainIds(s.ownerId)).not.toContain(direct.id);
  });
});

describe('a stopped account is as gone as a removed one', () => {
  it('a suspended parent login makes the private chat dead at once', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.parentId);
    expect((await archiveOf(superId)).has(direct.id)).toBe(false);
    const accountId = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.account (id, subject, kind, status, is_active) values ($1::uuid, $2, 'family', 'active', true)`, accountId, `parent-${accountId}@example.test`);
    await g.prisma.$executeRawUnsafe(`update chat.contact set account_id = $1::uuid where id = $2::uuid`, accountId, s.parentId);
    expect((await archiveOf(superId)).has(direct.id)).toBe(false);
    // A login that has not been used yet (provisioned) is not a stopped one: the chat stays alive.
    await g.prisma.$executeRawUnsafe(`update chat.account set status = 'provisioned', is_active = false where id = $1::uuid`, accountId);
    expect((await archiveOf(superId)).has(direct.id)).toBe(false);
    await g.prisma.$executeRawUnsafe(`update chat.account set status = 'suspended', is_active = false where id = $1::uuid`, accountId);
    expect((await archiveOf(superId)).get(direct.id)).toBe('dead');
  });
});

describe('a family group whose parents are all gone is dead at once', () => {
  const group = () => g.conversations.createFamilyGroup(s.ownerId, { learnerIds: [s.learnerId], contactIds: [s.parentId], teacherIds: [s.teacherId] });

  it('a live parent keeps it in the main list', async () => {
    const grp = await group();
    expect(await mainIds(superId)).toContain(grp.id);
    expect((await archiveOf(superId)).has(grp.id)).toBe(false);
  });

  it('the only parent stopped (or purged): dead, although the teacher and the supervisor are live; the other parent keeps it alive', async () => {
    const grp = await group();
    await g.prisma.$executeRawUnsafe(`update chat.contact set is_active = false where id = $1::uuid`, s.parentId);
    expect((await archiveOf(superId)).get(grp.id)).toBe('dead');
    expect(await mainIds(superId)).not.toContain(grp.id);
    // A second seated parent who is live brings it back.
    await g.prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role, added_by) values ($1::uuid, 'contact', $2::uuid, 'parent', $3::uuid)`, grp.id, s.otherParentId, s.ownerId);
    expect((await archiveOf(superId)).has(grp.id)).toBe(false);
  });
});

describe('a manager or the super admin who writes in a chat is not made a member of it', () => {
  it('writing in a private chat they are not in sends the message and adds no member', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    const before = await g.prisma.conversationMember.count({ where: { conversationId: direct.id } });
    await send(superId, direct.id, 'a word from the owner');
    expect(await g.prisma.message.count({ where: { conversationId: direct.id } })).toBe(1);
    expect(await g.prisma.conversationMember.count({ where: { conversationId: direct.id } })).toBe(before);
  });

  it('a manager or the super admin who is an ORIGINAL member (opened the chat, nobody added them) still counts', async () => {
    const managerId = await seedManagerOf(g.prisma, 'sales');
    const direct = await g.conversations.getOrCreateDirect(managerId, s.teacherId);
    const kinds = await archiveOf(superId);
    expect(kinds.has(direct.id)).toBe(false);
    expect(await mainIds(superId)).toContain(direct.id);
  });

  it('a chat stays dead when a manager or the super admin sits in it as a visitor (self-added)', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'hello');
    // The teacher left; the database allows at most two participants of a private chat, so the visitor takes the freed place.
    await g.prisma.$executeRawUnsafe(`delete from chat.conversation_member where conversation_id = $1::uuid and actor_id = $2::uuid`, direct.id, s.teacherId);
    await g.prisma.$executeRawUnsafe(
      `insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role, added_by) values ($1::uuid, 'staff', $2::uuid, 'admin', $2::uuid)`,
      direct.id, superId,
    );
    expect((await archiveOf(superId)).get(direct.id)).toBe('dead');
  });
});

describe('the open chat says it is archived (the delete option lives there)', () => {
  it('archiveKindOfOne: null in the main list, dead or idle once archived', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'hello');
    expect(await g.conversations.archiveKindOfOne(direct.id)).toBeNull();
    await backdate(direct.id, 40);
    expect(await g.conversations.archiveKindOfOne(direct.id)).toBe('idle');
    await g.prisma.$executeRawUnsafe(`update chat.teacher set is_active = false where id = $1::uuid`, s.teacherId);
    expect(await g.conversations.archiveKindOfOne(direct.id)).toBe('dead');
  });
});

describe('idle: two live members, no message for 30 days', () => {
  it('goes to the archive as idle, and a new message brings it back to the main list', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'old');
    await backdate(direct.id, 31);
    expect((await archiveOf(superId)).get(direct.id)).toBe('idle');
    expect(await mainIds(superId)).not.toContain(direct.id);
    // A teacher has no archive screen: an idle chat stays on their list.
    expect(await mainIds(s.teacherId)).toContain(direct.id);

    await send(s.teacherId, direct.id, 'back again');
    expect(await mainIds(superId)).toContain(direct.id);
    expect((await archiveOf(superId)).has(direct.id)).toBe(false);
  });

  it('twenty-nine days is still active', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'recent');
    await backdate(direct.id, 29);
    expect((await archiveOf(superId)).has(direct.id)).toBe(false);
  });
});

describe('the archive shows only what the viewer can already reach', () => {
  it('a supervisor does not see an archived chat between two other people', async () => {
    const t2 = s.unrelatedTeacherId;
    const other = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'other_admin', 'admin', true)`, other);
    const direct = await g.conversations.getOrCreateDirect(other, t2);
    await g.prisma.$executeRawUnsafe(`update chat.teacher set is_active = false where id = $1::uuid`, t2);
    expect((await archiveOf(superId)).get(direct.id)).toBe('dead');
    expect((await archiveOf(s.ownerId)).has(direct.id)).toBe(false);
  });
});

describe('deleting an archived chat for good', () => {
  async function archivedDirect() {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'to be deleted');
    await g.prisma.$executeRawUnsafe(`update chat.teacher set is_active = false where id = $1::uuid`, s.teacherId);
    return direct;
  }

  it('the super admin deletes it with its messages; the audit row names no text', async () => {
    const direct = await archivedDirect();
    const r = await archives().deletePermanently(superId, direct.id, true);
    expect(r).toMatchObject({ deleted: true, kind: 'dead', messages: 1 });
    expect(await g.prisma.conversation.count({ where: { id: direct.id } })).toBe(0);
    expect(await g.prisma.message.count({ where: { conversationId: direct.id } })).toBe(0);
    const audit = await g.prisma.$queryRawUnsafe<Array<{ before: unknown }>>(`select before from chat.audit_log where entity_id = $1::uuid and action = 'conversation.deleted_from_archive'`, direct.id);
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0].before)).not.toContain('to be deleted');
  });

  it('a department manager may delete an archived chat they can reach, and not one they cannot', async () => {
    const managerId = await seedManagerOf(g.prisma, 'sales');
    const theirs = await g.conversations.getOrCreateDirect(managerId, s.teacherId);
    await send(managerId, theirs.id, 'ours');
    const strangers = await archivedDirect();
    await g.prisma.$executeRawUnsafe(`update chat.teacher set is_active = false where id = $1::uuid`, s.teacherId);
    expect(await code(archives().deletePermanently(managerId, strangers.id, true))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    expect(await archives().deletePermanently(managerId, theirs.id, true)).toMatchObject({ deleted: true, kind: 'dead' });
    expect(await g.prisma.conversation.count({ where: { id: theirs.id } })).toBe(0);
  });

  it('a supervisor, a parent and a teacher may not, whatever they can reach', async () => {
    const direct = await archivedDirect();
    expect(await code(archives().deletePermanently(s.ownerId, direct.id, true))).toBe(CommErrorCode.ARCHIVE_DELETE_FORBIDDEN);
    expect(await code(archives().deletePermanently(s.parentId, direct.id, true))).toBe(CommErrorCode.ARCHIVE_DELETE_FORBIDDEN);
    expect(await code(archives().deletePermanently(s.teacherId, direct.id, true))).toBe(CommErrorCode.ARCHIVE_DELETE_FORBIDDEN);
    expect(await g.prisma.conversation.count({ where: { id: direct.id } })).toBe(1);
  });

  it('refuses without the confirmation, and refuses a chat in the main list', async () => {
    const direct = await archivedDirect();
    expect(await code(archives().deletePermanently(superId, direct.id, undefined))).toBe(CommErrorCode.VALIDATION);
    const live = await g.conversations.getOrCreateDirect(s.ownerId, s.otherParentId).catch(() => null);
    const fam = live ?? (await g.conversations.getOrCreateDirect(s.ownerId, s.parentId));
    expect(await code(archives().deletePermanently(superId, fam.id, true))).toBe(CommErrorCode.CONVERSATION_NOT_ARCHIVED);
    expect(await g.prisma.conversation.count({ where: { id: fam.id } })).toBe(1);
  });

  it('an idle chat that gets a message while the dialog is open is no longer deletable', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    await send(s.ownerId, direct.id, 'old');
    await backdate(direct.id, 40);
    expect((await archiveOf(superId)).get(direct.id)).toBe('idle');
    await send(s.teacherId, direct.id, 'fresh');
    expect(await code(archives().deletePermanently(superId, direct.id, true))).toBe(CommErrorCode.CONVERSATION_NOT_ARCHIVED);
  });
});
