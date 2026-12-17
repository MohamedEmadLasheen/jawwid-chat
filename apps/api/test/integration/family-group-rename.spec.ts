/**
 * Owner, 2026-12-17: whoever manages a family group renames it -- the children's supervisor, their backup or
 * manager, the super admin. A teacher, a parent and a staff member with no scope over the children cannot.
 * The name is the group's title; the audit log records it from -> to.
 */
import { CommError, CommErrorCode } from '@platform/errors';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let groupId: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}
const titleOf = async () => (await g.prisma.conversation.findUniqueOrThrow({ where: { id: groupId } })).title;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.createFamilyGroup(s.ownerId, { learnerIds: [s.learnerId], contactIds: [s.parentId], teacherIds: [s.teacherId] })).id;
});

describe('renaming a family group', () => {
  it('the children\'s supervisor renames it; the audit log says from -> to; an unchanged name writes nothing', async () => {
    const was = await titleOf();
    await g.conversations.renameGroup(groupId, s.ownerId, '  أسرة سلمى — المعلمة زينب  ');
    expect(await titleOf()).toBe('أسرة سلمى — المعلمة زينب');
    expect(await g.prisma.auditLog.findFirstOrThrow({ where: { action: 'family_group.renamed', entityId: groupId } }))
      .toMatchObject({ actorId: s.ownerId, before: { title: was }, after: { title: 'أسرة سلمى — المعلمة زينب' } });
    await g.conversations.renameGroup(groupId, s.ownerId, 'أسرة سلمى — المعلمة زينب');
    expect(await g.prisma.auditLog.count({ where: { action: 'family_group.renamed', entityId: groupId } })).toBe(1);
  });

  it('the Operations manager of the supervisor\'s department renames it too', async () => {
    await g.conversations.renameGroup(groupId, s.managerId, 'new name');
    expect(await titleOf()).toBe('new name');
  });

  it('a teacher, a parent and a staff member without scope over the child cannot; nothing changes', async () => {
    const was = await titleOf();
    for (const who of [s.teacherId, s.parentId]) {
      expect([CommErrorCode.CANNOT_MANAGE_MEMBERSHIP, CommErrorCode.CONVERSATION_NOT_FOUND]).toContain(await code(g.conversations.renameGroup(groupId, who, 'hijacked')));
    }
    expect([CommErrorCode.CANNOT_MANAGE_MEMBERSHIP, CommErrorCode.CONVERSATION_NOT_FOUND]).toContain(await code(g.conversations.renameGroup(groupId, s.otherAdminId, 'hijacked')));
    expect(await titleOf()).toBe(was);
  });

  it('an empty or over-long name is refused; a conversation that is not a family group is not renamed here', async () => {
    expect(await code(g.conversations.renameGroup(groupId, s.ownerId, '   '))).toBe(CommErrorCode.VALIDATION);
    expect(await code(g.conversations.renameGroup(groupId, s.ownerId, 'x'.repeat(121)))).toBe(CommErrorCode.VALIDATION);
    expect(await code(g.conversations.renameGroup(groupId, s.ownerId, 42))).toBe(CommErrorCode.VALIDATION);
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.parentId);
    expect(await code(g.conversations.renameGroup(direct.id, s.ownerId, 'x'))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
  });

  it('the Admin Web is offered the control to the supervisor and not to the teacher', async () => {
    expect((await g.conversations.mayRenameFamilyGroup(
      await g.conversations.requireActor(s.ownerId),
      await g.prisma.conversation.findUniqueOrThrow({ where: { id: groupId } }),
    ))).toBe(true);
    expect((await g.conversations.mayRenameFamilyGroup(
      await g.conversations.requireActor(s.teacherId),
      await g.prisma.conversation.findUniqueOrThrow({ where: { id: groupId } }),
    ))).toBe(false);
  });
});
