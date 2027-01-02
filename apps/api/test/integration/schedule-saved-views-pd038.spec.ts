/**
 * PD-38: saved schedule filters ("saved views") on the server, per person, on the real schema.
 *
 *   A. make / list / rename / delete, in order, with the limits (name 40, 50 per person)
 *   B. the move-up of a browser's list: nothing lost, nothing doubled, idempotent, partial, the cap keeps the rest
 *   C. one person's views are that person's alone: a refused cross-person read, rename and delete; a parent or teacher has none
 *   D. the table itself: the cap holds under concurrent inserts, an owner never changes, RLS on with no grant to the request roles
 *
 * Synthetic people only. Its own rows, removed by id at the end.
 */
import { randomUUID } from 'node:crypto';
import { CommError } from '@platform/errors';
import { ScheduleViewsService } from '../../src/schedule-views/schedule-views.service';
import { buildGraph, seed, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const svc = new ScheduleViewsService(prisma, g.identity);
const q = <T>(sql: string, ...args: unknown[]) => prisma.$queryRawUnsafe<T[]>(sql, ...args);
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? `${e.code}:${e.status}` : `other:${(e as Error).message}`; }
};
const view = (name: string, extra: Record<string, unknown> = {}) => ({ name, view: 'day', lists: { categories: ['hourly'] }, scalars: {}, ...extra });

let s: Scenario;
let ana: string;
let ben: string;

beforeAll(async () => {
  await truncate(prisma);
  s = await seed(prisma);
  ana = await seedSuperAdmin(prisma, 'ana_sv');
  ben = s.otherAdminId;
});
beforeEach(async () => { await q(`delete from chat.schedule_saved_view`); });
afterAll(async () => { await q(`delete from chat.schedule_saved_view`); await prisma.$disconnect(); });

describe('A. make, list, rename, delete', () => {
  it('keeps what was saved, in the order it was saved, with the limits', async () => {
    const a = await svc.create(ana, view('First'));
    const b = await svc.create(ana, view('Second', { view: 'week', scalars: { timeFrom: '09:00' } }));
    expect(a.created).toBe(true);
    const mine = await svc.mine(ana);
    expect(mine.views.map((v) => v.name)).toEqual(['First', 'Second']);
    expect(mine.views[1]).toMatchObject({ view: 'week', scalars: { timeFrom: '09:00' }, lists: { categories: ['hourly'] } });
    expect(mine.limits).toEqual({ maxViews: 50, maxNameLength: 40 });
    const renamed = await svc.rename(ana, b.view.id, { name: 'Renamed' });
    expect(renamed.name).toBe('Renamed');
    await svc.remove(ana, a.view.id);
    expect((await svc.mine(ana)).views.map((v) => v.name)).toEqual(['Renamed']);
  });
  it('refuses a bad body, a 41st character and the 51st view', async () => {
    expect(await codeOf(svc.create(ana, view('x'.repeat(41))))).toBe('COMM.SCHEDULE_VIEW_INVALID:400');
    expect(await codeOf(svc.create(ana, view('ok', { view: 'year' })))).toBe('COMM.SCHEDULE_VIEW_INVALID:400');
    for (let i = 0; i < 50; i++) await svc.create(ana, view(`v${i}`));
    expect(await codeOf(svc.create(ana, view('one too many')))).toBe('COMM.SCHEDULE_VIEW_LIMIT:409');
    expect((await svc.mine(ana)).views).toHaveLength(50);
  });
  it('the same client key sent twice is one view', async () => {
    const one = await svc.create(ana, view('K', { clientKey: 'v-1' }));
    const two = await svc.create(ana, view('K', { clientKey: 'v-1' }));
    expect(two.created).toBe(false);
    expect(two.view.id).toBe(one.view.id);
    expect((await svc.mine(ana)).views).toHaveLength(1);
  });
});

