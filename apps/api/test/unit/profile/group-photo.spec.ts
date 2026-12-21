/**
 * A group's own photo (owner decision 2026-12-12).
 *
 * Generated avatars (2026-12-21): only management (a manager, the super admin above them) may set a custom picture on a group
 * or reset it to the generated one -- never a supervisor, a teacher or a parent. A group's own photo wins over the photo of the one child it is
 * about; the child's stays the fallback; with neither the group has none. Exercised here
 * against fakes of exactly the reads and writes the service makes; the database CHECK and the
 * live routes are covered by the integration spec.
 */
import { randomUUID } from 'node:crypto';
import { AvatarService } from '../../../src/communication/profile/avatar.service';
import { groupAvatarUrl, signAvatar } from '../../../src/communication/profile/avatar-urls';
import { avatarKeyOf } from '../../../src/platform/avatar-keys';
import { CommError, CommErrorCode } from '../../../src/platform/errors';
import type { Actor } from '../../../src/platform/types';
import { png } from '../../support/images';

const ORG = randomUUID();
const OTHER_ORG = randomUUID();
const FAMILY = randomUUID();

const own = (conv: string) => `avatars/conversation/${conv}/${randomUUID()}`;

function actor(kind: Actor['kind'], over: Partial<Actor> = {}): Actor {
  return { actorId: randomUUID(), kind, displayName: kind, locale: 'en', isActive: true, organizationId: ORG, ...over };
}

interface Conv { id: string; organizationId: string; type: string; learnerId: string | null; avatarObjectKey: string | null }

function world() {
  const actors = new Map<string, Actor>();
  const tiers = new Map<string, string | null>();
  const conversations = new Map<string, Conv>();
  const readable = new Set<string>();
  const stored = new Map<string, { head: Buffer; byteSize: number; contentType: string }>();
  const deleted: string[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const updates: unknown[] = [];

  const prisma = {
    conversation: {
      findUnique: async ({ where }: { where: { id: string } }) => conversations.get(where.id) ?? null,
      updateMany: async ({ where, data }: { where: { id: string; organizationId: string }; data: { avatarObjectKey: string | null } }) => {
        updates.push({ where, data });
        const c = conversations.get(where.id);
        if (!c || c.organizationId !== where.organizationId) return { count: 0 };
        c.avatarObjectKey = data.avatarObjectKey;
        return { count: 1 };
      },
    },
    // PermissionService.profileOf: chat.staff_access_profile(<actor id>) -- the one answer to "what tier is this person".
    $queryRaw: async (_s: unknown, id: string) => {
      const tier = tiers.get(id) ?? null;
      return tier === null ? [] : [{ tier, department_kind: null, placement: null, permissions: [], denied: [] }];
    },
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
  };
  const conversationService = {
    requireActor: async (id: string) => {
      const a = actors.get(id);
      if (!a) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown', 401);
      return a;
    },
    requireConversation: async (id: string) => {
      const c = conversations.get(id);
      if (!c) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'nope', 404);
      return c;
    },
    membershipOf: async () => null,
    canReadResolved: async (viewer: Actor, conv: { id: string }) => ({ allowed: readable.has(`${viewer.actorId}:${conv.id}`) }),
  };
  const storage = {
    authorizeUpload: async ({ prefix }: { prefix: string }) => ({ objectKey: `${prefix}/${randomUUID()}`, uploadUrl: 'x', method: 'PUT', headers: {}, expiresAt: '' }),
    readHead: async (k: string) => stored.get(k) ?? null,
    delete: async (k: string) => void deleted.push(k),
  };
  const audit = { audit: async (_tx: unknown, input: Record<string, unknown>) => void audits.push(input), event: async () => undefined };
  const service = new AvatarService(prisma as never, conversationService as never, storage as never, audit as never);

  const staff = (tier: string | null, over: Partial<Actor> = {}) => {
    const a = actor('staff', over);
    actors.set(a.actorId, a);
    tiers.set(a.actorId, tier);
    return a;
  };
  const person = (kind: 'teacher' | 'contact', over: Partial<Actor> = {}) => {
    const a = actor(kind, over);
    actors.set(a.actorId, a);
    return a;
  };
  const group = (over: Partial<Conv> = {}, readBy: Actor[] = []) => {
    const c: Conv = { id: randomUUID(), organizationId: ORG, type: 'family_group', learnerId: null, avatarObjectKey: null, ...over };
    conversations.set(c.id, c);
    for (const a of readBy) readable.add(`${a.actorId}:${c.id}`);
    return c;
  };
  /** An uploaded, valid image sitting in storage under `key`. */
  const upload = (key: string) => {
    const image = png(64, 64);
    stored.set(key, { head: image, byteSize: image.length, contentType: 'image/png' });
    return key;
  };
  return { service, conversations, readable, stored, deleted, audits, updates, staff, person, group, upload };
}

