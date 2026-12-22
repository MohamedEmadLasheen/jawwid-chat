import { archiveKindOf, IDLE_DAYS, mayDeleteArchived } from '../../../src/communication/conversations/conversation-archive';

const now = new Date('2026-12-21T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe('archiveKindOf', () => {
  it('fewer than two live members is dead, whatever the activity', () => {
    expect(archiveKindOf({ liveMembers: 1, closed: false, lastActivityAt: now, now })).toBe('dead');
    expect(archiveKindOf({ liveMembers: 0, closed: false, lastActivityAt: daysAgo(90), now })).toBe('dead');
  });
  it('a closed conversation is dead', () => {
    expect(archiveKindOf({ liveMembers: 3, closed: true, lastActivityAt: now, now })).toBe('dead');
  });
  it('two live members and quiet for more than the idle window is idle; at the window or less is active', () => {
    expect(archiveKindOf({ liveMembers: 2, closed: false, lastActivityAt: daysAgo(IDLE_DAYS + 1), now })).toBe('idle');
    expect(archiveKindOf({ liveMembers: 2, closed: false, lastActivityAt: daysAgo(IDLE_DAYS), now })).toBeNull();
    expect(archiveKindOf({ liveMembers: 2, closed: false, lastActivityAt: daysAgo(1), now })).toBeNull();
  });
  it('dead wins over idle', () => {
    expect(archiveKindOf({ liveMembers: 1, closed: false, lastActivityAt: daysAgo(100), now })).toBe('dead');
  });
});

describe('a group whose parents are all gone', () => {
  const base = { liveMembers: 3, closed: false, lastActivityAt: now, now, group: true };
  it('is dead although the teacher and the supervisor are live', () => {
    expect(archiveKindOf({ ...base, seatedParents: 1, liveParents: 0 })).toBe('dead');
  });
  it('is alive while one parent is live, or when no parent was ever seated, or for a private chat', () => {
    expect(archiveKindOf({ ...base, seatedParents: 2, liveParents: 1 })).toBeNull();
    expect(archiveKindOf({ ...base, seatedParents: 0, liveParents: 0 })).toBeNull();
    expect(archiveKindOf({ ...base, group: false, seatedParents: 1, liveParents: 0 })).toBeNull();
  });
  it('a package lock is not an input: a locked group with a live parent is alive, and idle only after the window', () => {
    expect(archiveKindOf({ ...base, seatedParents: 1, liveParents: 1 })).toBeNull();
    expect(archiveKindOf({ ...base, seatedParents: 1, liveParents: 1, lastActivityAt: daysAgo(31) })).toBe('idle');
  });
});

describe('mayDeleteArchived', () => {
  it('only the super admin and managers', () => {
    expect(mayDeleteArchived('super_admin')).toBe(true);
    expect(mayDeleteArchived('manager')).toBe(true);
    for (const r of ['admin', 'coverage', 'finance', 'technical', 'academic', 'specialist', null, undefined]) expect(mayDeleteArchived(r)).toBe(false);
  });
});
