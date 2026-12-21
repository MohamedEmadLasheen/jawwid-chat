/**
 * Generated avatars against the real schema: the key CHECKs accept the generated keys, a pass gives everyone a picture, a second
 * pass finds nothing, a custom group picture survives, and a reset brings the generated one back.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFsBlobStore } from '@communication/attachments/blob-store';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { AvatarSyncService } from '../../src/avatars/avatar-sync.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let root: string;
let sync: AvatarSyncService;
const originalRoot = process.env.STORAGE_LOCAL_ROOT;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
  if (originalRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
  else process.env.STORAGE_LOCAL_ROOT = originalRoot;
});
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'jawwid-avatar-sync-'));
  process.env.STORAGE_LOCAL_ROOT = root;
  sync = new AvatarSyncService(g.prisma, new SignedLocalObjectStorage());
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const keyOf = async (table: 'staff' | 'teacher' | 'contact' | 'conversation', id: string) =>
  (await g.prisma.$queryRawUnsafe<Array<{ k: string | null }>>(`select avatar_object_key as k from chat.${table} where id = '${id}'::uuid`))[0]!.k;

describe('generated avatars on the real schema', () => {
  it('a dry run writes nothing; --apply gives staff, teacher, parent and group a PNG; a second pass finds nothing', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    const dry = await sync.sync({}, false);
    expect(dry.toWrite.length).toBeGreaterThan(0);
    expect(await keyOf('staff', s.ownerId)).toBeNull();

    const done = await sync.sync({}, true);
    expect(done.failed).toBe(0);
    for (const [table, id] of [['staff', s.ownerId], ['teacher', s.teacherId], ['contact', s.parentId], ['conversation', group.id]] as const) {
      const key = (await keyOf(table, id))!;
      expect(key).toMatch(new RegExp(`^avatars/${table}/${id}/`));
      const blob = await new LocalFsBlobStore().get(key);
      expect(blob?.mimeType).toBe('image/png');
      expect(blob?.bytes.subarray(1, 4).toString()).toBe('PNG');
    }
    expect((await sync.sync({}, true)).toWrite).toHaveLength(0);
  });

  it('a supervisor colour change redraws her avatar and her groups; a custom group picture is left alone until reset', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    const sup = await g.prisma.learnerSupervision.findUnique({ where: { learnerId: s.learnerId } });
    expect(sup).not.toBeNull(); // the seed places the child with a supervisor
    const supervisorId = sup!.supervisorId;
    await sync.sync({}, true);
    const before = await keyOf('conversation', group.id);

    await g.prisma.$executeRawUnsafe(`insert into chat.staff_calendar_color (staff_id, organization_id, color_key, set_by) values ('${supervisorId}'::uuid, (select organization_id from chat.staff where id = '${supervisorId}'::uuid), 'purple', '${supervisorId}'::uuid)`);
    await sync.sync({}, true);
    expect(await keyOf('conversation', group.id)).not.toBe(before);

    const custom = `avatars/conversation/${group.id}/${randomUUID()}`;
    await g.prisma.conversation.update({ where: { id: group.id }, data: { avatarObjectKey: custom } });
    await g.prisma.$executeRawUnsafe(`update chat.staff_calendar_color set color_key = 'green' where staff_id = '${supervisorId}'::uuid`);
    const r = await sync.sync({}, true);
    expect(r.customGroups).toBe(1);
    expect(await keyOf('conversation', group.id)).toBe(custom);

    await g.prisma.conversation.update({ where: { id: group.id }, data: { avatarObjectKey: null } });
    await sync.sync({ conversationIds: [group.id] }, true);
    expect(await keyOf('conversation', group.id)).toMatch(/^avatars\/conversation\/.+\/[0-9a-f-]{36}$/);
  });
});
