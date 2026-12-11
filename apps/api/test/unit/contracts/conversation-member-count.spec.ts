/**
 * DEC-25: a conversation row tells a client how many LIVE members it has (`memberCount`), so the client can show a
 * sender's name only above two. The field is additive: absent whenever the members were not loaded.
 */
import { toConversationDto, type ResolvedMember } from '@communication/contracts/dto';

const conv = {
  id: 'c1', type: 'direct', familyId: null, learnerId: null, title: null, organizationId: 'o1',
  lastSeq: BigInt(0), lastActivityAt: new Date('2026-12-10T10:00:00Z'), archivedAt: null,
  teacherRequiresApproval: false, parentRequiresApproval: false, learner: null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
} as any;
const member = (id: string, kind = 'staff'): ResolvedMember => ({
  actorId: id, actorKind: kind, memberRole: 'member', isSilent: false, displayName: id, canOpenDirect: false,
});

describe('DEC-25: memberCount on a conversation row', () => {
  it('counts the live members it is given: two for a private chat, more for a group', () => {
    expect(toConversationDto(conv, [member('a'), member('b', 'teacher')]).memberCount).toBe(2);
    expect(toConversationDto(conv, [member('a'), member('b'), member('c', 'contact')]).memberCount).toBe(3);
  });

  it('is absent when members were not loaded (never zero)', () => {
    expect(toConversationDto(conv).memberCount).toBeUndefined();
    expect('memberCount' in toConversationDto(conv)).toBe(false);
  });
});
