/**
 * DEC-25 (owner, 2026-12-10): a shift handover or a live supervisor cover gives the substitute the primary's PRIVATE CHATS
 * WITH TEACHERS. DEC-20 stands for everything else: a direct with no family is answered by its members alone -- a
 * staff-to-staff chat has no such exception, and nobody else (manager, super admin) writes into a teacher chat.
 *
 * The basis is read from the database on every send, so "loses it the moment it ends" is the database's answer
 * (chat.handover_primary needs ended_at is null); proved end to end in private-substitute.spec.ts.
 */
import { CommErrorCode } from '@platform/errors';
import { StaffAccessBasis } from '@platform/staff-scope';
import { admin, authzWithScope, conversation, manager } from '../../support/fixtures';

const NOW = new Date('2026-12-10T10:00:00Z');
const customer = { visibility: 'customer' };
const teacherChat = () => conversation({ familyId: null });
const kinds = { teacherChat: ['staff', 'teacher'], staffChat: ['staff', 'staff'] };

describe('DEC-25: who may write in a private chat with a teacher that is not hers', () => {
  it.each([
    ['a substitute holding a handover', StaffAccessBasis.HANDOVER, 'owner'],
    ['a backup under a live cover', StaffAccessBasis.BACKUP, 'coverage'],
  ] as const)('%s may send, as herself', async (_who, basis, mode) => {
    const sub = admin('sub-1', 'coverage');
    const d = await authzWithScope({ 'sub-1': basis }).canSend(sub, teacherChat(), null, customer, NOW, null, kinds.teacherChat);
    expect(d.allowed).toBe(true);
    if (d.allowed) expect(d.onBehalfMode).toBe(mode);
  });

  it.each([
    ['a department manager', manager('m-1'), StaffAccessBasis.MANAGER],
    ['the super admin', admin('sa-1'), StaffAccessBasis.SUPER_ADMIN],
    ['a staff member with no basis (the handover ended)', admin('sub-1', 'coverage'), null],
  ] as const)('%s may NOT (DEC-20 stands for them)', async (_who, actor, basis) => {
    const scope = basis ? { [actor.actorId]: basis } : {};
    const d = await authzWithScope(scope).canSend(actor, teacherChat(), null, customer, NOW, null, kinds.teacherChat);
    expect(d.allowed).toBe(false);
  });

  it.each([StaffAccessBasis.HANDOVER, StaffAccessBasis.BACKUP])(
    'a staff-to-staff private chat is NOT opened by %s: no teacher in it, no exception',
    async (basis) => {
      const sub = admin('sub-1', 'coverage');
      const d = await authzWithScope({ 'sub-1': basis }).canSend(sub, teacherChat(), null, customer, NOW, null, kinds.staffChat);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.NOT_CONVERSATION_MEMBER);
    },
  );

  it.each([StaffAccessBasis.HANDOVER, StaffAccessBasis.BACKUP])('%s: an internal note in a teacher chat is refused (she answers the teacher)', async (basis) => {
    const sub = admin('sub-1', 'coverage');
    const d = await authzWithScope({ 'sub-1': basis }).canSend(sub, teacherChat(), null, { visibility: 'internal' }, NOW, null, kinds.teacherChat);
    expect(d.allowed).toBe(false);
  });

  it('with no member kinds supplied (an older caller) it stays closed', async () => {
    const sub = admin('sub-1', 'coverage');
    const d = await authzWithScope({ 'sub-1': StaffAccessBasis.HANDOVER }).canSend(sub, teacherChat(), null, customer, NOW);
    expect(d.allowed).toBe(false);
  });
});

describe('DEC-25: the composer the screen offers matches the send', () => {
  it('staffMayWrite: a substitute holding a handover, in a teacher chat, may; in a staff chat, may not', async () => {
    const sub = admin('sub-1', 'coverage');
    const authz = authzWithScope({ 'sub-1': StaffAccessBasis.HANDOVER });
    expect(await authz.staffMayWrite(sub, teacherChat(), false, NOW, kinds.teacherChat)).toBe(true);
    expect(await authz.staffMayWrite(sub, teacherChat(), false, NOW, kinds.staffChat)).toBe(false);
    expect(await authz.staffMayWrite(sub, teacherChat(), false, NOW)).toBe(false);
  });

  it('staffMayWrite: a manager or the super admin never writes in a teacher chat', async () => {
    const m = manager('m-1');
    expect(await authzWithScope({ 'm-1': StaffAccessBasis.MANAGER }).staffMayWrite(m, teacherChat(), false, NOW, kinds.teacherChat)).toBe(false);
    const sa = admin('sa-1');
    expect(await authzWithScope({ 'sa-1': StaffAccessBasis.SUPER_ADMIN }).staffMayWrite(sa, teacherChat(), false, NOW, kinds.teacherChat)).toBe(false);
  });

  it('staffMayWrite: a member always may', async () => {
    expect(await authzWithScope().staffMayWrite(admin('a-1'), teacherChat(), true, NOW, kinds.teacherChat)).toBe(true);
  });
});
