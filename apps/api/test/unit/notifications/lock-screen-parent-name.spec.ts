/** PD-104: who may see a parent's name on a locked call card, and the exact line. */
import { parentCallerLine, recipientSeesParentNames } from '@communication/notifications/lock-screen-names';

const prismaWith = (row: { role: string; isActive?: boolean } | null) =>
  ({ staff: { findUnique: jest.fn().mockResolvedValue(row) } }) as never;

describe('recipientSeesParentNames', () => {
  it.each([
    ['super_admin', true],
    ['manager', true],
    ['admin', false],
    ['coverage', false],
    ['finance', false],
    ['technical', false],
    ['academic', false],
  ])('staff role %s -> %s', async (role, expected) => {
    expect(await recipientSeesParentNames(prismaWith({ role, isActive: true }), 'x')).toBe(expected);
  });

  it('a parent or a teacher (no staff row) -> false', async () => {
    expect(await recipientSeesParentNames(prismaWith(null), 'x')).toBe(false);
  });

  it('a deactivated manager -> false', async () => {
    expect(await recipientSeesParentNames(prismaWith({ role: 'manager', isActive: false }), 'x')).toBe(false);
  });
});

describe('parentCallerLine', () => {
  it('is «ولي أمر <name>» with the name only', () => {
    expect(parentCallerLine('  Mona   Test ')).toBe('ولي أمر Mona Test');
  });
  it('is null for a blank or missing name', () => {
    expect(parentCallerLine('   ')).toBeNull();
    expect(parentCallerLine(null)).toBeNull();
  });
  it('is bounded', () => {
    expect(parentCallerLine('x'.repeat(500))!.length).toBeLessThanOrEqual('ولي أمر '.length + 60);
  });
});
