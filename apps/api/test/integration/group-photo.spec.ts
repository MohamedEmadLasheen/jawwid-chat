/**
 * A group's own photo, end to end against the real schema and the real controller (PD-71).
 *
 *   A. a supervisor sets it on a family group about ONE child and on a group about SEVERAL: it replaces the child's
 *      photo in the list and in the detail, the link serves the stored bytes, and removing it brings the child's back
 *   B. a parent is refused on every route, and nothing changes
 *   C. the database's own CHECK holds a group to its own key prefix
 *   D. a group that never had a photo (every group that exists today) behaves exactly as before: no backfill
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFsBlobStore } from '@communication/attachments/blob-store';
import { SignedLocalObjectStorage } from '@communication/attachments/object-storage';
import { ConversationController } from '@communication/api/conversation.controller';
import { MediaController } from '@communication/api/media.controller';
import { AvatarService } from '@communication/profile/avatar.service';
import { signAvatar } from '@communication/profile/avatar-urls';
import { PrismaAuditService } from '@platform/audit.service';
import { png } from '../support/images';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let root: string;
let media: MediaController;
let avatars: AvatarService;
let controller: ConversationController;
const originalRoot = process.env.STORAGE_LOCAL_ROOT;
const groupPhoto = png(256, 256);
const childPhoto = png(128, 128);

function fakeRes() {
  const state = { status: 0, body: Buffer.alloc(0) as Buffer };
  const res = {
    status(code: number) { state.status = code; return res; },
    setHeader() {},
    send(body?: string | Buffer) { state.body = Buffer.isBuffer(body) ? body : Buffer.from(body ?? ''); },
    write(chunk: Uint8Array) { state.body = Buffer.concat([state.body, Buffer.from(chunk)]); return true; },
    end() {},
  };
  return { res, state };
}

async function fetchAvatar(url: string) {
  const u = new URL(url, 'http://api.test');
  const r = fakeRes();
  await media.avatar(u.pathname.split('/').pop()!, u.searchParams.get('v')!, u.searchParams.get('a')!, u.searchParams.get('e')!, u.searchParams.get('s')!, { headers: {} }, r.res);
  return r.state;
}

/** The two-step flow through the real routes: upload grant, bytes into storage, commit. */
async function setGroupPhoto(actorId: string, conversationId: string, bytes = groupPhoto) {
  const grant = await controller.photoUpload(actorId, conversationId, { mimeType: 'image/png', byteSize: bytes.length });
  await new LocalFsBlobStore().put(grant.objectKey, 'image/png', bytes);
  const out = await controller.photoCommit(actorId, conversationId, { objectKey: grant.objectKey });
  return { objectKey: grant.objectKey, avatarUrl: out.avatarUrl };
}

const listPicture = async (actorId: string, id: string) =>
  ((await controller.list(actorId)) as { conversations: Array<{ id: string; avatarUrl: string | null }> }).conversations.find((c) => c.id === id)?.avatarUrl ?? null;
const detail = async (actorId: string, id: string) => (await controller.get(actorId, id)) as { avatarUrl: string | null; viewerMayChangePhoto?: boolean; hasOwnPhoto?: boolean };

async function childWithPhoto(): Promise<string> {
  const key = `avatars/learner/${s.learnerId}/${randomUUID()}`;
  await new LocalFsBlobStore().put(key, 'image/png', childPhoto);
  await g.prisma.learner.update({ where: { id: s.learnerId }, data: { avatarObjectKey: key } });
  return key;
}

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
  if (originalRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
  else process.env.STORAGE_LOCAL_ROOT = originalRoot;
});
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'jawwid-group-photo-'));
  process.env.STORAGE_LOCAL_ROOT = root;
  const storage = new SignedLocalObjectStorage();
  avatars = new AvatarService(g.prisma, g.conversations, storage, new PrismaAuditService());
  media = new MediaController(g.prisma, g.messages, storage, g.stories, avatars);
  controller = new ConversationController(g.conversations, g.messages, g.calls, g.authz, undefined, undefined, undefined, avatars);
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const family = (learnerIds: string[]) => g.conversations.createFamilyGroup(s.ownerId, { learnerIds, contactIds: [s.parentId], teacherIds: [s.teacherId] });

