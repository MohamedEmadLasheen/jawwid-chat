/**
 * The generated pictures a list screen asks for (context `directory`): staff only, own organization only, generated
 * pictures only, never a child's, never an uploaded one. Exercised against fakes of exactly the reads the service makes.
 */
import { randomUUID } from 'node:crypto';
import { AvatarService } from '../../../src/communication/profile/avatar.service';
import type { Actor } from '../../../src/platform/types';

const ORG = randomUUID();
const GEN = '00000000-0000-5000-8000-000000000001'; // version nibble 5 = drawn by the system
const UPLOADED = '00000000-0000-4000-8000-000000000002';

const actor = (kind: Actor['kind'], org = ORG): Actor => ({ actorId: randomUUID(), kind, displayName: kind, locale: 'en', isActive: true, organizationId: org });

function build(viewer: Actor) {
  const staffId = randomUUID();
  const parentId = randomUUID();
  const teacherId = randomUUID();
  const accountId = randomUUID();
  const rows = {
    staff: [{ id: staffId, accountId: null, avatarObjectKey: `avatars/staff/${staffId}/${GEN}` }],
    teacher: [{ id: teacherId, accountId: null, avatarObjectKey: `avatars/teacher/${teacherId}/${UPLOADED}` }],
    contact: [{ id: parentId, accountId, avatarObjectKey: `avatars/contact/${parentId}/${GEN}` }],
    conversation: [],
  };
  const find = (t: keyof typeof rows) => ({ findMany: async (a: { where: { id?: { in: string[] }; accountId?: { in: string[] }; organizationId: string } }) =>
    a.where.organizationId !== ORG ? [] : rows[t].filter((r: { id: string; accountId?: string | null }) => (a.where.id ? a.where.id.in.includes(r.id) : a.where.accountId!.in.includes(r.accountId ?? ''))) });
  const unique = (t: keyof typeof rows) => ({ findUnique: async (a: { where: { id: string } }) => { const r = rows[t].find((x: { id: string }) => x.id === a.where.id); return r ? { ...r, organizationId: ORG } : null; } });
  const prisma = { staff: { ...find('staff'), ...unique('staff') }, teacher: { ...find('teacher'), ...unique('teacher') }, contact: find('contact'), conversation: find('conversation') };
  const conversations = { requireActor: async () => viewer };
  const svc = new AvatarService(prisma as never, conversations as never, {} as never, {} as never);
  return { svc, staffId, parentId, teacherId, accountId };
}

describe('avatar directory', () => {
  it('a staff caller gets links for generated pictures only', async () => {
    const viewer = actor('staff');
    const w = build(viewer);
    const out = await w.svc.directoryUrls(viewer.actorId, [
      { kind: 'staff', id: w.staffId },
      { kind: 'teacher', id: w.teacherId },
      { kind: 'learner', id: randomUUID() },
      { kind: 'contact', id: 'not-a-uuid' },
    ]);
    expect(out[`staff:${w.staffId}`]).toMatch(/^\/?.*media\/avatars\/staff\.[0-9a-f-]+\.directory/);
    expect(out[`teacher:${w.teacherId}`]).toBeNull(); // an uploaded picture is not served here
    expect(Object.keys(out)).toHaveLength(2);
  });

  it('an account id resolves to the person behind it', async () => {
    const viewer = actor('staff');
    const w = build(viewer);
    const out = await w.svc.directoryUrls(viewer.actorId, [{ kind: 'account', id: w.accountId }]);
    expect(out[`account:${w.accountId}`]).toMatch(/media\/avatars\/contact\./);
  });

  it('a parent, a teacher or another organization gets nothing', async () => {
    for (const viewer of [actor('contact'), actor('teacher'), actor('staff', randomUUID())]) {
      const w = build(viewer);
      expect(await w.svc.directoryUrls(viewer.actorId, [{ kind: 'staff', id: w.staffId }])).toEqual({});
    }
  });

  it('the picture itself is served to staff for a generated one, and refused to everyone else', async () => {
    const staffViewer = actor('staff');
    const w = build(staffViewer);
    await expect(w.svc.authorizeAvatarRead(staffViewer.actorId, `staff.${w.staffId}.directory`)).resolves.toEqual({ objectKey: expect.stringContaining('avatars/staff/') });
    await expect(w.svc.authorizeAvatarRead(staffViewer.actorId, `teacher.${w.teacherId}.directory`)).rejects.toMatchObject({ status: 404 }); // uploaded
    const parentViewer = actor('contact');
    const w2 = build(parentViewer);
    await expect(w2.svc.authorizeAvatarRead(parentViewer.actorId, `staff.${w2.staffId}.directory`)).rejects.toMatchObject({ status: 404 });
  });
});
