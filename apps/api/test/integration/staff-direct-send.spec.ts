/**
 * A supervisor's private chat with a teacher SENDS both ways (2026-12-05) -- staff-to-staff directs are not part of the
 * MVP and cannot be opened at all (use internal notes) -- and nobody speaks into a private chat they are not
 * a party to. Members write in their own names; a chat between two other people is
 * read by the owner and never written by them.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);
const g = buildGraph();
let s: Scenario;
let colleagueId: string;

const send = (senderId: string, conversationId: string, body: string) =>
  g.messages.send({ conversationId, senderId, body, clientMessageId: randomUUID() });
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}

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
  colleagueId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'staff_colleague', 'admin', true)`, colleagueId);
});

describe('the members write, as themselves', () => {
  it('staff to a teacher: both directions send', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    expect((await send(s.ownerId, direct.id, 'about the lesson')).authorId).toBe(s.ownerId);
    expect((await send(s.teacherId, direct.id, 'understood')).authorId).toBe(s.teacherId);
  });
});

describe('a private chat between two OTHER people', () => {
  it('a third staff member who is not a party cannot write into it, and nothing is stored', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.teacherId);
    const before = await g.prisma.message.count({ where: { conversationId: direct.id } });
    // Refused (out of scope for someone with no part in it; "not a member" for an observer who can read it).
    expect([CommErrorCode.NOT_CONVERSATION_MEMBER, CommErrorCode.STAFF_OUT_OF_SCOPE]).toContain(await refusal(send(colleagueId, direct.id, 'speaking into your chat')));
    expect(await g.prisma.message.count({ where: { conversationId: direct.id } })).toBe(before);
  });
});
