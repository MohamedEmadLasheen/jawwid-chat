import { AvatarSyncService } from '../../../src/avatars/avatar-sync.service';
import { generatedKey, specFor } from '../../../src/avatars/avatar-subjects';

/** A small in-memory database: just the tables the sync reads and the columns it writes. */
function world() {
  const db = {
    staff: [{ id: 's1', name: 'سلمى', isOfficialAcademy: false, avatarObjectKey: null as string | null }],
    teacher: [{ id: 't1', name: 'هادي', avatarObjectKey: null as string | null }],
    contact: [{ id: 'p1', name: 'سامي', avatarObjectKey: 'avatars/contact/p1/11111111-1111-4111-8111-111111111111' as string | null }],
    learner: [{ id: 'l1', name: 'يوسف هادي', avatarObjectKey: 'avatars/learner/l1/22222222-2222-4222-8222-222222222222' as string | null }],
    conversation: [
      { id: 'c1', type: 'family_group', title: null as string | null, learnerId: 'l1' as string | null, avatarObjectKey: null as string | null },
      { id: 'c2', type: 'student_group', title: null, learnerId: null, avatarObjectKey: 'avatars/conversation/c2/33333333-3333-4333-8333-333333333333' as string | null }, // manager-set
      { id: 'c3', type: 'official', title: 'Jawwid', learnerId: null, avatarObjectKey: null },
    ],
    links: [] as Array<{ conversationId: string; learnerId: string }>,
    supervision: [{ learnerId: 'l1', supervisorId: 's1' }],
    colours: [{ staff_id: 's1', color_key: 'sky' }],
  };
  const blobs = new Map<string, Buffer>();
  const deleted: string[] = [];
  const pick = (rows: any[], where?: any) => rows.filter((r) => !where?.id?.in || where.id.in.includes(r.id));
  const model = (rows: any[]) => ({
    findMany: async ({ where }: any = {}) => pick(rows, where).filter((r) => !where?.type?.not || r.type !== where.type.not).filter((r) => !where?.avatarObjectKey?.not === undefined || true).filter((r) => !(where?.avatarObjectKey && 'not' in where.avatarObjectKey) || r.avatarObjectKey !== null),
    update: async ({ where, data }: any) => Object.assign(rows.find((r) => r.id === where.id)!, data),
  });
  const prisma: any = {
    staff: model(db.staff), teacher: model(db.teacher), contact: model(db.contact), learner: model(db.learner), conversation: model(db.conversation),
    conversationLearner: { findMany: async () => db.links },
    learnerSupervision: { findMany: async () => db.supervision },
    $queryRaw: async () => db.colours,
    $executeRaw: async (_s: TemplateStringsArray, key: string, id: string) => { db.staff.find((s) => s.id === id)!.avatarObjectKey = key; },
  };
  const storage: any = { put: async (k: string, _m: string, b: Buffer) => void blobs.set(k, b), delete: async (k: string) => void deleted.push(k) };
  return { db, blobs, deleted, svc: new AvatarSyncService(prisma, storage) };
}

describe('generated avatars: sync', () => {
  it('a dry run counts and writes nothing', async () => {
    const w = world();
    const r = await w.svc.sync({}, false);
    expect(r.toWrite.length).toBeGreaterThan(0);
    expect(r.written).toBe(0);
    expect(w.blobs.size).toBe(0);
    expect(w.db.staff[0]!.avatarObjectKey).toBeNull();
    expect(w.db.learner[0]!.avatarObjectKey).not.toBeNull();
  });

  it('--apply gives everyone a generated picture, replaces a real photo, drops learner photos, and is idempotent', async () => {
    const w = world();
    const r = await w.svc.sync({}, true);
    expect(r.failed).toBe(0);
    expect(w.db.staff[0]!.avatarObjectKey).toBe(generatedKey('staff', 's1', specFor({ kind: 'staff', id: 's1', name: 'سلمى', isOfficialAcademy: false, colourKey: 'sky' })));
    expect(w.db.contact[0]!.avatarObjectKey).toMatch(/^avatars\/contact\/p1\//);
    expect(w.deleted).toContain('avatars/contact/p1/11111111-1111-4111-8111-111111111111'); // the real photo is gone
    expect(w.db.learner[0]!.avatarObjectKey).toBeNull();
    expect(w.db.conversation[0]!.avatarObjectKey).toMatch(/^avatars\/conversation\/c1\//);
    expect([...w.blobs.values()].every((b) => b.subarray(1, 4).toString() === 'PNG')).toBe(true);

    const again = await w.svc.sync({}, true);
    expect(again.toWrite).toHaveLength(0);
  });

  it('never overwrites a custom group picture set by management', async () => {
    const w = world();
    const r = await w.svc.sync({}, true);
    expect(r.customGroups).toBe(1);
    expect(w.db.conversation[1]!.avatarObjectKey).toBe('avatars/conversation/c2/33333333-3333-4333-8333-333333333333');
  });

  it('a group of several children gets the family emblem, which stays when a child is added', async () => {
    const w = world();
    w.db.conversation[0]!.learnerId = null;
    w.db.learner.push({ id: 'l2', name: 'ليلى', avatarObjectKey: null });
    w.db.links.push({ conversationId: 'c1', learnerId: 'l1' }, { conversationId: 'c1', learnerId: 'l2' });
    await w.svc.sync({}, true);
    const key = w.db.conversation[0]!.avatarObjectKey;
    expect(key).toBe(generatedKey('conversation', 'c1', { design: 'family', colour: '#1f6fb5' }));
    w.db.learner.push({ id: 'l3', name: 'نور', avatarObjectKey: null });
    w.db.links.push({ conversationId: 'c1', learnerId: 'l3' });
    expect((await w.svc.sync({}, true)).toWrite.filter((x) => x.kind === 'conversation')).toHaveLength(0);
    expect(w.db.conversation[0]!.avatarObjectKey).toBe(key);
  });

  it('a reset (the key cleared) draws the generated picture again', async () => {
    const w = world();
    w.db.conversation[1]!.avatarObjectKey = null;
    await w.svc.sync({ conversationIds: ['c2'] }, true);
    expect(w.db.conversation[1]!.avatarObjectKey).toMatch(/^avatars\/conversation\/c2\//);
  });

  it('regenerates on a name change, a colour change and a primary supervisor change', async () => {
    const w = world();
    await w.svc.sync({}, true);
    const staffKey = w.db.staff[0]!.avatarObjectKey;
    const groupKey = w.db.conversation[0]!.avatarObjectKey;

    w.db.staff[0]!.name = 'ريم'; // name
    expect((await w.svc.sync({}, true)).toWrite.map((x) => x.kind)).toEqual(['staff']);
    expect(w.db.staff[0]!.avatarObjectKey).not.toBe(staffKey);

    w.db.colours[0]!.color_key = 'purple'; // her colour: her avatar and all her groups
    const kinds = (await w.svc.sync({}, true)).toWrite.map((x) => x.kind).sort();
    expect(kinds).toEqual(['conversation', 'staff']);
    expect(w.db.conversation[0]!.avatarObjectKey).not.toBe(groupKey);

    const before = w.db.conversation[0]!.avatarObjectKey;
    w.db.supervision[0]!.supervisorId = 'nobody'; // primary supervisor changes: group falls back to teal
    await w.svc.sync({}, true);
    expect(w.db.conversation[0]!.avatarObjectKey).not.toBe(before);
  });
});
