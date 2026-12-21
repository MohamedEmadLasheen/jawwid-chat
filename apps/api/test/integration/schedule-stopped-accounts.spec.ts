/**
 * Stopping a family's account takes its coming lessons off the schedule (owner, 2026-12-20; migration 20261225220000).
 *
 *   1. suspended: lessons from the stop on are off, earlier ones and those with an outcome stay, nothing is deleted
 *   2. reactivated: nothing comes back until the hold is released (a supervisor's choice, a later screen)
 *   3. deactivated long ago (e.g. the 19 Nov account): covered too
 *   4. a second open parent account keeps the family on the schedule; another family is untouched
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from '@platform/auth/password';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate, withAssignmentGate } from './harness';

jest.setTimeout(300_000);

const PASSWORD = 'stopped-accounts-spec-password-1';
const DOMAIN = 'stopacct.qa.jawwid.test';
const g = buildGraph();
let orgId: string;
let m: SeedManifest;
let adminStaffId: string;
let teacherId: string;
let day = 0;

type Purge = { deleted: boolean; blockers: Array<{ code: string }> };
const purge = async (accountId: string) =>
  (await g.prisma.$queryRaw<Array<{ r: Purge }>>`select chat.account_purge(${accountId}::uuid, ${adminStaffId}::uuid, 'test account') as r`)[0]!.r;

const FROM = new Date(Date.now() - 20 * 86_400_000).toISOString();
const TO = new Date(Date.now() + 60 * 86_400_000).toISOString();
/** The lessons the calendar draws (every status but void), for a window around today. */
const drawn = async (): Promise<string[]> =>
  (await g.prisma.$queryRaw<Array<{ id: string }>>`select id::text from chat.calendar_lessons(${orgId}::uuid, null, ${FROM}::timestamptz, ${TO}::timestamptz)`).map((r) => r.id);

/** A lesson `offsetDays` from today at a distinct hour, written with the guards off (the fixture is the 'before'). */
async function lessonFor(learnerId: string, offsetDays: number, outcome: string | null = null): Promise<string> {
  const id = randomUUID();
  const start = new Date(Date.now() + offsetDays * 86_400_000);
  start.setUTCHours(6 + (day++ % 10), 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60_000);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    await tx.$executeRawUnsafe(
      outcome
        ? `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, outcome, outcome_by_kind, outcome_by, outcome_at, created_by_kind, apology_timing)
           values ('${id}', '${orgId}', '${learnerId}', '${teacherId}', 'regular', '${start.toISOString()}', '${end.toISOString()}', '${outcome}', 'staff', '${adminStaffId}', now(), 'system', ${outcome === 'student_apology' ? "'before_start'" : 'null'})`
        : `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind)
           values ('${id}', '${orgId}', '${learnerId}', '${teacherId}', 'regular', '${start.toISOString()}', '${end.toISOString()}', 'system')`,
    );
  });
  return id;
}

/** A family with an account, a contact and one child (no money, so nothing blocks its deletion). */
async function newFamily(tag: string) {
  const account = await g.prisma.account.create({ data: { organizationId: orgId, subject: `parent.${tag}@${DOMAIN}`, kind: 'family', status: 'active', isActive: true } });
  await g.prisma.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
  const family = await g.prisma.family.create({ data: { organizationId: orgId, displayName: `Family ${tag}`, ownerId: m.supervisors[0]!.id, language: 'ar' } });
  const contact = await g.prisma.contact.create({
    data: { organizationId: orgId, familyId: family.id, name: `Parent ${tag}`, relationship: 'parent', rolePreset: 'primary_guardian', canMessage: true, canViewProgress: true, canManageSchedule: true, canManageBilling: true, canManageContacts: true, canCancel: true, accountId: account.id },
  });
  await g.prisma.family.update({ where: { id: family.id }, data: { primaryContactId: contact.id } });
  const learnerId = randomUUID();
  await withAssignmentGate(
    g.prisma,
    `insert into chat.learner (id, organization_id, family_id, name, teacher_id) values ('${learnerId}'::uuid, '${orgId}'::uuid, '${family.id}'::uuid, 'Child ${tag}', '${teacherId}'::uuid)`,
  );
  const learner = { id: learnerId };
  return { account, family, contact, learner };
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'stopacct-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'stopacct-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'stopacct-${orgId.slice(0, 8)}', 'Stopped accounts QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    const s = await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
    adminStaffId = s.id;
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: true });
  teacherId = m.teachers[0]!.id;
});

afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'stopacct-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'stopacct-%'`);
  await g.prisma.$disconnect();
});

