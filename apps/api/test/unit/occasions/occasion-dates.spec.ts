import { occasionDatesOf, parseBirthDate, parseOccasionDates, writeOccasionDates } from '../../../src/occasions/occasion-dates';

const NOW = new Date('2026-12-17T10:00:00Z');

describe('the birth and joining dates a person form carries', () => {
  it('reads a full birth date as day, month and year', () => {
    expect(parseOccasionDates({ birthDate: '1990-02-28' }, NOW)).toEqual({ birth: { month: 2, day: 28, year: 1990 } });
  });
  it('leaves an unsent field alone, and clears one sent empty', () => {
    expect(parseOccasionDates({}, NOW)).toEqual({});
    expect(parseOccasionDates({ birthDate: null, joinedOn: '' }, NOW)).toEqual({ birth: null, joinedOn: null });
  });
  it('reads a joining day', () => {
    expect(parseOccasionDates({ joinedOn: '2024-09-01' }, NOW)).toEqual({ joinedOn: '2024-09-01' });
  });
  it.each(['1990-13-01', '1990-02-30', '31/12/1990', '1899-12-31', '2026-12-18', 7])('refuses the birth date %p', (v) => {
    expect(() => parseBirthDate(v, '2026-12-17')).toThrow();
  });
  it('refuses a joining day in the future', () => {
    expect(() => parseOccasionDates({ joinedOn: '2026-12-18' }, NOW)).toThrow();
  });
  it('turns entered strings into dates to write, and nothing into nothing', () => {
    expect(occasionDatesOf({ birthDate: '2015-05-04', joinedOn: '2025-01-02' })).toEqual({ birth: { year: 2015, month: 5, day: 4 }, joinedOn: '2025-01-02' });
    expect(occasionDatesOf({ birthDate: null, joinedOn: null })).toEqual({});
  });
});

describe('writing the dates with a new or edited person', () => {
  const fakeTx = (before: unknown = null) => {
    const upsert = jest.fn(async () => ({}));
    const create = jest.fn(async (_a: unknown) => ({}));
    const tx = { personOccasion: { findUnique: jest.fn(async () => before), upsert }, auditLog: { create } };
    return { tx: tx as never, upsert, create };
  };
  const base = { organizationId: 'o-1', kind: 'contact' as const, id: 'c-1', actorId: 's-1', reason: 'entered' };

  it('writes nothing when no date was entered', async () => {
    const { tx, upsert, create } = fakeTx();
    await writeOccasionDates(tx, { ...base, dates: {} });
    expect(upsert).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('upserts on the person\'s own key, never touches the greeting opt-out, and leaves one audit line', async () => {
    const { tx, upsert, create } = fakeTx();
    await writeOccasionDates(tx, { ...base, dates: { birth: { month: 2, day: 28, year: 1990 }, joinedOn: '2024-09-01' } });
    const arg = (upsert.mock.calls[0] as unknown[])[0] as { where: unknown; update: Record<string, unknown>; create: Record<string, unknown> };
    expect(arg.where).toEqual({ contactId: 'c-1' });
    expect(arg.update).toMatchObject({ birthMonth: 2, birthDay: 28, birthYear: 1990, joinedSource: 'admin', updatedBy: 's-1' });
    expect(arg.update.joinedOn).toEqual(new Date('2024-09-01T00:00:00Z'));
    expect(arg.create).toMatchObject({ organizationId: 'o-1', contactId: 'c-1' });
    expect(arg.update).not.toHaveProperty('optedOut');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toMatchObject({ data: { action: 'occasion.person_updated', entity: 'occasion_contact', entityId: 'c-1' } });
  });

  it('clears only what was sent as null, and leaves the other date alone', async () => {
    const { tx, upsert } = fakeTx({ birthMonth: 2, birthDay: 28, birthYear: 1990, joinedOn: new Date('2024-09-01T00:00:00Z') });
    await writeOccasionDates(tx, { ...base, kind: 'staff', id: 's-2', dates: { joinedOn: null } });
    const arg = (upsert.mock.calls[0] as unknown[])[0] as { where: unknown; update: Record<string, unknown> };
    expect(arg.where).toEqual({ staffId: 's-2' });
    expect(arg.update).toMatchObject({ joinedOn: null });
    expect(arg.update).not.toHaveProperty('birthMonth');
  });
});
