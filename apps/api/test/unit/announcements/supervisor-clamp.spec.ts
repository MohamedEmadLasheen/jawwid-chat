/**
 * Supervisor scope clamp (owner 2026-12-14): the resolver's decision of WHO is clamped, with a stubbed database.
 * The behaviour of the clamp over the real schema is test/integration/announcements-supervisor.spec.ts.
 */
import { StoryAudienceResolver } from '@communication/stories/story-audience.resolver';
import { admin, parent, teacher } from '../../support/fixtures';

type Row = Record<string, unknown>;
function resolverWith(answers: { supervises: boolean; families: string[]; managerOf?: string | null }) {
  const calls: string[] = [];
  const prisma = {
    // The department this author manages (owner 2026-12-14): its kind decides the manager's reach.
    department: { findFirst: jest.fn(async () => (answers.managerOf ? { kind: answers.managerOf } : null)) },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      calls.push(sql);
      if (sql.includes('SELECT EXISTS')) return [{ ok: answers.supervises } as Row];
      return answers.families.map((id) => ({ id }) as Row);
    }),
  };
  return { resolver: new StoryAudienceResolver(prisma as never), calls };
}

describe('who is clamped to her own students\' families', () => {
  it('a staff author with learners is clamped to exactly her families', async () => {
    const { resolver } = resolverWith({ supervises: true, families: ['f1', 'f2'] });
    expect([...(await resolver.supervisorScopeOf(admin()))!].sort()).toEqual(['f1', 'f2']);
  });

  it('a staff author with no learners is NOT clamped (today\'s behaviour), unless the caller forces it; forced and empty means nobody', async () => {
    const { resolver } = resolverWith({ supervises: false, families: [] });
    expect(await resolver.supervisorScopeOf(admin())).toBeNull();
    expect([...(await resolver.supervisorScopeOf(admin(), true))!]).toEqual([]);
  });

  it('the super admin, a teacher and a parent are never clamped, and cost no query', async () => {
    const { resolver, calls } = resolverWith({ supervises: true, families: ['f1'] });
    expect(await resolver.supervisorScopeOf(admin('s-1', 'super_admin'), true)).toBeNull();
    expect(await resolver.supervisorScopeOf(teacher())).toBeNull();
    expect(await resolver.supervisorScopeOf(parent())).toBeNull();
    expect(calls).toEqual([]);
  });

  it('a clamped author\'s teacher audiences are refused before any recipient is read', async () => {
    const { resolver } = resolverWith({ supervises: true, families: ['f1'] });
    await expect(resolver.resolve(admin(), [{ kind: 'all_teachers' }])).rejects.toMatchObject({ code: 'COMM.STORY_AUDIENCE_INVALID' });
    await expect(resolver.resolve(admin(), [{ kind: 'segment', filter: { who: 'everyone' } }])).rejects.toMatchObject({ code: 'COMM.STORY_AUDIENCE_INVALID' });
  });
});

describe('the reach of a story author (owner 2026-12-14)', () => {
  it('the super admin, a teacher and a parent: org (unchanged); no query for them', async () => {
    const { resolver, calls } = resolverWith({ supervises: true, families: [] });
    for (const a of [admin('s-1', 'super_admin'), teacher(), parent()]) expect(await resolver.reachOf(a)).toBe('org');
    expect(calls).toEqual([]);
  });

  it('Operations / Teachers manager by department kind; other departments unchanged; supervisor; everyone else targeted only', async () => {
    expect(await resolverWith({ supervises: false, families: [], managerOf: 'operations' }).resolver.reachOf(admin('m-1', 'manager'))).toBe('operations');
    expect(await resolverWith({ supervises: false, families: [], managerOf: 'teachers' }).resolver.reachOf(admin('m-1', 'manager'))).toBe('teachers');
    expect(await resolverWith({ supervises: false, families: [], managerOf: 'sales' }).resolver.reachOf(admin('m-1', 'manager'))).toBe('org');
    expect(await resolverWith({ supervises: true, families: ['f1'] }).resolver.reachOf(admin())).toBe('supervisor');
    expect(await resolverWith({ supervises: false, families: [] }).resolver.reachOf(admin())).toBe('targeted');
    // a manager scope wins over a supervisor one
    expect(await resolverWith({ supervises: true, families: ['f1'], managerOf: 'operations' }).resolver.reachOf(admin('m-1', 'manager'))).toBe('operations');
  });

  it('a no-learner author\'s broadcast clauses are refused before any recipient is read; a manager\'s other-audience clauses too', async () => {
    const none = resolverWith({ supervises: false, families: [] }).resolver;
    for (const clause of [{ kind: 'all_families' }, { kind: 'all_teachers' }, { kind: 'segment', filter: { who: 'families' } }]) {
      await expect(none.resolve(admin(), [clause])).rejects.toMatchObject({ code: 'COMM.STORY_AUDIENCE_INVALID' });
    }
    const ops = resolverWith({ supervises: false, families: [], managerOf: 'operations' }).resolver;
    for (const clause of [{ kind: 'all_teachers' }, { kind: 'segment', filter: { who: 'teachers' } }, { kind: 'segment', filter: { who: 'everyone' } }]) {
      await expect(ops.resolve(admin('m-1', 'manager'), [clause])).rejects.toMatchObject({ code: 'COMM.STORY_AUDIENCE_INVALID' });
    }
    const tm = resolverWith({ supervises: false, families: [], managerOf: 'teachers' }).resolver;
    for (const clause of [{ kind: 'all_families' }, { kind: 'segment', filter: { who: 'families' } }, { kind: 'family', refId: 'x' }]) {
      await expect(tm.resolve(admin('m-1', 'manager'), [clause])).rejects.toMatchObject({ code: 'COMM.STORY_AUDIENCE_INVALID' });
    }
  });
});