describe('B. moving a browser\'s list up', () => {
  const browser = [
    { ...view('Hourly only'), clientKey: 'v-aaa' },
    { ...view('Week, ops', { view: 'week', lists: { supervisorIds: ['s1', 's2'], categories: [] } }), clientKey: 'v-bbb' },
    { ...view('Morning', { scalars: { timeFrom: '08:00', timeTo: '12:00' } }), clientKey: 'v-ccc' },
  ];
  it('brings every view, with its filters, and runs again without adding anything', async () => {
    const first = await svc.importViews(ana, { views: browser });
    expect(first.imported).toEqual(['v-aaa', 'v-bbb', 'v-ccc']);
    expect(first.existing).toEqual([]);
    expect(first.skipped).toEqual([]);
    expect(first.views.map((v) => v.name)).toEqual(['Hourly only', 'Week, ops', 'Morning']);
    expect(first.views[1]).toMatchObject({ view: 'week', lists: { supervisorIds: ['s1', 's2'] } });
    expect(first.views[2]!.scalars).toEqual({ timeFrom: '08:00', timeTo: '12:00' });
    const again = await svc.importViews(ana, { views: browser });
    expect(again.imported).toEqual([]);
    expect(again.existing).toEqual(['v-aaa', 'v-bbb', 'v-ccc']);
    expect((await svc.mine(ana)).views).toHaveLength(3);
  });
  it('a second browser of the same person with the same view (another key) adds no duplicate, and a new one is added', async () => {
    await svc.importViews(ana, { views: browser });
    const other = await svc.importViews(ana, { views: [{ ...view('Hourly only'), clientKey: 'v-zzz' }, { ...view('Only on browser two'), clientKey: 'v-yyy' }] });
    expect(other.existing).toEqual(['v-zzz']);
    expect(other.imported).toEqual(['v-yyy']);
    expect((await svc.mine(ana)).views.map((v) => v.name)).toEqual(['Hourly only', 'Week, ops', 'Morning', 'Only on browser two']);
  });
  it('a view the server already has (made there) is kept and the browser copy is reported as existing', async () => {
    await svc.create(ana, view('Hourly only'));
    const r = await svc.importViews(ana, { views: [browser[0]] });
    expect(r.existing).toEqual(['v-aaa']);
    expect(r.views).toHaveLength(1);
  });
  it('one bad view is named and the rest still arrive', async () => {
    const r = await svc.importViews(ana, { views: [browser[0], { ...view('bad', { view: 'year' }), clientKey: 'v-bad' }, browser[2]] });
    expect(r.imported).toEqual(['v-aaa', 'v-ccc']);
    expect(r.skipped).toEqual([{ clientKey: 'v-bad', reason: 'invalid' }]);
  });
  it('past the cap the rest are reported as `limit` so the browser keeps them', async () => {
    for (let i = 0; i < 49; i++) await svc.create(ana, view(`v${i}`));
    const r = await svc.importViews(ana, { views: browser });
    expect(r.imported).toEqual(['v-aaa']);
    expect(r.skipped).toEqual([{ clientKey: 'v-bbb', reason: 'limit' }, { clientKey: 'v-ccc', reason: 'limit' }]);
    expect((await svc.mine(ana)).views).toHaveLength(50);
  });
  it('two moves at once (two tabs) add each view once', async () => {
    await Promise.all([svc.importViews(ana, { views: browser }), svc.importViews(ana, { views: browser })]);
    expect((await svc.mine(ana)).views).toHaveLength(3);
  });
});

describe('C. whose they are', () => {
  it('another person\'s list is not visible, and their id can be neither read back, renamed nor deleted', async () => {
    const mineView = (await svc.create(ana, view('Ana only'))).view;
    await svc.create(ben, view('Ben only'));
    expect((await svc.mine(ben)).views.map((v) => v.name)).toEqual(['Ben only']);
    expect((await svc.mine(ana)).views.map((v) => v.name)).toEqual(['Ana only']);
    expect(await codeOf(svc.rename(ben, mineView.id, { name: 'stolen' }))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect(await codeOf(svc.remove(ben, mineView.id))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect(await codeOf(svc.remove(ben, randomUUID()))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect(await codeOf(svc.remove(ben, 'not-a-uuid'))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect((await svc.mine(ana)).views).toEqual([expect.objectContaining({ id: mineView.id, name: 'Ana only' })]);
  });
  it('an import lands on the caller only', async () => {
    await svc.importViews(ben, { views: [{ ...view('Mine'), clientKey: 'v-1' }] });
    expect((await svc.mine(ana)).views).toEqual([]);
  });
  it('a parent and a teacher have none', async () => {
    expect(await codeOf(svc.mine(s.parentId))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect(await codeOf(svc.create(s.teacherId, view('x')))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
    expect(await codeOf(svc.importViews(s.teacherId, { views: [] }))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404');
  });
  it('a deactivated staff member has none', async () => {
    await q(`update chat.staff set is_active = false, left_at = now() where id = $1::uuid`, ben);
    try { expect(await codeOf(svc.mine(ben))).toBe('COMM.SCHEDULE_VIEW_NOT_FOUND:404'); }
    finally { await q(`update chat.staff set is_active = true, left_at = null where id = $1::uuid`, ben); }
  });
  it('views go with the person', async () => {
    const tmp = randomUUID();
    await q(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'tmp_sv', 'admin', true)`, tmp);
    await svc.create(tmp, view('gone soon'));
    await q(`delete from chat.staff where id = $1::uuid`, tmp);
    expect(await q(`select 1 from chat.schedule_saved_view where staff_id = $1::uuid`, tmp)).toHaveLength(0);
  });
});

describe('D. the table', () => {
  it('holds the cap even for direct inserts that race', async () => {
    const ins = (i: number) => q(`insert into chat.schedule_saved_view (staff_id, name, view) values ($1::uuid, $2, 'day')`, ana, `r${i}`);
    const results = await Promise.allSettled(Array.from({ length: 60 }, (_, i) => ins(i)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(50);
    expect((await q<{ n: bigint }>(`select count(*) n from chat.schedule_saved_view where staff_id = $1::uuid`, ana))[0]!.n).toBe(50n);
  });
  it('an owner never changes', async () => {
    const v = (await svc.create(ana, view('mine'))).view;
    await expect(q(`update chat.schedule_saved_view set staff_id = $2::uuid where id = $1::uuid`, v.id, ben)).rejects.toThrow(/owner never changes/);
  });
  it('row-level security is on and no request role can reach it', async () => {
    const [t] = await q<{ rls: boolean }>(`select relrowsecurity rls from pg_class where oid = 'chat.schedule_saved_view'::regclass`);
    expect(t!.rls).toBe(true);
    const grants = await q<{ grantee: string }>(`select grantee from information_schema.role_table_grants where table_schema = 'chat' and table_name = 'schedule_saved_view' and grantee in ('chat_app', 'anon', 'authenticated', 'PUBLIC')`);
    expect(grants).toEqual([]);
    expect(await q(`select 1 from pg_policies where schemaname = 'chat' and tablename = 'schedule_saved_view'`)).toEqual([]);
  });
});
