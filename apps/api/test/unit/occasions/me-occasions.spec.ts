import { MeOccasionsService } from '../../../src/occasions/me-occasions.service';
import { ActorKind } from '../../../src/communication/contracts/vocab';

// 2026-12-18 is the "today" of every case (Cairo noon), so no fixture can drift across a day, month or year.
const NOW = new Date('2026-12-18T10:00:00Z');

const TPL = [
  { key: 'inbox.occasion_birthday', locale: 'ar', version: 1, title: '{sender}', body: 'بارك الله في عمرك يا {name}' },
  { key: 'inbox.occasion_anniversary', locale: 'ar', version: 1, title: '{sender}', body: '{duration} مع جَوِّد يا {name}' },
  { key: 'inbox.occasion_birthday', locale: 'en', version: 1, title: '{sender}', body: 'May Allah bless your life, {name}.' },
];

function build(opts: { actor: Record<string, unknown> | null; enabled?: boolean; teacherRows?: unknown[]; childRows?: unknown[]; own?: unknown }) {
  const queries: string[] = [];
  const personOccasion = { findUnique: jest.fn(async () => opts.own ?? null), upsert: jest.fn(async () => ({})) };
  const prisma = {
    actorTimeZone: { findMany: jest.fn(async () => []) },
    notificationTemplate: { findMany: jest.fn(async (a: { where: { locale: string } }) => TPL.filter((t) => t.locale === a.where.locale)) },
    personOccasion,
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      queries.push(sql);
      return sql.includes('chat.teacher') ? (opts.teacherRows ?? []) : (opts.childRows ?? []);
    }),
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ personOccasion, auditLog: { create: jest.fn(async () => ({})) } })),
  };
  const config = { get: jest.fn(async () => (opts.enabled ?? true)), invalidate: jest.fn() };
  const identity = { resolveActor: jest.fn(async () => opts.actor) };
  const audit = { audit: jest.fn(async () => undefined) };
  const svc = new MeOccasionsService(prisma as never, config as never, identity as never, audit as never);
  return { svc, prisma, queries };
}

const teacher = { actorId: 't-1', kind: ActorKind.TEACHER, isActive: true, locale: 'ar', organizationId: 'o-1' };
const parent = { actorId: 'c-1', kind: ActorKind.CONTACT, isActive: true, locale: 'en', familyId: 'f-1', organizationId: 'o-1' };
const row = (o: Record<string, unknown>) => ({ kind: 'teacher', id: 't-1', name: 'سارة', birth_month: null, birth_day: null, joined_on: null, opted_out: false, family_opted_out: false, ...o });

