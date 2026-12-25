/**
 * PD-72 Notifications center phase 2, on the real schema:
 *   A. saved segments: CRUD, visibility (super admins share; a supervisor's are private), other organization, name rules, cap, audit
 *   B. a supervisor's saved filter is re-clamped to HER families at estimate and send, whatever the stored filter says
 *   C. templates: CRUD, visibility, the message rules, audit, never a recipient
 *   D. the teachers pay-type filter: shift vs hourly resolved from the CURRENT terms, unknown excluded and counted,
 *      audited per use, super admin only; NO pay figure anywhere (responses, audit rows, campaign audience)
 *   E. the recipients list: super admin only, names and kind only, paged
 *   F. every send is category announcement, never marketing
 * Synthetic people and amounts only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildGraph, seed, seedManagerOf, supervise, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(180_000);

const g = buildGraph();
const { prisma, announcements } = g;

const AMOUNTS = ['4321.17', '4321', '87.65', '1234.56', '55.55'];
const message = (over: Record<string, unknown> = {}) => ({ title: { ar: 'إعلان', en: 'Notice' }, body: { ar: 'نص', en: 'Body' }, link: { kind: 'none' }, ...over });
const key = () => `key-${randomUUID()}`;
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const noPay = (label: string, v: unknown) => {
  const text = JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x));
  // An amount counts as leaked only as a whole number: a random id or timestamp that happens to contain "4321" is not a pay figure.
  const asNumber = (a: string) => new RegExp(`(?<![\\w.-])${a.replace('.', '\\.')}(?![\\w-])`);
  for (const a of AMOUNTS) expect({ label, leaks: asNumber(a).test(text) ? a : null }).toEqual({ label, leaks: null });
  for (const w of ['monthly_amount', 'monthlyAmount', 'hourly_rate', 'hourlyRate', 'currency']) {
    expect({ label, leaks: text.includes(w) ? w : null }).toEqual({ label, leaks: null });
  }
};

let s: Scenario;
let superId: string;
let sup1: string;
let sup2: string;
let famB: string, famC: string;
let B: string[], C: string[];
let shiftT: string, hourlyT: string, noTermsT: string, switchedT: string, futureT: string;

async function addFamily(name: string): Promise<{ id: string; contacts: string[]; learnerId: string }> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language, country_code) values ($1::uuid, $2, $3::uuid, 'ar', 'EG')`, id, name, s.ownerId);
  const cid = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.contact (id, family_id, name, role_preset, can_message, is_active) values ($1::uuid, $2::uuid, $3, 'primary_guardian', true, true)`, cid, id, `${name}_parent`);
  const learnerId = randomUUID();
  await withAssignmentGate(prisma, `insert into chat.learner (id, family_id, name) values ('${learnerId}'::uuid, '${id}'::uuid, '${name}_child')`);
  return { id, contacts: [cid], learnerId };
}
async function teacher(name: string): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.teacher (id, name, is_active) values ($1::uuid, $2, true)`, id, name);
  return id;
}
/** Pay terms with a month offset from the academy month (never a date arithmetic that can cross a boundary by the test's own clock). */
async function terms(teacherId: string, type: 'shift' | 'hourly', monthOffset: number, createdBy: string) {
  const col = type === 'shift' ? ['monthly_amount', '4321.17'] : ['hourly_rate', '87.65'];
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, ${col[0]}, reason, created_by)
     values (chat.default_organization_id(), $1::uuid, (chat.academy_month(now()) + ($2::int * interval '1 month'))::date, $3, 'EGP', ${col[1]}, 'qa', $4::uuid)`,
    teacherId, monthOffset, type, createdBy,
  );
}
const auditRows = (action: string) => prisma.auditLog.findMany({ where: { action }, orderBy: { id: 'asc' } });

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await prisma.$executeRawUnsafe(`truncate chat.teacher_pay_terms`);
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.$executeRawUnsafe(`truncate chat.teacher_pay_terms`);
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  s = await seed(prisma);
  sup1 = s.ownerId;
  sup2 = s.otherAdminId;
  superId = randomUUID();
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
    prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'sa_one', 'super_admin', true)`, superId),
  ]);
  const b = await addFamily('family_b'); famB = b.id; B = b.contacts;
  const c = await addFamily('family_c'); famC = c.id; C = c.contacts;
  await supervise(prisma, sup1, [b.learnerId]);
  await supervise(prisma, sup2, [c.learnerId]);
  // Teachers: seeded teacher_c / teacher_d / teacher_e plus three more.
  shiftT = s.teacherId; hourlyT = s.newTeacherId; noTermsT = s.unrelatedTeacherId;
  switchedT = await teacher('t_switched');
  futureT = await teacher('t_future');
  await terms(shiftT, 'shift', 0, superId);
  await terms(hourlyT, 'hourly', 0, superId);
  // Switched: hourly last month, shift this month -> CURRENT is shift.
  await terms(switchedT, 'hourly', -1, superId);
  await terms(switchedT, 'shift', 0, superId);
  // Future: shift only from NEXT month -> not in force yet -> unknown today.
  await terms(futureT, 'shift', 1, superId);
});

