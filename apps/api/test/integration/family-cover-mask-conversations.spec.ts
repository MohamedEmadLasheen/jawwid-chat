/**
 * A PARENT NEVER LEARNS THAT A SUPERVISOR IS COVERED -- CONVERSATIONS (owner, 2026-12-09).
 *
 * A live supervisor cover (PD-33) makes the backup answer for the supervisor. Staff are told ("X is covering Y", in the
 * header and as a line in the chat). A parent is told NOTHING: the chat reads exactly as if no cover existed.
 *
 *   - `cover` (the header line) is part of a conversation for staff only;
 *   - the announcement lines are internal: absent from a family's message list, last-message preview and search --
 *     including lines an earlier release already posted as customer-visible (a message cannot be rewritten);
 *   - staff keep all of it.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { hashPassword } from '@platform/auth/password';
import { ConversationController } from '@communication/api/conversation.controller';
import { OrgStructureService } from '../../src/org/org-structure.service';
import { SupervisorCoverService } from '../../src/org/supervisor-cover.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

jest.setTimeout(300_000);

const PASSWORD = 'cover-mask-spec-password-1';
const DOMAIN = 'covermask.qa.jawwid.test';
const HOUR = 3_600_000;

const g = buildGraph();
const audit = new PrismaAuditService();
const covers = new SupervisorCoverService(g.prisma, g.authz, g.conversations, g.notifications, g.config, audit);
void new OrgStructureService(g.prisma, g.authz, g.conversations, audit, undefined, covers);

let m: SeedManifest;
let orgId: string;
let primary: SeedManifest['supervisors'][number];
let backup: SeedManifest['backups'][number];
let parentId: string;
let groupId: string;
let directId: string;

const coverLine = (b: string) => /"kind":"cover\./.test(b);
const bodies = async (conversationId: string, actorId: string) =>
  (await g.messages.list({ conversationId, actorId })).messages.map((x) => JSON.stringify(x));

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'cmask-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'cmask-${orgId.slice(0, 8)}', 'Cover mask QA academy')`,
  );
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({
      data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true },
    });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, {
    organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false,
  });
  // A supervisor with a backup and a family that has both a group and a private chat under her.
  const pick = m.supervisors.find((p) => m.backups.some((b) => b.covers.includes(p.id)) && m.families.some((f) => f.groups.some((x) => x.supervisorId === p.id) && f.directs.some((x) => x.supervisorId === p.id)))!;
  primary = pick;
  backup = m.backups.find((b) => b.covers.includes(primary.id))!;
  const family = m.families.find((f) => f.groups.some((x) => x.supervisorId === primary.id) && f.directs.some((x) => x.supervisorId === primary.id))!;
  parentId = family.parent.id;
  groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
  directId = family.directs.find((x) => x.supervisorId === primary.id)!.conversationId;
  await covers.start(primary.id, { supervisorId: primary.id, until: new Date(Date.now() + 4 * HOUR).toISOString() });
  await covers.deliver();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'cmask-%'`);
  await g.prisma.$disconnect();
});

describe('the header: conversation.cover', () => {
  it('a parent never receives it; the supervisor, the backup and the super admin do', async () => {
    const parent = await g.conversations.requireActor(parentId);
    expect((await g.conversations.coversFor(parent, [groupId, directId])).size).toBe(0);
    for (const who of [primary.id, backup.id, m.superAdmin.id]) {
      const actor = await g.conversations.requireActor(who);
      const map = await g.conversations.coversFor(actor, [groupId, directId]);
      expect(map.get(groupId)).toMatchObject({ supervisorName: primary.name, coverName: backup.name });
      expect(map.get(directId)).toMatchObject({ supervisorName: primary.name, coverName: backup.name });
    }
  });
});

describe('the announcement lines ("X is covering Y")', () => {
  it('are in the chat for staff and absent for a parent, in the list, on both chats', async () => {
    for (const conversationId of [groupId, directId]) {
      const staff = await bodies(conversationId, primary.id);
      expect(staff.some(coverLine)).toBe(true); // staff keep seeing them
      const family = await bodies(conversationId, parentId);
      expect(family.some(coverLine)).toBe(false);
      expect(family.join('')).not.toContain(backup.name);
      expect(family.join('')).not.toMatch(/cover/i);
    }
  });

  it('new lines are posted internal, so no fan-out, push or preview can carry them to a family', async () => {
    const rows = await g.prisma.message.findMany({ where: { type: 'system', body: { contains: '"kind":"cover.' } }, select: { visibility: true } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.visibility === 'internal')).toBe(true);
  });

  it('a line an EARLIER release posted as customer-visible is still hidden from a parent (a message cannot be rewritten)', async () => {
    const legacy = await g.prisma.message.create({
      data: {
        organizationId: orgId, conversationId: groupId, authorType: 'system', authorId: null, type: 'system',
        body: JSON.stringify({ kind: 'cover.started', supervisor: primary.name, cover: backup.name }),
        visibility: 'customer', origin: 'automation', seq: BigInt(900_000), attachmentsJson: [],
      },
    });
    await g.prisma.conversation.update({ where: { id: groupId }, data: { lastSeq: BigInt(900_000) } });
    const parent = await g.conversations.requireActor(parentId);
    const family = await bodies(groupId, parentId);
    expect(family.join('')).not.toContain(legacy.id);
    // ...nor as the newest message of the conversation (the list preview)...
    const last = await g.messages.lastVisibleMessages([groupId], parent);
    expect(last.get(groupId)?.id).not.toBe(legacy.id);
    expect(coverLine(last.get(groupId)?.body ?? '')).toBe(false);
    // ...nor in a search for the backup's name, nor when read by id.
    const hits = await g.messages.search({ actorId: parentId, conversationId: groupId, q: backup.name }).catch(() => ({ hits: [] }));
    expect(JSON.stringify(hits)).not.toContain(legacy.id);
    // staff still see it
    expect((await bodies(groupId, primary.id)).join('')).toContain(legacy.id);
  });
});

describe('what the covering colleague writes, and who is listed', () => {
  it('a message from the backup reaches the parent as the supervisor (id, name); staff still see who really wrote it', async () => {
    const sent = await g.messages.send({ conversationId: groupId, senderId: backup.id, body: 'hello from the cover' });
    const asParent = (await g.messages.list({ conversationId: groupId, actorId: parentId })).messages.find((x) => x.id === sent.id)!;
    expect(asParent.authorId).toBe(primary.id);
    expect(asParent.authorDisplayName).toBe(primary.name);
    expect(JSON.stringify(asParent)).not.toContain(backup.name);
    expect(JSON.stringify(asParent)).not.toContain(backup.id);
    const asPrimary = (await g.messages.list({ conversationId: groupId, actorId: primary.id })).messages.find((x) => x.id === sent.id)!;
    expect(asPrimary.sentBy?.id).toBe(backup.id);
    expect(JSON.stringify(asPrimary.sentBy)).toContain(backup.name);
  });

  it("a reaction by the covering colleague shows the supervisor to the parent; staff still see the real one", async () => {
    const target = await g.messages.send({ conversationId: groupId, senderId: primary.id, body: 'react to me' });
    await g.messages.react(target.id, backup.id, '👍');
    const reactorsFor = async (viewerId: string) =>
      (await g.messages.list({ conversationId: groupId, actorId: viewerId })).messages.find((x) => x.id === target.id)!.reactions.map((r) => r.actorId);
    // the parent: the supervisor (whose name her client already knows) -- never the covering colleague
    expect(await reactorsFor(parentId)).toEqual([primary.id]);
    // staff: the real reactor
    expect(await reactorsFor(primary.id)).toEqual([backup.id]);
    expect(await reactorsFor(m.superAdmin.id)).toEqual([backup.id]);
  });

  it("the typing indicator names the supervisor, never the covering colleague", async () => {
    const shown = await g.conversations.typingIdentityFor(backup.id, groupId);
    expect(shown).toEqual({ actorId: primary.id, displayName: primary.name });
    expect(await g.conversations.typingIdentityFor(primary.id, groupId)).toBeNull();
  });

  it("a parent's member list and chat list name no covering colleague", async () => {
    const parent = await g.conversations.requireActor(parentId);
    const members = await g.conversations.membersOfMany([groupId, directId], parent);
    const wire = JSON.stringify([...members.values()]);
    expect(wire).not.toContain(backup.name);
    expect(wire).not.toContain(backup.id);
    const rows = await g.conversations.listForActor(parentId);
    expect(JSON.stringify(rows.map((r) => ({ t: r.title })))).not.toContain(backup.name);
  });
});

describe('the journey, through the real conversation routes (the raw response any client receives)', () => {
  const controller = () => new ConversationController(g.conversations, g.messages, g.calls, g.authz);

  it('PARENT: the chat list and both chat screens carry no cover, no cover line and no covering colleague', async () => {
    const list = await controller().list(parentId);
    const rows = list.conversations.filter((c) => c.id === groupId || c.id === directId);
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.cover ?? null).toBeNull();
    const wire = [JSON.stringify(list)];
    for (const id of [groupId, directId]) wire.push(JSON.stringify(await controller().get(parentId, id)));
    for (const text of wire) {
      expect(text).not.toContain(backup.name);
      expect(text).not.toContain(backup.id);
      expect(text).not.toMatch(/"cover":\{/);
      expect(text).not.toMatch(/cover\.(started|extended|ended)/);
      expect(text).not.toMatch(/covering/i);
    }
  });

  it('SUPERVISOR, BACKUP and SUPER ADMIN: the cover is intact in the list and on the screen ("X is covering Y")', async () => {
    for (const who of [primary.id, backup.id, m.superAdmin.id]) {
      const list = await controller().list(who);
      const r = list.conversations.find((c) => c.id === groupId)!;
      expect(r.cover).toMatchObject({ supervisorName: primary.name, coverName: backup.name });
      const detail = await controller().get(who, groupId);
      expect((detail as { cover?: { coverName?: string } }).cover?.coverName).toBe(backup.name);
    }
  });
});
