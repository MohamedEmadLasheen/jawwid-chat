/**
 * PD-74 phase 2: the daily birthday and join-anniversary greeting, end to end on the real schema, at fixed instants.
 *
 *   A. the switch: ships OFF (nothing is sent); only the super admin turns it on; a manager reads it
 *   B. each person's own local morning (Cairo is up, New York is not yet), and not after the evening
 *   C. dedupe: a second pass, and a pass a few hours later, send nothing more
 *   D. opt-out: a person's switch, and a family's (its parents and its children)
 *   E. a student is greeted through the family's parents with a login, never a child's own device
 *   F. staff are greeted from the management, everyone else from the academy; the wording is the owner's, in the recipient's language
 *   G. 29 February is celebrated on 28 February in a common year, and not on 1 March
 *   H. the editable wording: a save is a new version of both texts, audited, and the wrong spelling is refused
 *
 * Synthetic people only. Nothing is sent to a device: the push provider here only logs.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { OccasionGreetingService } from '../../src/occasions/occasion-greeting.service';
import { OccasionSettingsService } from '../../src/occasions/occasion-settings.service';
import { buildGraph, seed, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const greetings = new OccasionGreetingService(prisma, g.config, g.pipeline, g.identity);
const settings = new OccasionSettingsService(prisma, g.config, g.identity, g.audit);

let s: Scenario;
let superId: string;

const MARCH_10_CAIRO_NOON = new Date('2027-03-10T10:00:00Z'); // Cairo 12:00, New York 05:00
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const items = (eventType: string) => prisma.notificationItem.findMany({ where: { eventType }, orderBy: { createdAt: 'asc' } });
async function account(contactId: string) {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.account (id, subject, kind) values ($1::uuid, $2, 'family')`, id, `occ-${id}`);
  await prisma.$executeRawUnsafe(`update chat.contact set account_id = $1::uuid where id = $2::uuid`, id, contactId);
}
async function birthday(kind: 'staff' | 'teacher' | 'contact' | 'learner', id: string, month: number, day: number) {
  await prisma.personOccasion.create({ data: { [`${kind}Id`]: id, birthMonth: month, birthDay: day } as never });
}
async function zone(actorId: string, tz: string) {
  const org = (await prisma.staff.findFirstOrThrow({ select: { organizationId: true } })).organizationId;
  await prisma.$executeRawUnsafe(`insert into chat.actor_time_zone (actor_id, organization_id, time_zone, automatic) values ($1::uuid, $2::uuid, $3, false)`, actorId, org, tz);
}
async function turnOn() {
  await settings.setEnabled(superId, { enabled: true });
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: { in: ['occasion_birthday', 'occasion_anniversary'] } } });
  await prisma.config.deleteMany({ where: { key: 'occasions.greetings_enabled' } });
  await prisma.notificationTemplate.deleteMany({ where: { key: { in: ['occasion_birthday', 'inbox.occasion_birthday'] }, version: { gt: 1 } } });
  await truncate(prisma);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: { in: ['occasion_birthday', 'occasion_anniversary'] } } });
  await prisma.notificationTemplate.deleteMany({ where: { key: { in: ['occasion_birthday', 'inbox.occasion_birthday'] }, version: { gt: 1 } } });
  await truncate(prisma);
  s = await seed(prisma);
  superId = await seedSuperAdmin(prisma, 'sa_pd74b');
  await account(s.parentId);
  await account(s.otherParentId);
  await prisma.config.deleteMany({ where: { key: 'occasions.greetings_enabled' } });
  await prisma.config.create({ data: { key: 'occasions.greetings_enabled', value: false } });
  g.config.invalidate();
});

describe('A. the switch', () => {
  it('ships off: a due birthday sends nothing; on, it sends; only the super admin changes it, a manager reads it', async () => {
    await birthday('contact', s.parentId, 3, 10);
    expect(await greetings.sweep(MARCH_10_CAIRO_NOON)).toBe(0);
    expect(await items('occasion_birthday')).toHaveLength(0);

    expect(await codeOf(settings.setEnabled(s.managerId, { enabled: true }))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
    expect(await codeOf(settings.setEnabled(s.ownerId, { enabled: true }))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
    expect((await settings.get(s.managerId)).canEdit).toBe(false);
    expect((await settings.get(superId)).enabled).toBe(false);

    await turnOn();
    expect((await settings.get(superId)).enabled).toBe(true);
    expect(await greetings.sweep(MARCH_10_CAIRO_NOON)).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'occasion.greetings_switch' } })).toBe(1);
  });

  it('the shipped row is false and the four texts are seeded in both languages', async () => {
    const t = (await settings.get(superId)).templates;
    expect(t.map((x) => `${x.key}:${x.locale}`).sort()).toEqual(['occasion_anniversary:ar', 'occasion_anniversary:en', 'occasion_birthday:ar', 'occasion_birthday:en']);
    expect(t.find((x) => x.key === 'occasion_birthday' && x.locale === 'ar')!.body).toBe('بارك الله في عمرك يا {name}، وجعله عمرًا في طاعته ومع كتابه.');
    expect(t.find((x) => x.key === 'occasion_anniversary' && x.locale === 'ar')!.body).toBe('{duration} مع جَوِّد يا {name}، جزاكم الله خيرًا، ونسأل الله أن يجعل القرآن ربيع قلوبكم.');
  });
});

describe('B and C. local mornings and dedupe', () => {
  it("Cairo's morning has come, New York's has not; later the same day New York is greeted; never twice", async () => {
    await turnOn();
    await birthday('contact', s.parentId, 3, 10); // Cairo (no zone stored)
    await birthday('contact', s.otherParentId, 3, 10);
    await zone(s.otherParentId, 'America/New_York');

    expect(await greetings.sweep(MARCH_10_CAIRO_NOON)).toBe(1);
    expect((await items('occasion_birthday')).map((i) => i.recipientId)).toEqual([s.parentId]);
    // Again at once: nothing new.
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    expect(await items('occasion_birthday')).toHaveLength(1);
    // New York at 10:00 local (15:00Z): greeted now; Cairo's is still the one item.
    await greetings.sweep(new Date('2027-03-10T15:00:00Z'));
    expect((await items('occasion_birthday')).map((i) => i.recipientId).sort()).toEqual([s.parentId, s.otherParentId].sort());
    await greetings.sweep(new Date('2027-03-10T16:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(2);
  });

  it('not before the morning hour and not at night; the next year is a new greeting', async () => {
    await turnOn();
    await birthday('contact', s.parentId, 3, 10);
    await greetings.sweep(new Date('2027-03-10T05:00:00Z')); // Cairo 07:00
    await greetings.sweep(new Date('2027-03-10T20:30:00Z')); // Cairo 22:30
    expect(await items('occasion_birthday')).toHaveLength(0);
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    await greetings.sweep(new Date('2028-03-10T10:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(2);
  });
});

describe('D. opt-out', () => {
  it("a person's switch, and a family's, silence their greetings", async () => {
    await turnOn();
    await birthday('contact', s.parentId, 3, 10);
    await birthday('contact', s.otherParentId, 3, 10);
    await birthday('learner', s.learnerId, 3, 10);
    await prisma.personOccasion.update({ where: { contactId: s.parentId }, data: { optedOut: true } });
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    // parent_q herself (1) + the child's greeting to both parents (2) = 3; parent_p's own is off.
    expect((await items('occasion_birthday')).map((i) => `${i.refs && (i.refs as { subjectKind: string }).subjectKind}:${i.recipientId}`).sort())
      .toEqual([`contact:${s.otherParentId}`, `learner:${s.parentId}`, `learner:${s.otherParentId}`].sort());

    await prisma.notificationItem.deleteMany({ where: { eventType: 'occasion_birthday' } });
    await settings.get(superId);
    await prisma.$executeRawUnsafe(`insert into chat.family_occasion_setting (organization_id, family_id, opted_out) select organization_id, id, true from chat.family where id = $1::uuid`, s.familyId);
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    expect(await items('occasion_birthday')).toHaveLength(0);
  });
});

describe('E and F. a child goes to the parents; sender and wording', () => {
  it('a student greeting reaches only parents with a login; the text is the owner\'s, in the recipient\'s language', async () => {
    await turnOn();
    await prisma.$executeRawUnsafe(`update chat.contact set account_id = null where id = $1::uuid`, s.otherParentId);
    await birthday('learner', s.learnerId, 3, 10);
    await prisma.$executeRawUnsafe(`update chat.family set language = 'en' where id = $1::uuid`, s.familyId);
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    const rows = await items('occasion_birthday');
    expect(rows.map((r) => r.recipientId)).toEqual([s.parentId]);
    const v = rows[0]!.variables as { name: string; sender: string };
    expect(v.name).toBe((await prisma.learner.findUniqueOrThrow({ where: { id: s.learnerId } })).name);
    expect(['جَوِّد', 'Jawwid']).toContain(v.sender);
    expect((rows[0]!.refs as { from: string }).from).toBe('academy');
  });

  it('staff are greeted from the management; a first anniversary says a full year', async () => {
    await turnOn();
    await prisma.personOccasion.create({ data: { staffId: s.ownerId, joinedOn: new Date('2026-03-10T00:00:00Z'), joinedSource: 'admin' } });
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    const rows = await items('occasion_anniversary');
    expect(rows.filter((r) => r.recipientId === s.ownerId)).toHaveLength(1);
    const mine = rows.find((r) => r.recipientId === s.ownerId)!;
    expect((mine.refs as { from: string }).from).toBe('management');
    const v = mine.variables as { sender: string; duration: string; years: number };
    expect(v.sender).toMatch(/^(إدارة جَوِّد|Jawwid management)$/);
    expect([v.duration]).toEqual([mine.locale === 'en' ? 'a full year' : 'سنة كاملة']);
    expect(v.years).toBe(1);
  });
});

describe('F2. no entered join day, no anniversary', () => {
  it('a person with no join day gets no anniversary greeting, whatever day their account was created', async () => {
    await turnOn();
    // Everyone was created "today" in the fixture; a year later is their account anniversary, but nobody entered a join day.
    await greetings.sweep(new Date('2027-12-20T10:00:00Z'));
    await greetings.sweep(new Date(Date.now() + 366 * 86_400_000));
    expect(await items('occasion_anniversary')).toHaveLength(0);
    // Entered on the student page (the child's supervisor), the student's parents are told on the day.
    await prisma.personOccasion.create({ data: { learnerId: s.learnerId, joinedOn: new Date('2026-03-10T00:00:00Z'), joinedSource: 'admin' } });
    await greetings.sweep(MARCH_10_CAIRO_NOON);
    expect((await items('occasion_anniversary')).map((i) => i.recipientId).sort()).toEqual([s.parentId, s.otherParentId].sort());
  });
});

describe('G. 29 February', () => {
  it('is celebrated on 28 February in a common year, and not on 1 March; in a leap year on the 29th', async () => {
    await turnOn();
    await birthday('contact', s.parentId, 2, 29);
    await greetings.sweep(new Date('2027-03-01T10:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(0);
    await greetings.sweep(new Date('2027-02-28T10:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(1);
    await greetings.sweep(new Date('2028-02-28T10:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(1);
    await greetings.sweep(new Date('2028-02-29T10:00:00Z'));
    expect(await items('occasion_birthday')).toHaveLength(2);
  });
});

describe('H. the editable wording', () => {
  it('a save adds a new version of both texts, is audited, and the next greeting uses it; the wrong spelling is refused', async () => {
    await turnOn();
    const saved = await settings.saveTemplate(superId, 'occasion_birthday', 'ar', { title: '{sender}', body: 'كل عام وأنت بخير يا {name}' });
    expect(saved.version).toBe(2);
    expect(await prisma.notificationTemplate.count({ where: { key: 'inbox.occasion_birthday', locale: 'ar', version: 2 } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'occasion.template_saved' } })).toBe(1);
    expect(await codeOf(settings.saveTemplate(superId, 'occasion_birthday', 'ar', { title: '{sender}', body: 'مع جويد يا {name}' }))).toBe(CommErrorCode.OCCASION_TEMPLATE_INVALID);
    expect(await codeOf(settings.saveTemplate(s.managerId, 'occasion_birthday', 'ar', { title: 'x', body: 'y' }))).toBe(CommErrorCode.OCCASION_FORBIDDEN);
    expect(await codeOf(settings.saveTemplate(superId, 'nope', 'ar', { title: 'x', body: 'y' }))).toBe(CommErrorCode.OCCASION_NOT_FOUND);
    // The Center renders the new wording, with the placeholders filled.
    expect((await g.templates.render('inbox.occasion_birthday', 'ar', { sender: 'جَوِّد', name: 'س' }))?.body).toBe('كل عام وأنت بخير يا س');
    // Same text again: no new version.
    expect((await settings.saveTemplate(superId, 'occasion_birthday', 'ar', { title: '{sender}', body: 'كل عام وأنت بخير يا {name}' })).version).toBe(2);
  });
});
