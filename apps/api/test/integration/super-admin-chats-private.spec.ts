/**
 * PD-89 (owner, 2026-12-22): a private chat the super admin is in is seen only by the super admin and the person in it.
 * The department manager who oversees that person does not see it (list, open, or write); the rest of that person's chats stay
 * visible to the manager as before; the super admin sees every chat.
 */
import { randomUUID } from 'node:crypto';
import { buildGraph, seed, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(60_000);
const g = buildGraph();
let s: Scenario;
let superId: string;

const ids = async (staffId: string) => (await g.conversations.listForActor(staffId)).map((c) => c.id);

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

describe('the super admin\'s private chats', () => {
  it('the manager of the department sees the supervisor\'s other chats, but not the one with the super admin', async () => {
    const withTeacher = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    const withSuper = await g.conversations.getOrCreateDirect(s.ownerId, superId);
    await g.messages.send({ conversationId: withSuper.id, senderId: superId, body: 'between us', clientMessageId: randomUUID() });

    // Control: the manager does oversee this supervisor, so the ordinary chat is in the manager's list.
    expect(await ids(s.managerId)).toContain(withTeacher.id);
    expect(await ids(s.managerId)).not.toContain(withSuper.id);
    // The two people in it, and the super admin, do see it.
    expect(await ids(s.ownerId)).toContain(withSuper.id);
    expect(await ids(superId)).toContain(withSuper.id);
    expect(await ids(superId)).toContain(withTeacher.id);
  });

  it('opening it is refused for the manager, and so is reading its messages', async () => {
    const withSuper = await g.conversations.getOrCreateDirect(s.ownerId, superId);
    await g.messages.send({ conversationId: withSuper.id, senderId: superId, body: 'between us', clientMessageId: randomUUID() });
    await expect(g.conversations.readWithMembers(withSuper.id, s.managerId)).rejects.toBeTruthy();
    await expect(g.messages.send({ conversationId: withSuper.id, senderId: s.managerId, body: 'peeking', clientMessageId: randomUUID() })).rejects.toBeTruthy();
    expect((await g.conversations.readWithMembers(withSuper.id, superId)).conversation.id).toBe(withSuper.id);
  });
});
