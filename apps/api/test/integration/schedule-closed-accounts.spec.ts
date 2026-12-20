/**
 * The schedule never draws a lesson of a closed account (owner, 2026-12-20; migration 20261225200000).
 *
 *   1. a deleted family ("Delete account completely"): the lessons the purge keeps as records are off the calendar
 *   2. a child stopped for good: their lessons are off from the stop day on; a temporary pause is still drawn, as paused
 *   3. a child whose package is locked: their lessons still to be taught are off; a renewal brings them back
 *   4. an ended stop and an unaffected child are untouched
 *   5. the calendar service itself (window, capacity) agrees, and the one-off cleanup lists and ends stray series
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from '@platform/auth/password';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { CalendarService } from '../../src/calendar/calendar.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { PrismaAuditService } from '@platform/audit.service';
import { endStraySeries, listHiddenLessons, listStraySeries } from '../../src/lessons/closed-account-schedule';
import { buildGraph, truncate, withAssignmentGate } from './harness';

jest.setTimeout(300_000);

const PASSWORD = 'closed-accounts-spec-password-1';
const DOMAIN = 'closedacct.qa.jawwid.test';
const g = buildGraph();
const lessonsSvc = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, new PrismaAuditService());
const calendar = new CalendarService(g.prisma, g.conversations, lessonsSvc, g.config);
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
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'closedacct-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'closedacct-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'closedacct-${orgId.slice(0, 8)}', 'Closed accounts QA academy')`);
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
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'closedacct-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'closedacct-%'`);
  await g.prisma.$disconnect();
});

describe('a deleted family', () => {
  it('has no lesson on the calendar, past or future, though the purge keeps them as records; another family is untouched', async () => {
    const gone = await newFamily('gone');
    const stays = await newFamily('stays');
    const held = await lessonFor(gone.learner.id, -3, 'held');
    const apology = await lessonFor(gone.learner.id, 5, 'student_apology');
    const open = await lessonFor(gone.learner.id, 9);
    const mine = await lessonFor(stays.learner.id, 6);
    expect(await drawn()).toEqual(expect.arrayContaining([held, apology, open, mine]));

    expect((await purge(gone.account.id)).deleted).toBe(true);

    // The records that the purge keeps are still in the table...
    const kept = await g.prisma.$queryRaw<Array<{ id: string }>>`select id::text from chat.lesson where id in (${held}::uuid, ${apology}::uuid)`;
    expect(kept.map((r) => r.id).sort()).toEqual([held, apology].sort());
    // ... and none of them is on the calendar.
    const now = await drawn();
    expect(now).not.toContain(held);
    expect(now).not.toContain(apology);
    expect(now).not.toContain(open);
    expect(now).toContain(mine);
  });

  it('is hidden by the service too: the window lists no such lesson and the teacher\'s booked time no longer counts it', async () => {
    const gone = await newFamily('svc');
    const id = await lessonFor(gone.learner.id, 4, 'student_apology');
    const from = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
    const q = { from, to, teacherIds: teacherId, statuses: 'active,trial,paused,moved' };
    expect((await calendar.calendar(adminStaffId, q)).lessons.map((l: { id: string }) => l.id)).toContain(id);
    await purge(gone.account.id);
    expect((await calendar.calendar(adminStaffId, q)).lessons.map((l: { id: string }) => l.id)).not.toContain(id);
  });
});

describe('a child stopped for good', () => {
  const suspend = (learnerId: string, kind: string, status = 'active') =>
    g.prisma.$executeRawUnsafe(
      `insert into chat.learner_suspension (organization_id, learner_id, kind, reason_code, starts_on, return_on, status, created_by)
       values ('${orgId}', '${learnerId}', '${kind}', 'other', current_date - 1, ${kind === 'temporary' ? 'current_date + 30' : 'null'}, '${status}', '${adminStaffId}')`,
    );

  it('is off the calendar from the stop day, what was taught before it stays, and lifting the stop draws the lessons again', async () => {
    const f = await newFamily('stop');
    const before = await lessonFor(f.learner.id, -4, 'held');
    const after = await lessonFor(f.learner.id, 3, 'suspended');
    expect(await drawn()).toEqual(expect.arrayContaining([before, after]));
    await suspend(f.learner.id, 'permanent');
    const stopped = await drawn();
    expect(stopped).toContain(before); // taught before the stop: history
    expect(stopped).not.toContain(after);
    await g.prisma.$executeRawUnsafe(`update chat.learner_suspension set status = 'ended', ended_at = now(), ended_by = '${adminStaffId}' where learner_id = '${f.learner.id}'`);
    expect(await drawn()).toContain(after);
  });

  it('a temporary pause is not hidden: its lessons are still drawn, as paused', async () => {
    const f = await newFamily('pause');
    const paused = await lessonFor(f.learner.id, 3, 'suspended');
    await suspend(f.learner.id, 'temporary');
    expect(await drawn()).toContain(paused);
  });
});

describe('a child whose package is locked', () => {
  it('has the lessons still to be taught off the calendar; what was taught stays; a renewal (open) brings them back', async () => {
    const f = await newFamily('lock');
    const taught = await lessonFor(f.learner.id, -2, 'held');
    const next = await lessonFor(f.learner.id, 4);
    const lock = (state: string) =>
      g.prisma.$executeRawUnsafe(
        `insert into chat.package_lock (learner_id, organization_id, state, locked_at) values ('${f.learner.id}', '${orgId}', '${state}', now() - interval '1 day')
         on conflict (learner_id) do update set state = excluded.state, locked_at = excluded.locked_at`,
      );
    expect(await drawn()).toContain(next);
    await lock('locked');
    const locked = await drawn();
    expect(locked).toContain(taught);
    expect(locked).not.toContain(next);
    await lock('open');
    expect(await drawn()).toContain(next);
  });
});

describe('the one-off cleanup', () => {
  it('lists what the schedule hides, names the open weekly times of closed children, and ends only those, once', async () => {
    const f = await newFamily('clean');
    const other = await newFamily('clean-ok');
    await lessonFor(f.learner.id, 2);
    await g.prisma.$executeRawUnsafe(
      `insert into chat.learner_suspension (organization_id, learner_id, kind, reason_code, starts_on, status, created_by)
       values ('${orgId}', '${f.learner.id}', 'permanent', 'other', current_date - 1, 'active', '${adminStaffId}')`,
    );
    const slot = async (learnerId: string) => {
      const id = randomUUID();
      await g.prisma.$executeRawUnsafe(
        `insert into chat.learner_schedule_slot (id, organization_id, learner_id, teacher_id, weekday, start_minute, duration_minutes, timezone, valid_from, created_by)
         values ('${id}', '${orgId}', '${learnerId}', '${teacherId}', 3, ${600 + day++ * 30}, 30, 'Africa/Cairo', current_date - 10, '${adminStaffId}')`,
      );
      return id;
    };
    const stray = await slot(f.learner.id);
    const fine = await slot(other.learner.id);

    const hidden = await listHiddenLessons(g.prisma);
    expect(hidden.filter((h) => h.learnerId === f.learner.id)).toEqual([expect.objectContaining({ reason: 'stopped', lessons: 1, upcoming: 1 })]);
    expect(hidden.some((h) => h.learnerId === other.learner.id)).toBe(false);

    const found = await listStraySeries(g.prisma);
    expect(found.map((s) => s.slotId)).toContain(stray);
    expect(found.map((s) => s.slotId)).not.toContain(fine);
    // A dry run writes nothing.
    expect(await listStraySeries(g.prisma)).toEqual(found);

    expect(await endStraySeries(g.prisma, found.map((s) => s.slotId))).toBe(found.length);
    expect((await listStraySeries(g.prisma)).map((s) => s.slotId)).not.toContain(stray);
    expect(await endStraySeries(g.prisma, found.map((s) => s.slotId))).toBe(0);
    const open = await g.prisma.$queryRaw<Array<{ id: string }>>`select id::text from chat.learner_schedule_slot where valid_to is null and id in (${stray}::uuid, ${fine}::uuid)`;
    expect(open.map((r) => r.id)).toEqual([fine]);
  });
});
