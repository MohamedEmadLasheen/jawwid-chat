/**
 * Owner, 2026-12-22: it must be clear WHO reacted, as in WhatsApp. Every reaction carries the reactor's name.
 */
import { randomUUID } from 'node:crypto';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let groupId: string;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
});

describe('reactions name their author', () => {
  it('staff and parent see the name of each person who reacted', async () => {
    const m = await g.messages.send({ conversationId: groupId, senderId: s.ownerId, body: 'hello', clientMessageId: randomUUID() });
    await g.messages.react(m.id, s.ownerId, '❤️');
    await g.messages.react(m.id, s.parentId, '👍');
    const ownerName = (await g.prisma.staff.findUnique({ where: { id: s.ownerId } }))!.name;
    const parentName = (await g.prisma.contact.findUnique({ where: { id: s.parentId } }))!.name;
    for (const viewer of [s.ownerId, s.parentId]) {
      const seen = (await g.messages.list({ conversationId: groupId, actorId: viewer })).messages.find((x) => x.id === m.id)!;
      const byEmoji = Object.fromEntries(seen.reactions.map((r) => [r.emoji, r.actorName]));
      expect(byEmoji).toEqual({ '❤️': ownerName, '👍': parentName });
    }
  });
});