const denied = expect.objectContaining({ code: CommErrorCode.PROFILE_PHOTO_DENIED, status: 403 });
const notFound = expect.objectContaining({ code: CommErrorCode.PROFILE_PHOTO_NOT_FOUND, status: 404 });
const invalid = expect.objectContaining({ code: CommErrorCode.PROFILE_PHOTO_INVALID, status: 400 });

describe('the group photo key is structural, like every avatar key', () => {
  const id = randomUUID();
  it('accepts exactly avatars/conversation/<conversation>/<uuid>', () => {
    expect(avatarKeyOf('conversation', id, `avatars/conversation/${id}/${randomUUID()}`)).toBe(true);
  });
  it.each([
    ['another conversation', `avatars/conversation/${randomUUID()}/${randomUUID()}`],
    ['a suffix on the id', `avatars/conversation/${id}x/${randomUUID()}`],
    ['a child key', `avatars/learner/${id}/${randomUUID()}`],
  ])('refuses %s', (_l, k) => expect(avatarKeyOf('conversation', id, k)).toBe(false));
});

describe('who may change a group photo -- decided by the API, not the client', () => {
  it.each([['manager'], ['super_admin']])('management (%s) may set it, and the photo is stored on the conversation', async (tier) => {
    const w = world();
    const who = w.staff(tier);
    const g = w.group({}, [who]);
    const auth = await w.service.authorizeUpload(who.actorId, { kind: 'group', conversationId: g.id }, { mimeType: 'image/png', byteSize: 1000 });
    expect(avatarKeyOf('conversation', g.id, auth.objectKey)).toBe(true);
    const res = await w.service.commit(who.actorId, { kind: 'group', conversationId: g.id }, { objectKey: w.upload(auth.objectKey) });
    expect(res.avatarUrl).toContain(`/media/avatars/conversation.${g.id}.${g.id}`);
    expect(g.avatarObjectKey).toBe(auth.objectKey);
    expect(w.audits.map((a) => [a.action, a.entity, a.entityId])).toEqual([['group_photo.set', 'conversation', g.id]]);
  });

  it.each([['supervisor'], ['teacher']])('a %s who can read the group may NOT set a custom picture -- and nothing is written', async (who) => {
    const w = world();
    const a = who === 'teacher' ? w.person('teacher') : w.staff('supervisor');
    const g = w.group({}, [a]);
    const target = { kind: 'group', conversationId: g.id } as const;
    await expect(w.service.authorizeUpload(a.actorId, target, { mimeType: 'image/png', byteSize: 1000 })).rejects.toEqual(denied);
    await expect(w.service.commit(a.actorId, target, { objectKey: w.upload(own(g.id)) })).rejects.toEqual(denied);
    await expect(w.service.remove(a.actorId, target)).rejects.toEqual(denied);
    expect(w.updates).toHaveLength(0);
  });

  it('a parent may not set it, upload for it or remove it -- and nothing is written', async () => {
    const w = world();
    const parent = w.person('contact', { familyId: FAMILY });
    const g = w.group({ avatarObjectKey: own('x') }, [parent]);
    g.avatarObjectKey = `avatars/conversation/${g.id}/${randomUUID()}`;
    const before = g.avatarObjectKey;
    const target = { kind: 'group', conversationId: g.id } as const;
    await expect(w.service.authorizeUpload(parent.actorId, target, { mimeType: 'image/png', byteSize: 1000 })).rejects.toEqual(denied);
    await expect(w.service.commit(parent.actorId, target, { objectKey: w.upload(`avatars/conversation/${g.id}/${randomUUID()}`) })).rejects.toEqual(denied);
    await expect(w.service.remove(parent.actorId, target)).rejects.toEqual(denied);
    expect(g.avatarObjectKey).toBe(before);
    expect(w.updates).toHaveLength(0);
  });

  it('staff below supervisor (a specialist, a legacy department seat, nobody) may not', async () => {
    const w = world();
    const g = w.group();
    for (const tier of ['specialist', 'legacy_department', 'supervisor', null]) {
      const s = w.staff(tier);
      w.readable.add(`${s.actorId}:${g.id}`);
      await expect(w.service.authorizeUpload(s.actorId, { kind: 'group', conversationId: g.id }, { mimeType: 'image/png', byteSize: 1000 })).rejects.toEqual(denied);
    }
  });

  it('a supervisor or teacher who cannot read that group is told it is not there', async () => {
    const w = world();
    const g = w.group();
    const sup = w.staff('supervisor');
    const teacher = w.person('teacher');
    for (const a of [sup, teacher]) {
      await expect(w.service.authorizeUpload(a.actorId, { kind: 'group', conversationId: g.id }, { mimeType: 'image/png', byteSize: 1000 })).rejects.toEqual(notFound);
    }
  });

  it('a group of another organization is never changed', async () => {
    const w = world();
    const sup = w.staff('manager');
    const g = w.group({ organizationId: OTHER_ORG }, [sup]);
    await expect(w.service.remove(sup.actorId, { kind: 'group', conversationId: g.id })).rejects.toEqual(notFound);
  });

  it('a 1:1 chat has no group photo', async () => {
    const w = world();
    const sup = w.staff('supervisor');
    const g = w.group({ type: 'direct' }, [sup]);
    await expect(w.service.authorizeUpload(sup.actorId, { kind: 'group', conversationId: g.id }, { mimeType: 'image/png', byteSize: 1000 })).rejects.toEqual(notFound);
  });

  it('refuses a key that is not this group\'s own upload, and bytes that are not an image', async () => {
    const w = world();
    const sup = w.staff('manager');
    const g = w.group({}, [sup]);
    const target = { kind: 'group', conversationId: g.id } as const;
    const other = w.group({}, [sup]);
    await expect(w.service.commit(sup.actorId, target, { objectKey: w.upload(own(other.id)) })).rejects.toEqual(invalid);
    const bad = `avatars/conversation/${g.id}/${randomUUID()}`;
    w.stored.set(bad, { head: Buffer.from('not an image at all'), byteSize: 19, contentType: 'image/png' });
    await expect(w.service.commit(sup.actorId, target, { objectKey: bad })).rejects.toEqual(invalid);
    expect(g.avatarObjectKey).toBeNull();
  });

  it('replacing deletes the old object; removing (the reset) clears it and deletes the object', async () => {
    const w = world();
    const sup = w.staff('manager');
    const old = `avatars/conversation/${randomUUID()}/${randomUUID()}`;
    const g = w.group({}, [sup]);
    g.avatarObjectKey = `avatars/conversation/${g.id}/${randomUUID()}`;
    const first = g.avatarObjectKey;
    const next = w.upload(`avatars/conversation/${g.id}/${randomUUID()}`);
    const target = { kind: 'group', conversationId: g.id } as const;
    await w.service.commit(sup.actorId, target, { objectKey: next });
    expect(w.deleted).toEqual([first]);
    await expect(w.service.remove(sup.actorId, target)).resolves.toEqual({ avatarUrl: null });
    expect(g.avatarObjectKey).toBeNull();
    expect(w.deleted).toEqual([first, next]);
    expect(w.audits.map((a) => a.action)).toEqual(['group_photo.set', 'group_photo.removed']);
    void old;
  });

  it('the server says who may change it, for the screens', async () => {
    const w = world();
    const sup = w.staff('manager');
    const supervisor = w.staff('supervisor');
    const teacher = w.person('teacher');
    const parent = w.person('contact', { familyId: FAMILY });
    const g = w.group({}, [sup, supervisor, teacher, parent]);
    await expect(w.service.mayChangeGroupPhoto(sup, g)).resolves.toBe(true);
    await expect(w.service.mayChangeGroupPhoto(supervisor, g)).resolves.toBe(false);
    await expect(w.service.mayChangeGroupPhoto(teacher, g)).resolves.toBe(false);
    await expect(w.service.mayChangeGroupPhoto(parent, g)).resolves.toBe(false);
    await expect(w.service.mayChangeGroupPhoto(sup, w.group({ type: 'direct' }, [sup]))).resolves.toBe(false);
  });
});