const stop = (id: string, status: 'suspended' | 'deactivated', at: string) =>
  g.prisma.$executeRawUnsafe(`update chat.account set status = '${status}', is_active = false, deactivated_at = ${at} where id = '${id}'::uuid`);
const reactivate = (id: string) =>
  g.prisma.$executeRawUnsafe(`update chat.account set status = 'active', is_active = true, deactivated_at = null where id = '${id}'::uuid`);
const total = async (learnerId: string) =>
  Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(`select count(*) n from chat.lesson where learner_id = '${learnerId}'::uuid`))[0]!.n);

describe('a stopped family account', () => {
  it('takes the coming lessons off the schedule from the stop, keeps earlier and taught ones, and a reactivation alone does not bring them back', async () => {
    const f = await newFamily('susp');
    const other = await newFamily('other');
    const before = await lessonFor(f.learner.id, -4);
    const held = await lessonFor(f.learner.id, -3, 'held');
    const soon = await lessonFor(f.learner.id, 2);
    const later = await lessonFor(f.learner.id, 9);
    const apology = await lessonFor(f.learner.id, 5, 'student_apology');
    const mine = await lessonFor(other.learner.id, 3);
    expect(await drawn()).toEqual(expect.arrayContaining([before, held, soon, later, apology, mine]));

    await stop(f.account.id, 'suspended', `now() - interval '1 day'`);
    const after = await drawn();
    expect(after).toEqual(expect.arrayContaining([before, held, mine]));
    expect(after).not.toContain(apology);
    expect(after).not.toContain(soon);
    expect(after).not.toContain(later);
    // Nothing is deleted.
    expect(await total(f.learner.id)).toBe(5);

    // Reactivating the account alone brings nothing back: a supervisor decides first (a later screen releases the hold).
    await reactivate(f.account.id);
    const reopened = await drawn();
    expect(reopened).toEqual(expect.arrayContaining([before, held, mine]));
    expect(reopened).not.toContain(apology);
    expect(reopened).not.toContain(soon);
    expect(reopened).not.toContain(later);
    expect(await total(f.learner.id)).toBe(5);

    // Releasing the hold (what that decision will do) restores them.
    await g.prisma.$executeRawUnsafe(`update chat.family_schedule_hold set released_at = now(), decision = 'continue' where family_id = '${f.family.id}'::uuid and released_at is null`);
    expect(await drawn()).toEqual(expect.arrayContaining([before, held, soon, later, apology, mine]));
  });

  it('hides the coming lessons that already carry an apology, and keeps the ones that were really taught', async () => {
    const f = await newFamily('apology');
    const apology = await lessonFor(f.learner.id, 3, 'student_apology');
    const teacherApology = await lessonFor(f.learner.id, 4, 'teacher_apology');
    const taught = await lessonFor(f.learner.id, -2, 'held');
    const noShow = await lessonFor(f.learner.id, -1, 'student_no_show');
    expect(await drawn()).toEqual(expect.arrayContaining([apology, teacherApology, taught, noShow]));
    await stop(f.account.id, 'suspended', `now() - interval '3 days'`);
    const after = await drawn();
    expect(after).toEqual(expect.arrayContaining([taught, noShow]));
    expect(after).not.toContain(apology);
    expect(after).not.toContain(teacherApology);
    expect(await total(f.learner.id)).toBe(4);
  });

  it('covers an account deactivated long ago, from the day it was stopped', async () => {
    const f = await newFamily('old');
    const wasThen = await lessonFor(f.learner.id, -15);
    const wasAfter = await lessonFor(f.learner.id, -6);
    const future = await lessonFor(f.learner.id, 12);
    await stop(f.account.id, 'deactivated', `now() - interval '10 days'`);
    const now = await drawn();
    expect(now).toContain(wasThen);
    expect(now).not.toContain(wasAfter);
    expect(now).not.toContain(future);
  });

  it('keeps the schedule when another parent account of the family is still open', async () => {
    const f = await newFamily('two');
    const second = await g.prisma.account.create({ data: { organizationId: orgId, subject: `parent2.two@${DOMAIN}`, kind: 'family', status: 'active', isActive: true } });
    await g.prisma.contact.create({
      data: { organizationId: orgId, familyId: f.family.id, name: 'Parent two b', relationship: 'parent', rolePreset: 'billing_authorized', canMessage: true, canViewProgress: true, canManageSchedule: false, canManageBilling: false, canManageContacts: false, canCancel: false, accountId: second.id },
    });
    const lesson = await lessonFor(f.learner.id, 4);
    await stop(f.account.id, 'suspended', 'now()');
    expect(await drawn()).toContain(lesson);
    await stop(second.id, 'suspended', 'now()');
    expect(await drawn()).not.toContain(lesson);
  });
});