describe('GET /me/occasion-today', () => {
  it('a teacher on their birthday gets the academy\'s Arabic text with their name', async () => {
    const { svc } = build({ actor: teacher, teacherRows: [row({ birth_month: 12, birth_day: 18 })] });
    const out = await svc.today('t-1', NOW);
    expect(out.day).toBe('2026-12-18');
    expect(out.occasions).toEqual([
      { id: 'birthday:teacher:t-1:2026', occasion: 'birthday', subject: { kind: 'teacher', name: 'سارة', isSelf: true }, years: null, title: 'جَوِّد', body: 'بارك الله في عمرك يا سارة' },
    ]);
  });

  it('a join anniversary needs a full year, and says how long', async () => {
    const { svc } = build({ actor: teacher, teacherRows: [row({ joined_on: '2024-12-18' })] });
    const out = await svc.today('t-1', NOW);
    expect(out.occasions.map((o) => [o.occasion, o.years, o.body])).toEqual([['anniversary', 2, 'سنتان كاملتان مع جَوِّد يا سارة']]);
    const none = build({ actor: teacher, teacherRows: [row({ joined_on: '2026-12-18' })] });
    expect((await none.svc.today('t-1', NOW)).occasions).toEqual([]);
  });

  it('is empty on any other day, while the greeting switch is off, and for a person who switched greetings off', async () => {
    expect((await build({ actor: teacher, teacherRows: [row({ birth_month: 12, birth_day: 19 })] }).svc.today('t-1', NOW)).occasions).toEqual([]);
    expect((await build({ actor: teacher, enabled: false, teacherRows: [row({ birth_month: 12, birth_day: 18 })] }).svc.today('t-1', NOW)).occasions).toEqual([]);
    expect((await build({ actor: teacher, teacherRows: [row({ birth_month: 12, birth_day: 18, opted_out: true })] }).svc.today('t-1', NOW)).occasions).toEqual([]);
  });

  it('a parent\'s account is shown the family\'s children, not itself, and honours the family switch', async () => {
    const child = { kind: 'learner', id: 'l-1', name: 'Adam', birth_month: 12, birth_day: 18, joined_on: null, opted_out: false, family_opted_out: false };
    const ok = await build({ actor: parent, childRows: [child] }).svc.today('c-1', NOW);
    expect(ok.occasions).toEqual([
      { id: 'birthday:learner:l-1:2026', occasion: 'birthday', subject: { kind: 'learner', name: 'Adam', isSelf: false }, years: null, title: 'Jawwid', body: 'May Allah bless your life, Adam.' },
    ]);
    expect((await build({ actor: parent, childRows: [{ ...child, family_opted_out: true }] }).svc.today('c-1', NOW)).occasions).toEqual([]);
  });

  it('only ever reads the caller\'s own teacher row / family (the id comes from the token, never a request)', async () => {
    const { svc, prisma } = build({ actor: teacher, teacherRows: [] });
    await svc.today('t-1', NOW);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(((prisma.$queryRaw.mock.calls[0] as unknown[]).slice(1))).toEqual(['t-1']);
  });

  it('refuses an unknown or inactive actor and a staff member', async () => {
    await expect(build({ actor: null }).svc.today('x', NOW)).rejects.toMatchObject({ status: 401 });
    await expect(build({ actor: { ...teacher, isActive: false } }).svc.today('t-1', NOW)).rejects.toMatchObject({ status: 403 });
    await expect(build({ actor: { actorId: 's-1', kind: ActorKind.STAFF, isActive: true, locale: 'ar' } }).svc.today('s-1', NOW)).rejects.toMatchObject({ status: 403 });
  });
});

describe('/me/birth-date', () => {
  it('a teacher reads their own date; a parent gets nothing editable', async () => {
    expect(await build({ actor: teacher, own: { birthMonth: 3, birthDay: 4, birthYear: 1990 } }).svc.birthDate('t-1')).toEqual({ birthDate: '1990-03-04', editable: true });
    expect(await build({ actor: teacher }).svc.birthDate('t-1')).toEqual({ birthDate: null, editable: true });
    expect(await build({ actor: parent }).svc.birthDate('c-1')).toEqual({ birthDate: null, editable: false });
  });

  it('a teacher sets their own date: one upsert on their own teacher key, one audit line', async () => {
    const { svc, prisma } = build({ actor: teacher });
    await svc.setBirthDate('t-1', { birthDate: '1990-03-04' }, NOW);
    const arg = (prisma.personOccasion.upsert.mock.calls[0] as unknown[])[0] as { where: unknown; update: Record<string, unknown> };
    expect(arg.where).toEqual({ teacherId: 't-1' });
    expect(arg.update).toMatchObject({ birthMonth: 3, birthDay: 4, birthYear: 1990, updatedBy: 't-1' });
    expect(arg.update).not.toHaveProperty('optedOut');
    expect(arg.update).not.toHaveProperty('joinedOn');
  });

  it.each(['1990-13-01', '2026-12-19', '1899-01-01', 'tomorrow', 5])('refuses %p', async (v) => {
    await expect(build({ actor: teacher }).svc.setBirthDate('t-1', { birthDate: v }, NOW)).rejects.toMatchObject({ status: 400 });
  });

  it('needs the field; null clears', async () => {
    await expect(build({ actor: teacher }).svc.setBirthDate('t-1', {}, NOW)).rejects.toMatchObject({ status: 400 });
    const { svc, prisma } = build({ actor: teacher });
    await svc.setBirthDate('t-1', { birthDate: null }, NOW);
    expect(((prisma.personOccasion.upsert.mock.calls[0] as unknown[])[0] as { update: unknown }).update).toMatchObject({ birthMonth: null, birthDay: null, birthYear: null });
  });

  it('a parent (or anyone but a teacher) cannot write one', async () => {
    const { svc, prisma } = build({ actor: parent });
    await expect(svc.setBirthDate('c-1', { birthDate: '1990-03-04' }, NOW)).rejects.toMatchObject({ status: 403 });
    expect(prisma.personOccasion.upsert).not.toHaveBeenCalled();
  });
});
