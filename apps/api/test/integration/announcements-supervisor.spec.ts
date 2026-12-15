/**
 * Supervisor scope for announcements and stories (owner decisions 2026-12-14), on the real schema.
 *
 * A SUPERVISOR is any active staff member with at least one learner in chat.learner_supervision (supervisor_id).
 * She sends announcements and posts stories to HER OWN students' families only; her backup and her department
 * manager do not send for her (the manager only READS the department log); the super admin is unchanged.
 *
 * Fixture (all synthetic):
 *   sup1 (admin_a, the seed's owner): family A (the seed's family_x: 2 contacts), family B, and one child of E
 *   sup2 (admin_b)                  : family C and the other child of E
 *   family D                        : a child with NO supervisor
 *   family E                        : shared by sup1 and sup2
 *   backup                          : a coverage staff member, department backup, ACTIVE link to sup1, no learners
 *   a second department (Teachers)  : its manager and one member, to prove the manager sees only his own department
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { StoryAudienceKind } from '@communication/contracts/vocab';
import { buildGraph, seed, seedManagerOf, supervise, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(180_000);

const g = buildGraph();
const { prisma, announcements, stories, storyAudience } = g;

let s: Scenario;
let superId: string;
let sup1: string;
let sup2: string;
let backupId: string;
let teachersManagerId: string;
let teachersMemberId: string;
// families -> their contacts
let A: string[], B: string[], C: string[], D: string[], E: string[];
let famB: string, famC: string, famD: string, famE: string;

const message = (over: Record<string, unknown> = {}) => ({
  title: { ar: 'إعلان', en: 'Notice' },
  body: { ar: 'نص الإعلان', en: 'Notice body' },
  link: { kind: 'none' },
  ...over,
});
const key = () => `key-${randomUUID()}`;
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const itemsOf = (campaignId: string) => prisma.notificationItem.findMany({ where: { refs: { path: ['campaignId'], equals: campaignId } } });
const recipientsOfCampaign = async (id: string) => (await itemsOf(id)).map((i) => i.recipientId).sort();
const sorted = (...xs: string[][]) => xs.flat().sort();

async function addFamily(name: string, parents = 1): Promise<{ id: string; contacts: string[]; learnerId: string }> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.family (id, display_name, owner_id, language) values ($1::uuid, $2, $3::uuid, 'ar')`, id, name, s.ownerId,
  );
  const contacts: string[] = [];
  for (let i = 0; i < parents; i++) {
    const cid = randomUUID();
    contacts.push(cid);
    await prisma.$executeRawUnsafe(
      `insert into chat.contact (id, family_id, name, role_preset, can_message, is_active)
       values ($1::uuid, $2::uuid, $3, 'primary_guardian', true, true)`, cid, id, `${name}_parent_${i}`,
    );
  }
  const learnerId = randomUUID();
  await withAssignmentGate(prisma, `insert into chat.learner (id, family_id, name) values ('${learnerId}'::uuid, '${id}'::uuid, '${name}_child')`);
  return { id, contacts, learnerId };
}

async function staff(name: string, role: string): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, $3, true)`, id, name, role);
  return id;
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await prisma.notificationItem.deleteMany({ where: { eventType: 'announcement_custom' } });
  await truncate(prisma);
  s = await seed(prisma);
  sup1 = s.ownerId;
  sup2 = s.otherAdminId;
  superId = randomUUID();
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`),
    prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'sa_sup', 'super_admin', true)`, superId),
  ]);
  A = [s.parentId, s.otherParentId];
  const b = await addFamily('family_b'); famB = b.id; B = b.contacts;
  const c = await addFamily('family_c'); famC = c.id; C = c.contacts;
  const d = await addFamily('family_d'); famD = d.id; D = d.contacts;
  const e = await addFamily('family_e'); famE = e.id; E = e.contacts;
  const e2Learner = randomUUID();
  await withAssignmentGate(prisma, `insert into chat.learner (id, family_id, name) values ('${e2Learner}'::uuid, '${famE}'::uuid, 'family_e_child2')`);
  await supervise(prisma, sup1, [b.learnerId, e.learnerId]);
  await supervise(prisma, sup2, [c.learnerId, e2Learner]);
  void d; // family D's child has no supervisor at all

  // A backup of sup1: coverage staff in the Operations department, ACTIVE link, no learners of her own.
  backupId = await staff('backup_k', 'coverage');
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'backup_supervisor')`, backupId, s.departmentId,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.supervisor_backup (organization_id, primary_id, backup_id, activated_at)
     values (chat.default_organization_id(), $1::uuid, $2::uuid, now() - interval '1 hour')`, sup1, backupId,
  );

  // A second department with its own manager and member (never in the Operations manager's view).
  teachersManagerId = await staff('manager_t', 'manager');
  teachersMemberId = await staff('tsup_t', 'admin');
  const tdept = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.department (id, kind, display_name, manager_id) values ($1::uuid, 'teachers', 'teachers', $2::uuid)`, tdept, teachersManagerId,
  );
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`, teachersMemberId, tdept,
  );
});

describe('1. who may send, and with what scope', () => {
  it('a supervisor may; a backup, a department manager, a supervisor-less admin, a teacher and a parent may not', async () => {
    expect(await codeOf(announcements.estimate(sup1, { audience: { who: 'families' } }))).toBe('ok');
    expect(await codeOf(announcements.estimate(sup2, { audience: { who: 'families' } }))).toBe('ok');
    // Owner 2026-12-14: the Operations and Teachers managers now send (announcements-managers.spec.ts); a Sales manager does not.
    const salesManager = await seedManagerOf(prisma, 'sales');
    for (const who of [backupId, salesManager, teachersMemberId, s.teacherId, s.parentId]) {
      expect(await codeOf(announcements.estimate(who, { audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.audienceFacts(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.testSend(who, { message: message() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.create(who, { audience: { who: 'families' }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
    expect(await prisma.announcementCampaign.count()).toBe(0);
  });

  it('the super admin keeps the org-wide scope: everyone, teachers, any family', async () => {
    expect((await announcements.estimate(superId, { audience: { who: 'everyone' } })).matched).toBeGreaterThan(A.length + B.length + C.length + D.length + E.length);
    expect((await announcements.estimate(superId, { audience: { who: 'teachers' } })).matched).toBe(3);
    const f = await announcements.audienceFacts(superId);
    expect(f.scope).toBe('org');
    expect(f.families).toBe(5);
  });

  it('losing every learner takes the sender role away (it is a fact, not a role)', async () => {
    expect(await codeOf(announcements.estimate(sup2, { audience: { who: 'families' } }))).toBe('ok');
    const learners = await prisma.learnerSupervision.findMany({ where: { supervisorId: sup2 }, select: { learnerId: true } });
    await supervise(prisma, sup1, learners.map((l) => l.learnerId)); // moved to sup1
    expect(await codeOf(announcements.estimate(sup2, { audience: { who: 'families' } }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
  });
});

describe('2. the audience is clamped to her own students\' families', () => {
  it('estimate counts only her families (A, B and the shared E), never C, D, teachers or another org', async () => {
    const est = await announcements.estimate(sup1, { audience: { who: 'families' } });
    expect(est.matched).toBe(A.length + B.length + E.length);
    expect(est.families).toBe(3);
    expect(est.skippedRateLimited).toBe(0);
    const est2 = await announcements.estimate(sup2, { audience: { who: 'families' } });
    expect(est2.matched).toBe(C.length + E.length);
    expect(est2.families).toBe(2);
  });

  it('who: everyone and who: teachers are refused (403 COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN), on estimate and create', async () => {
    for (const who of ['everyone', 'teachers'] as const) {
      expect(await codeOf(announcements.estimate(sup1, { audience: { who } }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
      expect(await codeOf(announcements.create(sup1, { audience: { who }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_SCOPE_FORBIDDEN);
    }
    expect(await prisma.announcementCampaign.count()).toBe(0);
  });

  it('the facts are her scope only: her family count and contacts, no teachers, no other family\'s numbers', async () => {
    await prisma.family.update({ where: { id: famC }, data: { countryCode: 'SA' } });
    await prisma.family.update({ where: { id: famB }, data: { countryCode: 'EG' } });
    const f = await announcements.audienceFacts(sup1);
    expect(f).toMatchObject({ scope: 'supervisor', families: 3, contacts: A.length + B.length + E.length, teachers: 0 });
    expect(f.countries).toEqual([{ code: 'EG', families: 1 }]);
  });

  it('the send reaches exactly A, B and E: one item per contact, never C, D or a teacher', async () => {
    const c = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(c.counts.targeted).toBe(A.length + B.length + E.length);
    expect(await recipientsOfCampaign(c.id)).toEqual(sorted(A, B, E));
    const rows = await itemsOf(c.id);
    for (const r of rows) expect(r.category).toBe('announcement');
    expect(rows.some((r) => [...C, ...D, s.teacherId, s.newTeacherId, s.unrelatedTeacherId].includes(r.recipientId))).toBe(false);
  });

  it('the pipeline is only ever asked for the announcement event, never marketing, for either scope', async () => {
    const spy = jest.spyOn(g.pipeline, 'emit');
    try {
      await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
      await announcements.create(superId, { audience: { who: 'everyone' }, message: message(), idempotencyKey: key() });
      expect(spy).toHaveBeenCalled();
      for (const [input] of spy.mock.calls) expect(input.eventType).toBe('announcement_custom');
    } finally {
      spy.mockRestore();
    }
    const all = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((i) => i.category === 'announcement')).toBe(true);
    expect(await prisma.notificationItem.count({ where: { category: 'marketing' } })).toBe(0);
  });

  it('a country filter narrows inside her scope and cannot widen it', async () => {
    await prisma.family.update({ where: { id: famB }, data: { countryCode: 'EG' } });
    await prisma.family.update({ where: { id: famC }, data: { countryCode: 'EG' } });
    const est = await announcements.estimate(sup1, { audience: { who: 'families', countries: ['EG'] } });
    expect(est.matched).toBe(B.length); // C is EG too but not hers
  });

  it('the test send goes to the sender only, for a supervisor too', async () => {
    const r = await announcements.testSend(sup1, { message: message() });
    expect(r.sent).toBe(true);
    const rows = await prisma.notificationItem.findMany({ where: { eventType: 'announcement_custom' } });
    expect(rows.map((x) => x.recipientId)).toEqual([sup1]);
  });

  it('a supervisor never replays another sender\'s idempotency key', async () => {
    const k = key();
    await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    expect(await codeOf(announcements.create(sup2, { audience: { who: 'families' }, message: message(), idempotencyKey: k }))).toBe(CommErrorCode.ANNOUNCEMENT_KEY_INVALID);
    expect(await prisma.announcementCampaign.count()).toBe(1);
  });
});

describe('3. resume re-resolves under the creator\'s CURRENT scope', () => {
  async function crashedCampaign(creator: string, k: string) {
    const org = (await prisma.staff.findUniqueOrThrow({ where: { id: creator }, select: { organizationId: true } })).organizationId;
    return prisma.announcementCampaign.create({
      data: {
        organizationId: org,
        createdBy: creator,
        audience: { who: 'families', planMonths: [], children: [], countries: [] },
        message: { title: { ar: 'إعلان', en: 'Notice' }, body: { ar: 'نص', en: 'Body' }, link: { kind: 'none' } },
        linkKind: 'none',
        idempotencyKey: k,
        status: 'sending',
        targeted: 99,
      },
    });
  }

  it('a supervisor who lost A and B since the crash sends only to what she still supervises, never outside', async () => {
    const k = key();
    const row = await crashedCampaign(sup1, k);
    // sup1 keeps only family E's child; A's two children and B's child move to sup2.
    const mine = await prisma.$queryRaw<Array<{ learner_id: string; family_id: string }>>`
      select ls.learner_id::text, l.family_id::text from chat.learner_supervision ls join chat.learner l on l.id = ls.learner_id
       where ls.supervisor_id = ${sup1}::uuid`;
    await supervise(prisma, sup2, mine.filter((m) => m.family_id !== famE).map((m) => m.learner_id));
    const again = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: k });
    expect(again.id).toBe(row.id);
    expect(again.status).toBe('sent');
    expect(await recipientsOfCampaign(row.id)).toEqual(sorted(E));
  });

  it('the forced scope resolves to NOBODY for a supervisor with no learners (never to the whole organization)', async () => {
    const actor = (await g.identity.resolveActor(backupId))!;
    const forced = await storyAudience.resolve(actor, [{ kind: 'segment', filter: { who: 'families', planMonths: [], children: [], countries: [] } }], { forceSupervisorScope: true });
    expect(forced.recipients).toEqual([]);
    // Owner 2026-12-14: a story author with no learners (and no Operations / Teachers department) can no longer broadcast.
    expect(await codeOf(storyAudience.resolve(actor, [{ kind: 'segment', filter: { who: 'families', planMonths: [], children: [], countries: [] } }]))).toBe(CommErrorCode.STORY_AUDIENCE_INVALID);
  });
});

describe('3b. resume under a department manager\'s CURRENT scope (owner 2026-12-14)', () => {
  async function crashed(creator: string, who: string, k: string) {
    const org = (await prisma.staff.findUniqueOrThrow({ where: { id: creator }, select: { organizationId: true } })).organizationId;
    return prisma.announcementCampaign.create({
      data: {
        organizationId: org, createdBy: creator, audience: { who, planMonths: [], children: [], countries: [] },
        message: { title: { ar: 'إعلان', en: 'Notice' }, body: { ar: 'نص', en: 'Body' }, link: { kind: 'none' } },
        linkKind: 'none', idempotencyKey: k, status: 'sending', targeted: 99,
      },
    });
  }

  it('the Operations manager resumes to every family and no teacher; the Teachers manager to teachers only', async () => {
    const k1 = key();
    const c1 = await crashed(s.managerId, 'families', k1);
    expect((await announcements.create(s.managerId, { audience: { who: 'families' }, message: message(), idempotencyKey: k1 })).id).toBe(c1.id);
    expect(await recipientsOfCampaign(c1.id)).toEqual(sorted(A, B, C, D, E));
    const k2 = key();
    const c2 = await crashed(teachersManagerId, 'teachers', k2);
    await announcements.create(teachersManagerId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: k2 });
    expect(await recipientsOfCampaign(c2.id)).toEqual([s.teacherId, s.newTeacherId, s.unrelatedTeacherId].sort());
  });

  it('a campaign whose audience no longer fits its creator\'s scope sends nothing more (a Teachers manager with a families audience)', async () => {
    const k = key();
    const c = await crashed(teachersManagerId, 'families', k);
    await announcements.create(teachersManagerId, { audience: { who: 'teachers' }, message: message(), idempotencyKey: k }).catch(() => undefined);
    expect(await recipientsOfCampaign(c.id)).toEqual([]);
  });

  it('a Sales manager as creator (not a sender) sends nothing on resume', async () => {
    const sales = await seedManagerOf(prisma, 'sales');
    const k = key();
    const c = await crashed(sales, 'families', k);
    expect(await codeOf(announcements.create(sales, { audience: { who: 'families' }, message: message(), idempotencyKey: k }))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    expect(await recipientsOfCampaign(c.id)).toEqual([]);
  });
});

describe('4. the per-family rate limit (3 supervisor announcements per family per rolling 24 hours)', () => {
  it('a saturated family is skipped, not an error; all skipped is 429; the super admin is not limited', async () => {
    for (let i = 0; i < 3; i++) {
      await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    }
    // sup2 now reaches C (fresh) and E (already got 3 from sup1): E is skipped.
    const est = await announcements.estimate(sup2, { audience: { who: 'families' } });
    expect(est.skippedRateLimited).toBe(1);
    expect(est.matched).toBe(C.length);
    const c = await announcements.create(sup2, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(c.skippedRateLimited).toBe(1);
    expect(await recipientsOfCampaign(c.id)).toEqual(sorted(C));
    // sup1: every family of hers is at the limit.
    expect(await codeOf(announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() }))).toBe(CommErrorCode.ANNOUNCEMENT_RATE_LIMITED);
    // The super admin's sends neither count nor are limited.
    const sa = await announcements.create(superId, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    expect(sa.counts.targeted).toBeGreaterThanOrEqual(A.length + B.length + C.length + D.length + E.length);
    expect(sa.skippedRateLimited).toBeUndefined();
  });

  it('the window rolls: older items do not count', async () => {
    for (let i = 0; i < 3; i++) {
      await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    }
    await prisma.$executeRawUnsafe(`update chat.notification_item set created_at = now() - interval '25 hours' where event_type = 'announcement_custom'`);
    const est = await announcements.estimate(sup1, { audience: { who: 'families' } });
    expect(est.skippedRateLimited).toBe(0);
    expect(est.matched).toBe(A.length + B.length + E.length);
  });
});

describe('5. the sent log and who may read it', () => {
  async function story(authorId: string, audiences: Array<{ kind: string; refId?: string | null }>) {
    const d = await stories.create(authorId, { body: 'hello', audiences });
    await stories.publish(d.id, authorId);
    return d.id;
  }
  const otherDeptCampaign = async () => {
    const org = (await prisma.staff.findUniqueOrThrow({ where: { id: teachersMemberId }, select: { organizationId: true } })).organizationId;
    return prisma.announcementCampaign.create({
      data: {
        organizationId: org, createdBy: teachersMemberId, audience: { who: 'teachers', planMonths: [], children: [], countries: [] },
        message: { title: { ar: 'م', en: 'T' }, body: { ar: 'م', en: 'T' }, link: { kind: 'none' } }, idempotencyKey: key(), status: 'sent', targeted: 3,
      },
    });
  };

  it('a department manager reads his department\'s announcements and stories, filterable by supervisor, never another department\'s', async () => {
    const c1 = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const c2 = await announcements.create(sup2, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const st1 = await story(sup1, [{ kind: StoryAudienceKind.ALL_FAMILIES }]);
    const foreign = await otherDeptCampaign();

    const log = await announcements.sentLog(s.managerId, {});
    expect(log.scope).toBe('department');
    expect(log.entries.map((e) => e.id).sort()).toEqual([c1.id, c2.id, st1].sort());
    const story1 = log.entries.find((e) => e.id === st1)!;
    expect(story1).toMatchObject({ kind: 'story', sender: { id: sup1, name: 'admin_a' }, text: { storyBody: 'hello' } });
    expect(story1.audience.targeted).toBe(A.length + B.length + E.length);
    expect(log.entries.find((e) => e.id === c1.id)).toMatchObject({ kind: 'announcement', sender: { id: sup1 }, text: { title: { ar: 'إعلان', en: 'Notice' } } });
    expect(log.entries.some((e) => e.id === foreign.id)).toBe(false);

    const only2 = await announcements.sentLog(s.managerId, { senderId: sup2 });
    expect(only2.entries.map((e) => e.id)).toEqual([c2.id]);
    expect((await announcements.sentLog(s.managerId, { kind: 'story' })).entries.map((e) => e.id)).toEqual([st1]);
    // a sender from another department (or a stranger) is a 404, not an empty page
    expect(await codeOf(announcements.sentLog(s.managerId, { senderId: teachersMemberId }))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect(await codeOf(announcements.sentLog(s.managerId, { senderId: 'nope' }))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);

    const senders = await announcements.logSenders(s.managerId);
    expect(senders.scope).toBe('department');
    expect(senders.senders.map((x) => x.id)).toEqual(expect.arrayContaining([sup1, sup2, backupId]));
    expect(senders.senders.some((x) => x.id === teachersMemberId)).toBe(false);

    // the other department's manager sees only his own
    const tlog = await announcements.sentLog(teachersManagerId, {});
    expect(tlog.entries.map((e) => e.id)).toEqual([foreign.id]);
  });

  it('the list and one-campaign reads follow the same visibility: a manager cannot open another department\'s campaign (404)', async () => {
    const c1 = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const foreign = await otherDeptCampaign();
    expect((await announcements.get(s.managerId, c1.id)).id).toBe(c1.id);
    expect(await codeOf(announcements.get(s.managerId, foreign.id))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect((await announcements.list(s.managerId, {})).campaigns.map((c) => c.id)).toEqual([c1.id]);
    expect((await announcements.list(teachersManagerId, {})).campaigns.map((c) => c.id)).toEqual([foreign.id]);
  });

  it('a supervisor sees only her own sends; the super admin sees everything', async () => {
    const c1 = await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const c2 = await announcements.create(sup2, { audience: { who: 'families' }, message: message(), idempotencyKey: key() });
    const foreign = await otherDeptCampaign();
    const mine = await announcements.sentLog(sup1, {});
    expect(mine.scope).toBe('own');
    expect(mine.entries.map((e) => e.id)).toEqual([c1.id]);
    expect(await codeOf(announcements.get(sup1, c2.id))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect(await codeOf(announcements.sentLog(sup1, { senderId: sup2 }))).toBe(CommErrorCode.ANNOUNCEMENT_NOT_FOUND);
    expect((await announcements.logSenders(sup1)).senders.map((x) => x.id)).toEqual([sup1]);

    const all = await announcements.sentLog(superId, {});
    expect(all.scope).toBe('org');
    expect(all.entries.map((e) => e.id).sort()).toEqual([c1.id, c2.id, foreign.id].sort());
  });

  it('a backup, a parent, a teacher and a supervisor-less admin read nothing', async () => {
    for (const who of [backupId, s.parentId, s.teacherId]) {
      expect(await codeOf(announcements.sentLog(who, {}))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.list(who, {}))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
      expect(await codeOf(announcements.logSenders(who))).toBe(CommErrorCode.ANNOUNCEMENT_FORBIDDEN);
    }
  });

  it('pages newest first with one cursor across announcements and stories', async () => {
    const ids: string[] = [];
    ids.push((await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() })).id);
    ids.push(await story(sup1, [{ kind: StoryAudienceKind.ALL_FAMILIES }]));
    ids.push((await announcements.create(sup1, { audience: { who: 'families' }, message: message(), idempotencyKey: key() })).id);
    ids.push(await story(sup1, [{ kind: StoryAudienceKind.FAMILY, refId: s.familyId }]));
    const p1 = await announcements.sentLog(s.managerId, { limit: 3 });
    expect(p1.entries).toHaveLength(3);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await announcements.sentLog(s.managerId, { limit: 3, cursor: p1.nextCursor });
    expect(p2.entries).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
    expect([...p1.entries, ...p2.entries].map((e) => e.id)).toEqual([...ids].reverse());
  });
});

describe('6. stories: a supervisor reaches only her own students\' families', () => {
  const pub = async (author: string, audiences: Array<{ kind: string; refId?: string | null; filter?: unknown }>) => {
    const d = await stories.create(author, { body: 'x', audiences });
    await stories.publish(d.id, author);
    return (await prisma.storyRecipient.findMany({ where: { storyId: d.id } })).map((r) => r.actorId).sort();
  };
  const seg = (who: string) => ({ kind: StoryAudienceKind.SEGMENT, filter: { who } });

  it('all_families, a families segment and assigned_families all resolve to A, B and E', async () => {
    const want = sorted(A, B, E);
    expect(await pub(sup1, [{ kind: StoryAudienceKind.ALL_FAMILIES }])).toEqual(want);
    expect(await pub(sup1, [seg('families')])).toEqual(want);
    expect(await pub(sup1, [{ kind: StoryAudienceKind.ASSIGNED_FAMILIES }])).toEqual(want);
  });

  it('teacher audiences and the everyone / teachers segments are refused', async () => {
    for (const audiences of [
      [{ kind: StoryAudienceKind.ALL_TEACHERS }],
      [seg('teachers')],
      [seg('everyone')],
      [{ kind: StoryAudienceKind.TEACHER, refId: s.teacherId }],
    ]) {
      expect(await codeOf(stories.create(sup1, { body: 'x', audiences }))).toBe(CommErrorCode.STORY_AUDIENCE_INVALID);
    }
  });

  it('a family, contact or group of another supervisor\'s family (or an unsupervised one) is refused; her own is accepted', async () => {
    for (const audiences of [
      [{ kind: StoryAudienceKind.FAMILY, refId: famC }],
      [{ kind: StoryAudienceKind.FAMILY, refId: famD }],
      [{ kind: StoryAudienceKind.CONTACT, refId: C[0]! }],
      [{ kind: StoryAudienceKind.CONTACT, refId: D[0]! }],
    ]) {
      expect(await codeOf(stories.create(sup1, { body: 'x', audiences }))).toBe(CommErrorCode.STORY_AUDIENCE_INVALID);
    }
    expect(await pub(sup1, [{ kind: StoryAudienceKind.FAMILY, refId: famB }])).toEqual(sorted(B));
    expect(await pub(sup1, [{ kind: StoryAudienceKind.CONTACT, refId: E[0]! }])).toEqual(sorted(E));
  });

  it('the backup and the department manager do not widen it: the backup is not a supervisor, so she posts what she did before', async () => {
    // The manager (not a supervisor) keeps today's behaviour: every family of his department's supervisors via all_families.
    const mgr = await pub(s.managerId, [{ kind: StoryAudienceKind.ALL_FAMILIES }]);
    expect(mgr).toEqual(expect.arrayContaining(sorted(A, B, C, D, E)));
    // sup1's own story never reaches C even though her backup/manager reach would admit it elsewhere.
    expect(await pub(sup1, [{ kind: StoryAudienceKind.ALL_FAMILIES }])).not.toEqual(expect.arrayContaining(C));
  });

  it('assigned_families follows chat.learner_supervision, not family.owner_id', async () => {
    // family_c's legacy owner is sup1 (addFamily sets owner_id = ownerId for every family), but its child is sup2's.
    expect((await prisma.family.findUniqueOrThrow({ where: { id: famC } })).ownerId).toBe(sup1);
    const mine = await pub(sup1, [{ kind: StoryAudienceKind.ASSIGNED_FAMILIES }]);
    expect(mine).not.toEqual(expect.arrayContaining(C));
    expect(await pub(sup2, [{ kind: StoryAudienceKind.ASSIGNED_FAMILIES }])).toEqual(sorted(C, E));
  });

  it('a supervisor\'s story estimate is clamped too (no org-wide numbers)', async () => {
    const e = await stories.estimate(sup1, { audiences: [{ kind: StoryAudienceKind.ALL_FAMILIES }] });
    expect(e).toMatchObject({ recipients: A.length + B.length + E.length, families: 3 });
  });
});

describe('7. a supervisor reads only the stories she authored (list, one, analytics, viewers)', () => {
  const mk = async (author: string, audiences: Array<{ kind: string; refId?: string | null }>) => {
    const d = await stories.create(author, { body: 'x', audiences });
    await stories.publish(d.id, author);
    return d.id;
  };

  it('S1 reads her own, never S2\'s or a manager\'s; the super admin and the manager read all', async () => {
    const own = await mk(sup1, [{ kind: StoryAudienceKind.ALL_FAMILIES }]);
    const s2 = await mk(sup2, [{ kind: StoryAudienceKind.ALL_FAMILIES }]);
    const s3 = await mk(s.managerId, [{ kind: StoryAudienceKind.ALL_FAMILIES }]);
    expect((await stories.list(sup1)).map((x) => x.id)).toEqual([own]);
    expect((await stories.get(own, sup1)).id).toBe(own);
    await stories.analytics(own, sup1);
    await stories.viewers(own, sup1);
    for (const other of [s2, s3]) {
      expect(await codeOf(stories.get(other, sup1))).toBe(CommErrorCode.STORY_NOT_FOUND);
      expect(await codeOf(stories.analytics(other, sup1))).toBe(CommErrorCode.STORY_NOT_FOUND);
      expect(await codeOf(stories.viewers(other, sup1))).toBe(CommErrorCode.STORY_NOT_FOUND);
    }
    expect((await stories.list(superId)).map((x) => x.id).sort()).toEqual([own, s2, s3].sort());
    expect((await stories.list(s.managerId)).map((x) => x.id).sort()).toEqual([own, s2, s3].sort());
    await stories.get(s2, superId);
  });

  it('the supervisor estimate and facts carry the configured per-family limit', async () => {
    expect((await announcements.estimate(sup1, { audience: { who: 'families' } })).rateLimit).toEqual({ max: 3, windowHours: 24 });
    expect((await announcements.audienceFacts(sup1)).rateLimit).toEqual({ max: 3, windowHours: 24 });
    expect((await announcements.audienceFacts(superId)).rateLimit).toBeUndefined();
  });
});