describe('who may SEE a group photo -- decided per request', () => {
  it('anyone who can read the group sees it, through the group', async () => {
    const w = world();
    const parent = w.person('contact', { familyId: FAMILY });
    const g = w.group({}, [parent]);
    g.avatarObjectKey = `avatars/conversation/${g.id}/${randomUUID()}`;
    await expect(w.service.authorizeAvatarRead(parent.actorId, `conversation.${g.id}.${g.id}`)).resolves.toEqual({ objectKey: g.avatarObjectKey });
  });

  it.each([
    ['cannot read it', (w: ReturnType<typeof world>) => ({ g: w.group(), viewer: w.person('contact', { familyId: FAMILY }) })],
    ['is in another organization', (w: ReturnType<typeof world>) => { const viewer = w.person('contact', { familyId: FAMILY, organizationId: OTHER_ORG }); return { g: w.group({}, [viewer]), viewer }; }],
  ])('a viewer who %s gets the same 404', async (_l, build) => {
    const w = world();
    const { g, viewer } = build(w);
    g.avatarObjectKey = `avatars/conversation/${g.id}/${randomUUID()}`;
    await expect(w.service.authorizeAvatarRead(viewer.actorId, `conversation.${g.id}.${g.id}`)).rejects.toEqual(notFound);
  });

  it('the link context must be the group itself, not some other chat the viewer can read', async () => {
    const w = world();
    const parent = w.person('contact', { familyId: FAMILY });
    const g = w.group({}, [parent]);
    const mine = w.group({}, [parent]);
    g.avatarObjectKey = `avatars/conversation/${g.id}/${randomUUID()}`;
    await expect(w.service.authorizeAvatarRead(parent.actorId, `conversation.${g.id}.${mine.id}`)).rejects.toEqual(notFound);
    await expect(w.service.authorizeAvatarRead(parent.actorId, `conversation.${g.id}.self`)).rejects.toEqual(notFound);
  });
});

describe('the picture of a group: its own, then the one child\'s, then none', () => {
  const viewer = randomUUID();
  const conv = randomUUID();
  const child = { id: randomUUID(), avatarObjectKey: `avatars/learner/${randomUUID()}/${randomUUID()}` };

  it('a group with its own photo shows it, even when a child has one', () => {
    const k = `avatars/conversation/${conv}/${randomUUID()}`;
    expect(groupAvatarUrl(conv, viewer, k, child)).toBe(signAvatar('conversation', conv, conv, viewer, k));
    expect(groupAvatarUrl(conv, viewer, k, child)).toContain(`conversation.${conv}.${conv}`);
  });

  it('without its own photo the one child\'s photo is the fallback, signed in this group', () => {
    expect(groupAvatarUrl(conv, viewer, null, child)).toBe(signAvatar('learner', child.id, conv, viewer, child.avatarObjectKey));
  });

  it('with neither, or a child with no photo, it is null', () => {
    expect(groupAvatarUrl(conv, viewer, null, undefined)).toBeNull();
    expect(groupAvatarUrl(conv, viewer, null, { id: child.id, avatarObjectKey: null })).toBeNull();
  });
});
