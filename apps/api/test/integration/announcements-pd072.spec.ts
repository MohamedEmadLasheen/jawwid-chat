/**
 * PD-72 Notifications center phase 1: a super admin's announcement, end to end on the real schema.
 *
 *   A. authorization: only the super admin, on every route (admin, manager, parent, teacher: 403 ANNOUNCEMENT_FORBIDDEN)
 *   B. estimate: matched / reachable / optedIn / willReceive / inboxOnly, counts only
 *   C. send: one item per recipient in category announcement (never marketing), the recipient's language, a push only
 *      where there is a device and the announcement push is not off; refs.campaignId links the item and its delivery
 *   D. idempotency: the same key returns the same campaign and sends nothing more
 *   E. test send: only the caller, audited, the audience untouched
 *   F. audit rows (announcement.sent / announcement.test_sent) and derived counts
 *   G. isolation: another organization's super admin sees, counts and reaches none of this one's people
 *   H. refusals: empty audience, bad audience, bad message; no client-named recipient is representable
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildGraph, seed, seedManagerOf, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma, announcements } = g;

let s: Scenario;
let superId: string;

const message = (over: Record<string, unknown> = {}) => ({
  title: { ar: 'إعلان', en: 'Notice' },
  body: { ar: 'نص الإعلان', en: 'Notice body' },
  link: { kind: 'open_payments' },
  ...over,
});
const key = () => `key-${randomUUID()}`;
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
async function device(actorId: string) {
  await prisma.deviceToken.create({ data: { actorId, token: `tok-${randomUUID()}`, platform: 'android' } });
}
async function pushOff(actorId: string, orgId: string) {
  await prisma.notificationPreference.create({ data: { actorId, organizationId: orgId, category: 'announcement', channel: 'push', enabled: false } });
}
async function orgOf(staffId: string): Promise<string> {
  return (await prisma.staff.findUniqueOrThrow({ where: { id: staffId }, select: { organizationId: true } })).organizationId;
}
const items = (campaignId: string) => prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: campaignId } } });

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72-%'`);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72-%'`);
  s = await seed(prisma);
  superId = randomUUID();
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
    prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'sa_pd72', 'super_admin', true)`, superId),
  ]);
});

describe('A. only the super admin or a supervisor', () => {
  it('refuses a supervisor-less admin, a teacher and a parent on every route; a manager sends nothing', async () => {
    // admin_b sits in the Operations department with NO learner: not a supervisor (owner 2026-12-14).
    for (const who of [s.otherAdminId, s.teacherId, s.parentId]) {
      expect(await codeOf(announcements.audienceFacts(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.estimate(who, { audience: { who: 'everyone' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.testSend(who, { message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.create(who, { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.list(who, {}))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
    // A manager of a department other than Operations / Teachers (here Sales) reads the log but is never a sender
    // (owner 2026-12-14: only the Operations and Teachers managers send; the seeded manager_c runs Operations).
    const who = await seedManagerOf(prisma, 'sales');
    expect(await codeOf(announcements.audienceFacts(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    expect(await codeOf(announcements.estimate(who, { audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    expect(await codeOf(announcements.testSend(who, { message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    expect(await codeOf(announcements.create(who, { audience: { who: 'families' }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    expect(await codeOf(announcements.list(who, {}))).toBe('ok');
    expect(await prisma.announcementCampaign.count()).toBe(0);
    expect(await prisma.notificationItem.count({ where: { eventType: 'announcement_custom' } })).toBe(0);
  });

  it('an unknown actor is 401, not a leak', async () => {
    expect(await codeOf(announcements.audienceFacts(randomUUID()))).toBe(CommErrorCode.UNKNOWN_ACTOR);
  });
});

describe('B. the estimate', () => {
  it('counts matched, reachable, opted in and will-receive, and names nobody', async () => {
    const org = await orgOf(superId);
    await device(s.parentId);
    await device(s.otherParentId);
    await pushOff(s.otherParentId, org);
    await device(s.teacherId);
    const fam = await announcements.estimate(superId, { audience: { who: 'families' } });
    expect(fam).toEqual({
      matched: 2, reachable: 2, optedIn: 1, willReceive: 1, inboxOnly: 1,
      excluded: { noDevice: 0, optedOut: 1 }, families: 1,
    });
    const teachers = await announcements.estimate(superId, { audience: { who: 'teachers' } });
    expect(teachers.matched).toBe(3);
    expect(teachers.reachable).toBe(1);
    expect(teachers.willReceive).toBe(1);
    expect(teachers.excluded.noDevice).toBe(2);
    const everyone = await announcements.estimate(superId, { audience: { who: 'everyone' } });
    expect(everyone.matched).toBe(5);
    expect(JSON.stringify(everyone)).not.toContain(s.parentId);
  });

  it('narrows families by country, plan and children, and says how many a filter leaves out for unknown facts', async () => {
    await prisma.family.update({ where: { id: s.familyId }, data: { countryCode: 'EG', subscriptionPlanMonths: 3 } });
    const hit = await announcements.estimate(superId, { audience: { who: 'families', countries: ['EG'], planMonths: [3], children: [2] } });
    expect(hit.matched).toBe(2);
    expect(hit.excluded.unknownCountry).toBe(0);
    const miss = await announcements.estimate(superId, { audience: { who: 'families', countries: ['SA'] } });
    expect(miss.matched).toBe(0);
    await prisma.family.update({ where: { id: s.familyId }, data: { countryCode: null } });
    const unknown = await announcements.estimate(superId, { audience: { who: 'families', countries: ['EG'] } });
    expect(unknown.matched).toBe(0);
    expect(unknown.excluded.unknownCountry).toBe(2);
  });

  it('the facts carry real values to offer', async () => {
    await prisma.family.update({ where: { id: s.familyId }, data: { countryCode: 'EG' } });
    const facts = await announcements.audienceFacts(superId);
    expect(facts.countries).toEqual([{ code: 'EG', families: 1 }]);
    expect(facts.families).toBe(1);
  });
});

describe('C. the send', () => {
  it('a one-language campaign goes to everyone in that language, whatever their app language; the stored campaign keeps the empty one', async () => {
    await prisma.family.update({ where: { id: s.familyId }, data: { language: 'en' } });
    const c = await announcements.create(superId, {
      audience: { who: 'everyone' },
      message: message({ title: { ar: 'عنوان عربي' }, body: { ar: 'نص عربي' } }),
      idempotencyKey: key(),
    });
    expect(c.message.title).toEqual({ ar: 'عنوان عربي', en: '' });
    const rows = await items(c.id);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.variables).toEqual({ title: 'عنوان عربي', body: 'نص عربي' });
    const en = await announcements.create(superId, {
      audience: { who: 'everyone' },
      message: message({ title: { en: 'English only' }, body: { en: 'English text' } }),
      idempotencyKey: key(),
    });
    for (const r of await items(en.id)) expect(r.variables).toEqual({ title: 'English only', body: 'English text' });
  });

  it('writes one announcement item per recipient in their language; pushes only where reachable and not opted out', async () => {
    const org = await orgOf(superId);
    await prisma.family.update({ where: { id: s.familyId }, data: { language: 'en' } });
    await device(s.parentId); // reachable
    await device(s.otherParentId); // reachable, opted out
    await pushOff(s.otherParentId, org);
    // teachers: no device at all
    const c = await announcements.create(superId, { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });

    expect(c.status).toBe('sent');
    expect(c.counts.targeted).toBe(5);
    expect(c.counts.inboxCreated).toBe(5);
    expect(c.counts.pushScheduled).toBe(1);
    expect(c.linkKind).toBe('open_payments');
    expect(c.createdBy).toEqual({ id: superId, name: 'sa_pd72' });

    const rows = await items(c.id);
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect(r.category).toBe('announcement');
      expect(r.eventType).toBe('announcement_custom');
      expect(r.templateKey).toBe('inbox.announcement_custom');
      expect(r.dedupeKey).toBe(`announcement:${c.id}:${r.recipientId}`);
      expect(r.action).toMatchObject({ kind: 'view_payments' });
      expect(JSON.stringify(r)).not.toMatch(/https?:/);
    }
    const parent = rows.find((r) => r.recipientId === s.parentId)!;
    expect(parent.variables).toEqual({ title: 'Notice', body: 'Notice body' });
    expect(parent.pushState).toBe('scheduled');
    const optedOut = rows.find((r) => r.recipientId === s.otherParentId)!;
    expect(optedOut.pushState).toBe('opted_out');
    const teacher = rows.find((r) => r.recipientId === s.teacherId)!;
    expect(teacher.pushState).toBe('none');

    // The delivery is linked to its item and renders through the push template.
    const deliveries = await prisma.notification.findMany({ where: { itemId: { in: rows.map((r) => r.id) } } });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ recipientId: s.parentId, templateKey: 'announcement_custom', eventType: 'announcement_custom' });
    const rendered = await g.templates.render('announcement_custom', 'en', deliveries[0]!.variables as Record<string, unknown>);
    expect(rendered).toEqual({ title: 'Notice', body: 'Notice body' });
  });

  it('the recipient reads it in the Center in their own language (Arabic by default)', async () => {
    const c = await announcements.create(superId, { audience: { who: 'families' }, message: message({ link: undefined }), idempotencyKey: key() });
    const mine = (await items(c.id)).find((r) => r.recipientId === s.parentId)!;
    expect(mine.locale).toBe('ar');
    expect(mine.variables).toEqual({ title: 'إعلان', body: 'نص الإعلان' });
    expect(mine.action).toBeNull();
    expect(c.message.link).toEqual({ kind: 'none' });
  });
});

describe('D. idempotency', () => {
  it('the same key returns the same campaign and sends nothing more', async () => {
    await device(s.parentId);
    const k = key();
    const first = await announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    const itemsBefore = await prisma.notificationItem.count({ where: { eventType: 'announcement_custom' } });
    const deliveriesBefore = await prisma.notification.count({ where: { eventType: 'announcement_custom' } });
    const second = await announcements.create(superId, { audience: { who: 'everyone' }, message: message({ title: { ar: 'آخر', en: 'Other' } }), idempotencyKey: k });
    expect(second.id).toBe(first.id);
    expect(second.audience.who).toBe('families');
    expect(second.message.title.en).toBe('Notice');
    expect(await prisma.announcementCampaign.count()).toBe(1);
    expect(await prisma.notificationItem.count({ where: { eventType: 'announcement_custom' } })).toBe(itemsBefore);
    expect(await prisma.notification.count({ where: { eventType: 'announcement_custom' } })).toBe(deliveriesBefore);
  });

  it('two requests with one key at once make one campaign and one item per person', async () => {
    const k = key();
    const [a, b] = await Promise.all([
      announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: k }),
      announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: k }),
    ]);
    expect(a.id).toBe(b.id);
    expect(await prisma.announcementCampaign.count()).toBe(1);
    expect(await items(a.id)).toHaveLength(2);
  });

  it('a campaign left `sending` by a crash is finished by the repeat, once per person', async () => {
    const k = key();
    const c = await announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    await prisma.notificationItem.deleteMany({ where: { refs: { path: ['campaignId'], equals: c.id }, recipientId: s.otherParentId } });
    await prisma.announcementCampaign.update({ where: { id: c.id }, data: { status: 'sending' } });
    const again = await announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    expect(again.id).toBe(c.id);
    expect(again.status).toBe('sent');
    expect(await items(c.id)).toHaveLength(2);
  });
});

describe('E. the test send', () => {
  it('goes only to the caller, in the caller\'s language, and is audited', async () => {
    await device(superId);
    const out = await announcements.testSend(superId, { message: message() });
    expect(out).toEqual({ sent: true, deliveries: 1 });
    const rows = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.recipientId).toBe(superId);
    expect(rows[0]!.category).toBe('announcement');
    expect(await prisma.announcementCampaign.count()).toBe(0);
    const audit = await prisma.auditLog.findMany({ where: { action: 'announcement.test_sent' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actorId).toBe(superId);
  });

  it('a second test is a second item (each its own test id), still only the caller', async () => {
    await announcements.testSend(superId, { message: message() });
    await announcements.testSend(superId, { message: message() });
    const rows = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.recipientId))).toEqual(new Set([superId]));
  });

  it('an English-only test arrives in English even for an Arabic-locale caller; Arabic-only likewise', async () => {
    await announcements.testSend(superId, { message: message({ title: { en: 'Only English' }, body: { en: 'English body' } }) });
    await announcements.testSend(superId, { message: message({ title: { ar: 'عربي فقط' }, body: { ar: 'نص عربي' } }) });
    const rows = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.variables)).toEqual([
      { title: 'Only English', body: 'English body' },
      { title: 'عربي فقط', body: 'نص عربي' },
    ]);
  });

  it('refuses a bad message like the real send', async () => {
    expect(await codeOf(announcements.testSend(superId, { message: message({ title: { ar: 'x' } }) }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });
});

describe('F. audit and derived counts', () => {
  it('writes announcement.sent with the filter snapshot, and the campaign keeps who, filter, text', async () => {
    const c = await announcements.create(superId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: key() });
    const audit = await prisma.auditLog.findMany({ where: { action: 'announcement.sent', entityId: c.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: superId, entity: 'announcement' });
    expect(audit[0]!.after).toMatchObject({ audience: { who: 'teachers' }, targeted: 3 });
    const row = await prisma.announcementCampaign.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.createdBy).toBe(superId);
    expect(row.audience).toMatchObject({ who: 'teachers' });
  });

  it('derives sent / delivered / failed / read from the delivery rows and items, never from a stored number', async () => {
    await device(s.parentId);
    await device(s.otherParentId);
    const c = await announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(c.counts).toMatchObject({ targeted: 2, pushScheduled: 2, pushSent: 0, pushDelivered: 0, pushFailed: 0, read: 0 });
    const rows = await items(c.id);
    const deliveries = await prisma.notification.findMany({ where: { itemId: { in: rows.map((r) => r.id) } }, orderBy: { recipientId: 'asc' } });
    await prisma.notification.update({ where: { id: deliveries[0]!.id }, data: { status: 'sent', sentAt: new Date() } });
    await prisma.notification.update({ where: { id: deliveries[1]!.id }, data: { status: 'failed', failedAt: new Date(), failureCode: 'x' } });
    await prisma.notificationItem.update({ where: { id: rows[0]!.id }, data: { readAt: new Date() } });
    const again = await announcements.get(superId, c.id);
    expect(again.counts).toMatchObject({ pushSent: 2, pushDelivered: 1, pushFailed: 1, read: 1, inboxCreated: 2 });
  });

  it('lists newest first, paged by a cursor', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await announcements.create(superId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: key() })).id);
    const p1 = await announcements.list(superId, { limit: '2' });
    expect(p1.campaigns.map((c) => c.id)).toEqual([ids[2], ids[1]]);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = await announcements.list(superId, { limit: '2', cursor: p1.nextCursor });
    expect(p2.campaigns.map((c) => c.id)).toEqual([ids[0]]);
    expect(p2.nextCursor).toBeNull();
    expect(await codeOf(announcements.get(superId, 'not-a-uuid'))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect(await codeOf(announcements.get(superId, randomUUID()))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
  });
});

describe('G. another organization', () => {
  let otherSuper: string;
  let otherContact: string;
  let otherOrg: string;

  beforeEach(async () => {
    otherOrg = randomUUID();
    otherSuper = randomUUID();
    otherContact = randomUUID();
    const family = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, $2, 'PD-72 other academy')`, otherOrg, `pd72-${otherOrg.slice(0, 8)}`);
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
      prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active, organization_id) values ($1::uuid, 'sa_other', 'super_admin', true, $2::uuid)`, otherSuper, otherOrg),
    ]);
    await prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language, organization_id) values ($1::uuid, 'family_other', $2::uuid, 'ar', $3::uuid)`, family, otherSuper, otherOrg);
    await prisma.$executeRawUnsafe(`insert into chat.contact (id, family_id, name, role_preset, can_message, is_active, organization_id) values ($1::uuid, $2::uuid, 'parent_other', 'primary_guardian', true, true, $3::uuid)`, otherContact, family, otherOrg);
  });

  it('each super admin estimates, sends to and lists only their own organization', async () => {
    expect((await announcements.estimate(otherSuper, { audience: { who: 'everyone' } })).matched).toBe(1);
    expect((await announcements.estimate(superId, { audience: { who: 'everyone' } })).matched).toBe(5);

    const mine = await announcements.create(superId, { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
    expect((await items(mine.id)).map((r) => r.recipientId)).not.toContain(otherContact);
    expect(await prisma.notificationItem.count({ where: { recipientId: otherContact } })).toBe(0);

    const theirs = await announcements.create(otherSuper, { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
    expect((await items(theirs.id)).map((r) => r.recipientId)).toEqual([otherContact]);

    expect((await announcements.list(otherSuper, {})).campaigns.map((c) => c.id)).toEqual([theirs.id]);
    expect((await announcements.list(superId, {})).campaigns.map((c) => c.id)).toEqual([mine.id]);
    // Another organization's campaign is answered exactly like an id that does not exist.
    expect(await codeOf(announcements.get(superId, theirs.id))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect(await codeOf(announcements.get(otherSuper, mine.id))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect((await announcements.get(otherSuper, theirs.id)).counts.targeted).toBe(1);
  });

  it('one key is one campaign per organization: another academy may use the same key', async () => {
    const k = key();
    const a = await announcements.create(superId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: k });
    const b = await announcements.create(otherSuper, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    expect(a.id).not.toBe(b.id);
  });

  it('the database holds the boundary too: the campaign table is org-isolated under a restricted role', async () => {
    const mine = await announcements.create(superId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: key() });
    const seen = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local role authenticated`);
      await tx.$executeRawUnsafe(`select set_config('chat.actor_organization', $1, true)`, otherOrg);
      await tx.$executeRawUnsafe(`select set_config('chat.actor_id', $1, true)`, otherSuper);
      return tx.$queryRawUnsafe<Array<{ id: string }>>(`select id::text from chat.announcement_campaign`);
    });
    expect(seen.map((r) => r.id)).not.toContain(mine.id);
  });
});

describe('H. refusals', () => {
  it('an empty audience is 400 and creates nothing', async () => {
    await prisma.family.update({ where: { id: s.familyId }, data: { countryCode: 'EG' } });
    expect(await codeOf(announcements.create(superId, { audience: { who: 'families', countries: ['SA'] }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_EMPTY);
    expect(await prisma.announcementCampaign.count()).toBe(0);
  });

  it('a bad audience, message or key is 400 and creates nothing', async () => {
    expect(await codeOf(announcements.create(superId, { audience: { who: 'everyone', countries: ['EG'] }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(await codeOf(announcements.estimate(superId, { audience: { who: 'nobody' } }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(await codeOf(announcements.create(superId, { audience: { who: 'everyone' }, message: message({ link: { kind: 'open_everything' } }), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(await codeOf(announcements.create(superId, { audience: { who: 'everyone' }, message: message(), idempotencyKey: 'x' }))).toBe(CommErrorCode.ANNOUNCEMENT_KEY_INVALID);
    expect(await prisma.announcementCampaign.count()).toBe(0);
  });

  it('a recipient list in the body is not a thing: it is refused, never read', async () => {
    expect(await codeOf(announcements.create(superId, { audience: { who: 'everyone', recipients: [s.parentId] } as never, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
  });
});
