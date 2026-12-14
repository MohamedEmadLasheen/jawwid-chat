/**
 * Supervisor scope clamp (owner 2026-12-14): the resolver's decision of WHO is clamped, with a stubbed database.
 * The behaviour of the clamp over the real schema is test/integration/announcements-supervisor.spec.ts.
 */
import { StoryAudienceResolver } from '@communication/stories/story-audience.resolver';
import { admin, parent, teacher } from '../../support/fixtures';

type Row = Record<string, unknown>;
function resolverWith(answers: { supervises: boolean; families: string[] }) {
  const calls: string[] = [];
  const prisma = {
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