describe('A · management gives a group a custom picture, and takes it away again', () => {
  it('on a family group with ONE child: the group photo replaces the child photo; removing it brings the child photo back', async () => {
    const childKey = await childWithPhoto();
    const group = await family([s.learnerId]);
    const before = await detail(s.managerId, group.id);
    expect(before.avatarUrl).toContain(`/media/avatars/learner.${s.learnerId}.${group.id}`);
    expect(before.viewerMayChangePhoto).toBe(true);
    expect(before.hasOwnPhoto).toBe(false);

    const { objectKey, avatarUrl } = await setGroupPhoto(s.managerId, group.id);
    expect(objectKey).toMatch(new RegExp(`^avatars/conversation/${group.id}/[0-9a-f-]{36}$`));
    expect((await g.prisma.conversation.findUnique({ where: { id: group.id } }))?.avatarObjectKey).toBe(objectKey);
    const audit = await g.prisma.$queryRawUnsafe<Array<{ action: string }>>(`select action from chat.audit_log where entity = 'conversation' and entity_id = '${group.id}'::uuid`);
    expect(audit.map((a) => a.action)).toContain('group_photo.set');

    // The list, the detail and the member's own view all show the group's photo, not the child's.
    for (const viewer of [s.ownerId, s.parentId, s.teacherId]) {
      expect(await listPicture(viewer, group.id)).toContain(`/media/avatars/conversation.${group.id}.${group.id}`);
      expect((await detail(viewer, group.id)).avatarUrl).toContain(`conversation.${group.id}.${group.id}`);
    }
    expect((await detail(s.managerId, group.id)).hasOwnPhoto).toBe(true);
    const served = await fetchAvatar((await detail(s.parentId, group.id)).avatarUrl!);
    expect(served.status).toBe(200);
    expect(Buffer.compare(served.body, groupPhoto)).toBe(0);
    expect(avatarUrl).toContain(`conversation.${group.id}.${group.id}`);

    // Removing it: the object is gone and the child's photo is the picture again.
    await controller.photoRemove(s.managerId, group.id);
    expect((await g.prisma.conversation.findUnique({ where: { id: group.id } }))?.avatarObjectKey).toBeNull();
    const after = await g.prisma.$queryRawUnsafe<Array<{ action: string }>>(`select action from chat.audit_log where entity = 'conversation' and entity_id = '${group.id}'::uuid`);
    expect(after.map((a) => a.action)).toContain('group_photo.removed');
    expect(await listPicture(s.parentId, group.id)).toBe(signAvatar('learner', s.learnerId, group.id, s.parentId, childKey));
    expect((await detail(s.managerId, group.id)).hasOwnPhoto).toBe(false);
    expect((await fetchAvatar(avatarUrl!)).status).toBe(404);
  });

  it('on a group with SEVERAL children (no child photo to fall back on): it shows the group photo, and none after removal', async () => {
    await childWithPhoto();
    const group = await family([s.learnerId, s.secondLearnerId]);
    expect(await listPicture(s.ownerId, group.id)).toBeNull();
    await setGroupPhoto(s.managerId, group.id);
    expect(await listPicture(s.parentId, group.id)).toContain(`conversation.${group.id}.${group.id}`);
    await controller.photoRemove(s.managerId, group.id);
    expect(await listPicture(s.parentId, group.id)).toBeNull();
  });

  it('replacing deletes the old object; a teacher and a supervisor may NOT (generated avatars: management only)', async () => {
    const group = await family([s.learnerId]);
    const first = await setGroupPhoto(s.managerId, group.id);
    const second = await setGroupPhoto(s.managerId, group.id);
    expect(second.objectKey).not.toBe(first.objectKey);
    expect(await new LocalFsBlobStore().get(first.objectKey).catch(() => null)).toBeNull();
    for (const who of [s.teacherId, s.ownerId]) {
      await expect(controller.photoUpload(who, group.id, { mimeType: 'image/png', byteSize: 100 })).rejects.toMatchObject({ status: 403 });
      expect((await detail(who, group.id)).viewerMayChangePhoto).toBe(false);
    }
  });
});

describe('B · a parent may not, on any route', () => {
  it('is refused (403), is told not to show the control, and nothing is written', async () => {
    const group = await family([s.learnerId]);
    await setGroupPhoto(s.managerId, group.id);
    const row = await g.prisma.conversation.findUnique({ where: { id: group.id } });
    expect((await detail(s.parentId, group.id)).viewerMayChangePhoto).toBe(false);
    await expect(controller.photoUpload(s.parentId, group.id, { mimeType: 'image/png', byteSize: 100 })).rejects.toMatchObject({ status: 403 });
    await expect(controller.photoCommit(s.parentId, group.id, { objectKey: `avatars/conversation/${group.id}/${randomUUID()}` })).rejects.toMatchObject({ status: 403 });
    await expect(controller.photoRemove(s.parentId, group.id)).rejects.toMatchObject({ status: 403 });
    expect((await g.prisma.conversation.findUnique({ where: { id: group.id } }))?.avatarObjectKey).toBe(row?.avatarObjectKey);
  });

  it("someone who cannot read the group cannot even learn it exists (404)", async () => {
    const group = await family([s.learnerId]);
    await expect(controller.photoRemove(s.unrelatedTeacherId, group.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('C · the database holds a group to its own key', () => {
  it("refuses another group's key, a child's key and a flat key", async () => {
    const a = await family([s.learnerId]);
    const b = await family([s.learnerId, s.secondLearnerId]);
    for (const key of [`avatars/conversation/${b.id}/${randomUUID()}`, `avatars/learner/${a.id}/${randomUUID()}`, `avatars/${randomUUID()}`]) {
      await expect(g.prisma.conversation.update({ where: { id: a.id }, data: { avatarObjectKey: key } })).rejects.toThrow();
    }
  });
});

describe('D · no backfill: a group that never had a photo works as before', () => {
  it('a student group with no photo of its own shows its child, and null when the child has none', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    expect(await listPicture(s.ownerId, group.id)).toBeNull();
    const childKey = await childWithPhoto();
    expect(await listPicture(s.ownerId, group.id)).toBe(signAvatar('learner', s.learnerId, group.id, s.ownerId, childKey));
  });
});