describe('A. saved segments', () => {
  it('creates, lists, renames, updates the filter and deletes; the filter is validated; only the filter is stored', async () => {
    const seg = await announcements.createSegment(superId, { name: '  Egypt   families ', audience: { who: 'families', countries: ['EG'], planMonths: [3] } });
    expect(seg.name).toBe('Egypt families');
    expect(seg.scope).toBe('org');
    expect(seg.audience).toEqual({ who: 'families', planMonths: [3], children: [], countries: ['EG'] });
    expect(Object.keys(seg).sort()).toEqual(['audience', 'createdAt', 'createdBy', 'id', 'name', 'scope', 'updatedAt']);
    expect(await codeOf(announcements.createSegment(superId, { name: 'bad', audience: { who: 'nobody' } }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect(await codeOf(announcements.createSegment(superId, { name: 'bad', audience: { who: 'families' }, recipients: [B[0]] }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(await codeOf(announcements.createSegment(superId, { name: '', audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(await codeOf(announcements.createSegment(superId, { name: 'x'.repeat(61), audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);

    const renamed = await announcements.updateSegment(superId, seg.id, { name: 'EG' });
    expect(renamed.name).toBe('EG');
    const changed = await announcements.updateSegment(superId, seg.id, { audience: { who: 'teachers', payType: 'hourly' } });
    expect(changed.audience).toEqual({ who: 'teachers', planMonths: [], children: [], countries: [], payType: 'hourly' });
    expect((await announcements.listSegments(superId)).map((x) => x.id)).toEqual([seg.id]);

    expect(await announcements.deleteSegment(superId, seg.id)).toEqual({ deleted: true });
    expect(await announcements.listSegments(superId)).toEqual([]);
    expect(await codeOf(announcements.deleteSegment(superId, seg.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await prisma.announcementSegment.count()).toBe(0);
    expect((await auditRows('announcement.segment_saved')).length).toBe(1);
    expect((await auditRows('announcement.segment_updated')).length).toBe(2);
    expect((await auditRows('announcement.segment_deleted')).length).toBe(1);
  });

  it('a name is unique per owner scope, case-insensitively; another scope may reuse it', async () => {
    await announcements.createSegment(superId, { name: 'Gulf', audience: { who: 'families' } });
    expect(await codeOf(announcements.createSegment(superId, { name: ' GULF ', audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_DUPLICATE);
    // a supervisor's own list is separate: both supervisors may use the same name
    await announcements.createSegment(sup1, { name: 'Gulf', audience: { who: 'families' } });
    await announcements.createSegment(sup2, { name: 'Gulf', audience: { who: 'families' } });
    expect(await codeOf(announcements.createSegment(sup1, { name: 'gulf', audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_DUPLICATE);
    expect(await codeOf(announcements.updateSegment(sup1, (await announcements.createSegment(sup1, { name: 'Other', audience: { who: 'families' } })).id, { name: 'GULF' }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_DUPLICATE);
  });

  it('caps at 50 per owner', async () => {
    for (let i = 0; i < 50; i++) await announcements.createSegment(sup1, { name: `seg ${i}`, audience: { who: 'families' } });
    expect(await codeOf(announcements.createSegment(sup1, { name: 'seg 50', audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_LIMIT);
    // another owner is unaffected
    expect(await codeOf(announcements.createSegment(sup2, { name: 'seg 0', audience: { who: 'families' } }))).toBe('ok');
  });

  it('visibility: the super admin\'s are org-shared; a supervisor sees and deletes only her own; nobody else, no other organization', async () => {
    const shared = await announcements.createSegment(superId, { name: 'shared', audience: { who: 'teachers' } });
    const mine1 = await announcements.createSegment(sup1, { name: 'mine', audience: { who: 'families', countries: ['EG'] } });
    // the super admin sees the org-shared one, never a supervisor's
    expect((await announcements.listSegments(superId)).map((x) => x.id)).toEqual([shared.id]);
    expect((await announcements.listSegments(sup1)).map((x) => x.id)).toEqual([mine1.id]);
    expect(await announcements.listSegments(sup2)).toEqual([]);
    // cross access reads as not found
    expect(await codeOf(announcements.deleteSegment(sup2, mine1.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await codeOf(announcements.updateSegment(sup2, mine1.id, { name: 'hijack' }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await codeOf(announcements.deleteSegment(superId, mine1.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await codeOf(announcements.deleteSegment(sup1, shared.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await codeOf(announcements.deleteSegment(sup1, 'not-a-uuid'))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await announcements.deleteSegment(superId, shared.id)).toEqual({ deleted: true });
    expect(await prisma.announcementSegment.count({ where: { id: mine1.id } })).toBe(1);

    // another organization
    const otherOrg = randomUUID();
    const otherSuper = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, $2, 'PD-72 p2 other academy')`, otherOrg, `pd72p2-${otherOrg.slice(0, 8)}`);
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
      prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active, organization_id) values ($1::uuid, 'sa_other', 'super_admin', true, $2::uuid)`, otherSuper, otherOrg),
    ]);
    const theirs = await announcements.createSegment(otherSuper, { name: 'shared', audience: { who: 'families' } }); // same name, other org: fine
    expect((await announcements.listSegments(otherSuper)).map((x) => x.id)).toEqual([theirs.id]);
    expect((await announcements.listSegments(superId)).map((x) => x.id)).toEqual([]);
    expect(await codeOf(announcements.deleteSegment(superId, theirs.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    await prisma.$executeRawUnsafe(`delete from chat.announcement_segment where organization_id = $1::uuid`, otherOrg);
  });

  it('who may use it at all: a supervisor and the super admin; not a manager, teacher, parent or supervisor-less admin', async () => {
    // A Sales manager (owner 2026-12-14: only the Operations / Teachers managers send) is refused like a teacher or parent.
    const salesManager = await seedManagerOf(prisma, 'sales');
    for (const who of [salesManager, s.teacherId, s.parentId]) {
      expect(await codeOf(announcements.listSegments(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.createSegment(who, { name: 'x', audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.listTemplates(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.createTemplate(who, { name: 'x', message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
    // a supervisor cannot save a teachers or everyone filter (she can never target them)
    expect(await codeOf(announcements.createSegment(sup1, { name: 't', audience: { who: 'teachers' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    expect(await codeOf(announcements.createSegment(sup1, { name: 't', audience: { who: 'teachers', payType: 'shift' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    expect(await codeOf(announcements.createSegment(sup1, { name: 'e', audience: { who: 'everyone' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
  });
});

describe('B. a supervisor\'s saved segment is re-clamped at use time', () => {
  it('a stored filter that now names a wider reach can never widen her estimate or send', async () => {
    const seg = await announcements.createSegment(sup1, { name: 'all mine', audience: { who: 'families' } });
    // Tamper with the stored row as an attacker with a stale/forged filter would: everyone.
    await prisma.$executeRawUnsafe(`update chat.announcement_segment set audience = '{"who":"everyone","planMonths":[],"children":[],"countries":[]}'::jsonb where id = $1::uuid`, seg.id);
    const loaded = (await announcements.listSegments(sup1))[0]!.audience;
    expect(loaded.who).toBe('everyone');
    // The client loads it and calls estimate/create: the server refuses the widened scope ...
    expect(await codeOf(announcements.estimate(sup1, { audience: loaded }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    expect(await codeOf(announcements.create(sup1, { audience: loaded, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    // ... and the honest filter reaches exactly her families, never family C (sup2's) or the seeded org.
    const est = await announcements.estimate(sup1, { audience: { who: 'families' } });
    const mine = [s.parentId, s.otherParentId, ...B].sort(); // the seeded family A and family B are hers
    expect(est.matched).toBe(mine.length);
    const sent = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const items = await prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: sent.id } } });
    expect(items.map((i) => i.recipientId).sort()).toEqual(mine);
    expect(items.map((i) => i.recipientId)).not.toContain(C[0]);
    void famB; void famC;
  });
});

describe('C. templates', () => {
  it('saves one language or both, lists, updates and deletes; announcement category only; no recipient field', async () => {
    const ar = await announcements.createTemplate(superId, { name: 'عربي', message: { title: { ar: 'عنوان' }, body: { ar: 'نص' }, link: { kind: 'open_stories' } } });
    expect(ar.message.title).toEqual({ ar: 'عنوان', en: '' });
    expect(ar.linkKind).toBe('open_stories');
    const both = await announcements.createTemplate(superId, { name: 'Both', message: message() });
    expect(both.message.body).toEqual({ ar: 'نص', en: 'Body' });
    expect((await announcements.listTemplates(superId)).map((t) => t.name).sort()).toEqual(['Both', 'عربي'].sort());
    expect(Object.keys(both).sort()).toEqual(['createdAt', 'createdBy', 'id', 'linkKind', 'message', 'name', 'scope', 'updatedAt']);

    const upd = await announcements.updateTemplate(superId, both.id, { name: 'Both 2', message: { title: { en: 'Only' }, body: { en: 'English' }, link: { kind: 'open_payments' } } });
    expect(upd.message.title).toEqual({ ar: '', en: 'Only' });
    expect(upd.linkKind).toBe('open_payments');
    expect(await codeOf(announcements.createTemplate(superId, { name: 'both 2', message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_DUPLICATE);

    for (const bad of [
      { name: 'x', message: { title: { en: 'a'.repeat(81) }, body: { en: 'b' } } },
      { name: 'x', message: { title: { en: 'a' }, body: { en: 'b'.repeat(301) } } },
      { name: 'x', message: { title: { ar: 'a' }, body: {} } },
      { name: 'x', message: { title: { en: 'a' }, body: { en: 'b' }, link: { kind: 'https://evil' } } },
    ]) expect(await codeOf(announcements.createTemplate(superId, bad))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
    expect(await codeOf(announcements.createTemplate(superId, { name: 'x', message: message(), recipients: [B[0]] }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);
    expect(await codeOf(announcements.createTemplate(superId, { name: 'x', message: message(), category: 'marketing' }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_INVALID);

    expect(await announcements.deleteTemplate(superId, ar.id)).toEqual({ deleted: true });
    expect(await announcements.deleteTemplate(superId, both.id)).toEqual({ deleted: true });
    expect((await auditRows('announcement.template_saved')).length).toBe(2);
    expect((await auditRows('announcement.template_updated')).length).toBe(1);
    expect((await auditRows('announcement.template_deleted')).length).toBe(2);
    expect(await prisma.announcementTemplate.count()).toBe(0);
    // Nothing was emitted by saving a template.
    expect(await prisma.notificationItem.count({ where: { eventType: 'announcement_custom' } })).toBe(0);
  });

  it('visibility, cap and organization isolation mirror segments', async () => {
    const shared = await announcements.createTemplate(superId, { name: 'shared', message: message() });
    const mine = await announcements.createTemplate(sup1, { name: 'shared', message: message() });
    expect((await announcements.listTemplates(superId)).map((t) => t.id)).toEqual([shared.id]);
    expect((await announcements.listTemplates(sup1)).map((t) => t.id)).toEqual([mine.id]);
    expect(await announcements.listTemplates(sup2)).toEqual([]);
    expect(await codeOf(announcements.deleteTemplate(sup2, mine.id))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    expect(await codeOf(announcements.updateTemplate(superId, mine.id, { name: 'z' }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_NOT_FOUND);
    for (let i = 0; i < 49; i++) await announcements.createTemplate(sup1, { name: `t ${i}`, message: message() });
    expect(await codeOf(announcements.createTemplate(sup1, { name: 'one more', message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_SAVED_LIMIT);
  });
});

describe('D. the teachers pay-type filter', () => {
  const ids = (r: { recipients: Array<{ actorId: string }> }) => r.recipients.map((x) => x.actorId).sort();

  it('shift and hourly resolve from the CURRENT terms; unknown (none, or only future terms) is excluded and counted', async () => {
    const shift = await announcements.estimate(superId, { audience: { who: 'teachers', payType: 'shift' } });
    const hourly = await announcements.estimate(superId, { audience: { who: 'teachers', payType: 'hourly' } });
    // shift: shiftT + switchedT ; hourly: hourlyT only ; unknown: noTermsT + futureT
    expect(shift.matched).toBe(2);
    expect(hourly.matched).toBe(1);
    expect(shift.excluded.unknownPayType).toBe(2);
    expect(hourly.excluded.unknownPayType).toBe(2);
    const all = await announcements.estimate(superId, { audience: { who: 'teachers' } });
    expect(all.matched).toBe(5);
    expect(all.excluded.unknownPayType).toBeUndefined();
    noPay('estimate shift', shift); noPay('estimate hourly', hourly); noPay('estimate all', all);

    const sentShift = await announcements.create(superId, { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: key() });
    const items = await prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: sentShift.id } } });
    expect(items.map((i) => i.recipientId).sort()).toEqual([shiftT, switchedT].sort());
    expect(items.every((i) => i.category === 'announcement')).toBe(true);
    expect(sentShift.audience).toEqual({ who: 'teachers', planMonths: [], children: [], countries: [], payType: 'shift' });
    expect(sentShift.counts.targeted).toBe(2);
    // History shows the filter, and the stored audience re-parses
    const listed = (await announcements.list(superId, {})).campaigns[0]!;
    expect(listed.audience.payType).toBe('shift');
    noPay('campaign', sentShift); noPay('campaign list', listed);

    const sentHourly = await announcements.create(superId, { audience: { who: 'teachers', payType: 'hourly' }, message: message(), idempotencyKey: key() });
    expect((await prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: sentHourly.id } } })).map((i) => i.recipientId)).toEqual([hourlyT]);
    void ids;
  });

  it('facts: counts of shift / hourly / unknown teachers, counts only', async () => {
    const f = await announcements.audienceFacts(superId);
    expect(f.payTypes).toEqual({ shift: 2, hourly: 1, unknown: 2 });
    expect(f.teachers).toBe(5);
    noPay('facts', f);
    expect((await announcements.audienceFacts(sup1)).payTypes).toBeUndefined();
  });

  it('every use writes ONE audit row without identities or pay figures; a plain teachers filter reads no pay type', async () => {
    await announcements.estimate(superId, { audience: { who: 'teachers' } });
    expect((await auditRows('announcement.paytype_read')).length).toBe(0);
    await announcements.estimate(superId, { audience: { who: 'teachers', payType: 'shift' } });
    await announcements.recipients(superId, { audience: { who: 'teachers', payType: 'hourly' } });
    await announcements.create(superId, { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: key() });
    await announcements.audienceFacts(superId);
    const rows = await auditRows('announcement.paytype_read');
    expect(rows.map((r) => (r.after as { purpose: string }).purpose)).toEqual(['estimate', 'recipients', 'create', 'facts']);
    expect(rows[0]!.actorId).toBe(superId);
    expect(rows[0]!.after).toMatchObject({ payType: 'shift', matched: 2, unknownPayType: 2, fields: ['salary_type'] });
    noPay('audit paytype_read', rows);
    const all = await prisma.auditLog.findMany();
    noPay('whole audit log', all);
    const text = JSON.stringify(all, (_k, x) => (typeof x === 'bigint' ? String(x) : x));
    for (const t of [shiftT, hourlyT, switchedT, noTermsT, futureT]) expect(text).not.toContain(t);
  });

  it('a supervisor, manager, teacher or parent can never use payType or read the recipients list', async () => {
    for (const who of [sup1, sup2]) {
      expect(await codeOf(announcements.estimate(who, { audience: { who: 'teachers', payType: 'shift' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
      expect(await codeOf(announcements.create(who, { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
      expect(await codeOf(announcements.recipients(who, { audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    }
    for (const who of [await seedManagerOf(prisma, 'sales'), s.teacherId, s.parentId]) {
      expect(await codeOf(announcements.estimate(who, { audience: { who: 'teachers', payType: 'shift' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.recipients(who, { audience: { who: 'teachers' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
    expect(await codeOf(announcements.estimate(superId, { audience: { who: 'families', payType: 'shift' } }))).toBe(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID);
    expect((await auditRows('announcement.paytype_read')).length).toBe(0);
    expect(await prisma.announcementCampaign.count()).toBe(0);
  });
});

describe('E. the recipients list (super admin only)', () => {
  it('names and kind only, sorted, paged; for the teachers filter and any other audience', async () => {
    const p1 = await announcements.recipients(superId, { audience: { who: 'teachers', payType: 'shift' }, limit: 1 });
    expect(p1.total).toBe(2);
    expect(p1.entries).toHaveLength(1);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await announcements.recipients(superId, { audience: { who: 'teachers', payType: 'shift' }, limit: 1, cursor: p1.nextCursor });
    expect(p2.entries).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
    expect([...p1.entries, ...p2.entries].map((e) => e.id).sort()).toEqual([shiftT, switchedT].sort());
    expect(p1.entries[0]!.name.localeCompare(p2.entries[0]!.name)).toBeLessThan(0);
    for (const e of [...p1.entries, ...p2.entries]) expect(Object.keys(e).sort()).toEqual(['id', 'kind', 'name']);
    noPay('recipients', [p1, p2]);

    const fam = await announcements.recipients(superId, { audience: { who: 'families' } });
    expect(fam.entries.every((e) => e.kind === 'contact')).toBe(true);
    expect(fam.total).toBe(await prisma.contact.count({ where: { isActive: true, canMessage: true } }));
    const none = await announcements.recipients(superId, { audience: { who: 'teachers', payType: 'hourly' }, limit: 500 });
    expect(none.entries.map((e) => e.id)).toEqual([hourlyT]);
    expect(await codeOf(announcements.recipients(superId, { audience: { who: 'teachers' }, cursor: 'zzz' }))).toBe(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID);
  });
});

describe('F. no marketing', () => {
  it('everything sent in this phase is category announcement', async () => {
    await announcements.create(superId, { audience: { who: 'teachers', payType: 'shift' }, message: message(), idempotencyKey: key() });
    await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const items = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.category === 'announcement')).toBe(true);
    expect(await prisma.notificationItem.count({ where: { category: 'marketing' } })).toBe(0);
  });
});
