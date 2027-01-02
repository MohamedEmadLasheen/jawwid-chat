/**
 * Management app notifications (owner, 2027-01-02), on the real schema. Synthetic people only.
 *
 *   A. a family waits for a reply: the supervisor (and the active backup) after 30 minutes, the department manager after 2 hours;
 *      once each; never when anyone replied; never for a muted chat as a push; never for an old wait; both numbers are settings
 *   B. payroll sent -> the super admin; approved / returned -> that department's manager (only); once; no amount anywhere
 *   C. a receipt arrived -> the family's supervisor and backup, only those the billing rules admit
 *   D. applicants: staff -> that department's manager (else the owner); teacher -> the Teachers manager and supervisors;
 *      ready for final acceptance -> the owner (not the person who made the move)
 *   E. nothing an outsider (another team, a teacher, a parent) could read
 */
import { randomUUID } from 'node:crypto';
import { NotificationPipeline } from '@communication/notifications/notification-pipeline.service';
import { NotificationService } from '@communication/notifications/notification.service';
import { ManagementNoticesService } from '@communication/notifications/management-notices.service';
import type { PushProvider } from '@communication/notifications/push.provider';
import { BillingService } from '../../src/billing/billing.service';
import { ParentPaymentsService } from '../../src/billing/parent-payments.service';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { ensureHiringDefaults } from '../../src/teacher-file/applications/application-common';
import { ApplicantNotices } from '../../src/teacher-file/applications/applicant-notices';
import { activateBackup, buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const silent = { toThread: async () => undefined, toUsers: async () => undefined };
const okPush: PushProvider = { send: async () => ({ ok: true }) } as PushProvider;
const notifications = new NotificationService(prisma, g.templates, g.quietHours, g.config, okPush);
const pipeline = new NotificationPipeline(prisma, notifications, g.quietHours, g.config, g.identity, silent as never);
const notices = new ManagementNoticesService(prisma, pipeline, g.config, g.identity);
const applicants = new ApplicantNotices(prisma, g.conversations, notices);

const MIN = 60_000;
const HOUR = 60 * MIN;
const KINDS = [
  'family_waiting_supervisor', 'family_waiting_manager', 'payroll_submitted', 'payroll_approved', 'payroll_returned',
  'receipt_arrived', 'applicant_staff', 'applicant_teacher', 'applicant_final',
];

let s: Scenario;
let groupId: string;
let superId: string;
let backupId: string;
let outsiderId: string;

const itemsFor = (recipientId: string, kind?: string) =>
  prisma.notificationItem.findMany({ where: { recipientId, ...(kind ? { eventType: kind } : { eventType: { in: KINDS } }) } });
const deliveries = (recipientId: string, kind?: string) =>
  prisma.notification.findMany({ where: { recipientId, ...(kind ? { eventType: kind } : { eventType: { in: KINDS } }) } });
const anyKind = async () => (await prisma.notificationItem.findMany({ where: { eventType: { in: KINDS } } })).length;

async function staff(name: string, role: 'admin' | 'coverage' | 'manager', departmentId: string | null): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, $3, true)`, id, name, role);
  if (departmentId) {
    await prisma.$executeRawUnsafe(
      `insert into chat.department_member (staff_id, organization_id, department_id, position)
       select $1::uuid, organization_id, id, 'supervisor' from chat.department where id = $2::uuid`, id, departmentId);
  }
  return id;
}
const deptIdOf = async (manager: string) =>
  (await prisma.$queryRawUnsafe<{ id: string }[]>(`select id::text from chat.department where manager_id = $1::uuid`, manager))[0]!.id;

/** The chat has been waiting since `ago` (the last family message; nobody answered), by the chat list's own rule. */
async function waitsSince(ago: number, now: Date) {
  const at = new Date(now.getTime() - ago);
  await prisma.$executeRawUnsafe(
    `update chat.conversation set last_customer_message_at = $2::timestamptz, last_staff_message_at = null, last_activity_at = $2::timestamptz, resolved_at = null, archived_at = null
      where id = $1::uuid`, groupId, at);
}
/** Quiet hours off for everyone: a push is then due at once and the delivery row shows it. */
async function noQuietHours(...ids: string[]) {
  for (const id of ids) {
    await prisma.$executeRawUnsafe(
      `insert into chat.quiet_hours (actor_id, enabled) values ($1::uuid, false) on conflict (actor_id) do update set enabled = false`, id);
  }
}
const setNumber = async (key: string, value: number) => {
  await prisma.$executeRawUnsafe(
    `insert into chat.config (key, value, scope) values ($1, $2::jsonb, 'notification') on conflict (key) do update set value = excluded.value`, key, JSON.stringify(value));
  g.config.invalidate();
};

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.notification_item cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.payroll_submission, chat.payroll_return, chat.payroll_slip_history, chat.payroll_slip, chat.payroll_line, chat.payroll_month_input, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.teacher_application cascade`).catch(() => undefined);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.config where key like 'notification.family_waiting.%'`);
  await prisma.$executeRawUnsafe(
    `insert into chat.config (key, value, scope) values
       ('notification.family_waiting.supervisor_minutes', '30', 'notification'),
       ('notification.family_waiting.manager_minutes', '120', 'notification'),
       ('notification.family_waiting.max_age_hours', '24', 'notification')`);
  g.config.invalidate();
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  superId = await seedSuperAdmin(prisma, 'owner_notices');
  // admin_b (otherAdminId) is in Operations with NO charge over this family: the outsider; backup_e is its ACTIVE backup.
  backupId = await staff('backup_e', 'coverage', s.departmentId);
  await activateBackup(prisma, s.ownerId, backupId);
  outsiderId = s.otherAdminId;
  groupId = (await g.conversations.createFamilyGroup(s.ownerId, { learnerIds: [s.learnerId, s.secondLearnerId], contactIds: [s.parentId], teacherIds: [s.teacherId] })).id;
  await noQuietHours(s.ownerId, backupId, s.managerId, superId, outsiderId);
});

describe('A. a family has waited for a reply', () => {
  it('tells the supervisor and the backup after 30 minutes, once; the manager not yet; nobody else', async () => {
    const now = new Date();
    await waitsSince(10 * MIN, now);
    expect(await notices.sweepFamilyWaiting(now)).toMatchObject({ supervisor: 0, manager: 0 });
    expect(await anyKind()).toBe(0);

    await waitsSince(31 * MIN, now);
    const first = await notices.sweepFamilyWaiting(now);
    expect(first).toMatchObject({ supervisor: 2, manager: 0 });
    for (const who of [s.ownerId, backupId]) {
      const items = await itemsFor(who);
      expect(items.map((i) => i.eventType)).toEqual(['family_waiting_supervisor']);
      // Opens that chat; the Center line carries a count of minutes and nothing else.
      expect(items[0]!.action).toMatchObject({ kind: 'open_conversation', conversationId: groupId });
      expect(items[0]!.variables).toEqual({ minutes: 30 });
      expect((await deliveries(who)).map((d) => d.templateKey)).toEqual(['family_waiting_supervisor']);
    }
    expect(await itemsFor(s.managerId)).toHaveLength(0);
    expect(await itemsFor(outsiderId)).toHaveLength(0);
    expect(await itemsFor(superId)).toHaveLength(0);
    expect(await itemsFor(s.parentId)).toHaveLength(0);

    // Never repeated, however often the sweep runs.
    await notices.sweepFamilyWaiting(new Date(now.getTime() + 5 * MIN));
    await notices.sweepFamilyWaiting(new Date(now.getTime() + 10 * MIN));
    expect(await itemsFor(s.ownerId)).toHaveLength(1);
    expect(await deliveries(s.ownerId)).toHaveLength(1);
  });

  it('tells the department manager after 2 hours, once, and the supervisor is not told a second time', async () => {
    const now = new Date();
    await waitsSince(3 * HOUR, now);
    const r = await notices.sweepFamilyWaiting(now);
    expect(r.manager).toBe(1);
    const items = await itemsFor(s.managerId);
    expect(items.map((i) => i.eventType)).toEqual(['family_waiting_manager']);
    expect(items[0]!.variables).toEqual({ minutes: 120 });
    await notices.sweepFamilyWaiting(new Date(now.getTime() + MIN));
    expect(await itemsFor(s.managerId)).toHaveLength(1);
    expect(await itemsFor(s.ownerId, 'family_waiting_supervisor')).toHaveLength(1);
    expect(await itemsFor(outsiderId)).toHaveLength(0);
  });

  it('stops when anyone replies', async () => {
    const now = new Date();
    await waitsSince(20 * MIN, now);
    // A staff reply 5 minutes ago, after the family wrote: nobody waits any more (the chat list shows no "waiting").
    await prisma.$executeRawUnsafe(`update chat.conversation set last_staff_message_at = $2::timestamptz where id = $1::uuid`, groupId, new Date(now.getTime() - 5 * MIN));
    await notices.sweepFamilyWaiting(new Date(now.getTime() + 20 * MIN));
    await notices.sweepFamilyWaiting(new Date(now.getTime() + 3 * HOUR));
    expect(await anyKind()).toBe(0);
  });

  it('a reply and a NEW wait is a new notice; the same wait is not', async () => {
    const now = new Date();
    await waitsSince(40 * MIN, now);
    await notices.sweepFamilyWaiting(now);
    expect(await itemsFor(s.ownerId)).toHaveLength(1);
    // Answered, then the family writes again and waits 35 minutes.
    const answered = new Date(now.getTime() + 10 * MIN);
    await prisma.$executeRawUnsafe(`update chat.conversation set last_staff_message_at = $2::timestamptz, last_customer_message_at = $2::timestamptz - interval '1 minute' where id = $1::uuid`, groupId, answered);
    const later = new Date(now.getTime() + 50 * MIN);
    await prisma.$executeRawUnsafe(`update chat.conversation set last_customer_message_at = $2::timestamptz, last_activity_at = $2::timestamptz where id = $1::uuid`, groupId, new Date(later.getTime() - 35 * MIN));
    await notices.sweepFamilyWaiting(later);
    expect(await itemsFor(s.ownerId)).toHaveLength(2);
  });

  it('a resolved or archived chat is not waiting; a wait older than the limit is not announced', async () => {
    const now = new Date();
    await waitsSince(45 * MIN, now);
    await prisma.$executeRawUnsafe(`update chat.conversation set resolved_at = now() where id = $1::uuid`, groupId);
    await notices.sweepFamilyWaiting(now);
    expect(await anyKind()).toBe(0);
    await prisma.$executeRawUnsafe(`update chat.conversation set resolved_at = null, archived_at = now() where id = $1::uuid`, groupId);
    await notices.sweepFamilyWaiting(now);
    expect(await anyKind()).toBe(0);
    await waitsSince(30 * HOUR, now); // the old backlog: a feature switched on later never announces it
    await notices.sweepFamilyWaiting(now);
    expect(await anyKind()).toBe(0);
  });

  it('the numbers are settings: 0 switches a stage off, and another number moves it', async () => {
    const now = new Date();
    await waitsSince(40 * MIN, now);
    await setNumber('notification.family_waiting.supervisor_minutes', 0);
    await notices.sweepFamilyWaiting(now);
    expect(await anyKind()).toBe(0);
    await setNumber('notification.family_waiting.supervisor_minutes', 45);
    await notices.sweepFamilyWaiting(now);
    expect(await anyKind()).toBe(0);
    await setNumber('notification.family_waiting.supervisor_minutes', 15);
    await notices.sweepFamilyWaiting(now);
    expect((await itemsFor(s.ownerId))[0]!.variables).toEqual({ minutes: 15 });
  });

  it('a chat the person muted: the Center keeps the entry, no push is made', async () => {
    const now = new Date();
    await waitsSince(40 * MIN, now);
    await prisma.$executeRawUnsafe(
      `insert into chat.conversation_participant_state (conversation_id, actor_id, muted_until) values ($1::uuid, $2::uuid, $3::timestamptz)
       on conflict (conversation_id, actor_id) do update set muted_until = excluded.muted_until`, groupId, s.ownerId, new Date(now.getTime() + HOUR));
    await notices.sweepFamilyWaiting(now);
    expect(await itemsFor(s.ownerId)).toHaveLength(1);
    expect(await deliveries(s.ownerId)).toHaveLength(0);
    expect(await deliveries(backupId)).toHaveLength(1);
  });

  it('quiet hours hold the push; a reply before it is due withdraws it', async () => {
    const now = new Date();
    await prisma.$executeRawUnsafe(`update chat.quiet_hours set enabled = true, start_minute = 0, end_minute = 1439, timezone = 'UTC' where actor_id = $1::uuid`, s.ownerId);
    await waitsSince(40 * MIN, now);
    await notices.sweepFamilyWaiting(now);
    const held = await deliveries(s.ownerId);
    expect(held).toHaveLength(1);
    expect(held[0]!.status).toBe('scheduled');
    expect(held[0]!.scheduledAt.getTime()).toBeGreaterThan(now.getTime());
    await prisma.$executeRawUnsafe(`update chat.conversation set last_staff_message_at = now() where id = $1::uuid`, groupId);
    const after = await notices.sweepFamilyWaiting(new Date(now.getTime() + 2 * MIN));
    expect(after.cancelled).toBeGreaterThanOrEqual(1);
    expect((await deliveries(s.ownerId))[0]!.status).toBe('cancelled');
  });
});

describe('B. payroll', () => {
  const MONTH = '2026-11';
  const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
  const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
  const engine = new PayrollEngineService(prisma, g.audit, tabs, new TeacherPayFeedReader(prisma), undefined, notices);
  let opsStaff: string;
  let salesMgr: string;

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`update chat.config set value = '{"enabled": true}'::jsonb where key = 'feature.payroll_tabs'`);
    salesMgr = await seedManagerOf(prisma, 'sales', 'sales_manager_notices');
    await noQuietHours(salesMgr);
    opsStaff = await staff('ops_staff_notices', 'admin', s.departmentId);
    await prisma.$executeRawUnsafe(
      `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid) on conflict do nothing`, superId);
    await engine.setPayee(s.managerId, { kind: 'staff', id: opsStaff, dept: 'operations', base: '4000.00', currency: 'EGP', timeKind: 'full' });
  });
  afterAll(async () => { await prisma.$executeRawUnsafe(`update chat.config set value = '{"staff": []}'::jsonb where key = 'feature.payroll_tabs'`); });

  it('sent -> the super admin only; approved -> that department\'s manager only; once each; no amount in any text', async () => {
    await engine.submit(s.managerId, { month: MONTH });
    expect((await itemsFor(superId)).map((i) => i.eventType)).toEqual(['payroll_submitted']);
    expect(await itemsFor(s.managerId)).toHaveLength(0);
    expect(await itemsFor(salesMgr)).toHaveLength(0);
    expect((await itemsFor(superId))[0]!.action).toMatchObject({ kind: 'open_payroll' });

    await engine.approveDepartment(superId, 'operations', { month: MONTH });
    expect((await itemsFor(s.managerId)).map((i) => i.eventType)).toEqual(['payroll_approved']);
    expect(await itemsFor(salesMgr)).toHaveLength(0);
    expect(await itemsFor(outsiderId)).toHaveLength(0);
    expect(await itemsFor(superId, 'payroll_approved')).toHaveLength(0);

    // The lock screen and the Center: no number, no name.
    for (const who of [superId, s.managerId]) {
      for (const item of await itemsFor(who)) expect(JSON.stringify(item.variables)).toBe('{}');
      for (const d of await deliveries(who)) {
        const text = await g.templates.render(d.templateKey, 'ar', (d.variables ?? {}) as Record<string, unknown>);
        expect(text!.body).not.toMatch(/\d|\{|ج\.م|EGP|USD|\$/);
      }
    }
  });

  it('returned -> the manager, once per return; a person returned is a return too', async () => {
    await engine.submit(s.managerId, { month: MONTH });
    await engine.returnDepartment(superId, 'operations', { month: MONTH, note: 'please check' });
    expect((await itemsFor(s.managerId)).map((i) => i.eventType)).toEqual(['payroll_returned']);
    expect(await itemsFor(salesMgr)).toHaveLength(0);
    // Sent again and returned again is a NEW return: a new notice.
    await engine.submit(s.managerId, { month: MONTH });
    expect(await itemsFor(superId, 'payroll_submitted')).toHaveLength(2);
    await engine.returnDepartment(superId, 'operations', { month: MONTH, note: 'and again' });
    expect(await itemsFor(s.managerId, 'payroll_returned')).toHaveLength(2);
  });

  it('a failed notice never fails the payroll action', async () => {
    const broken = new ManagementNoticesService(prisma, { emit: async () => { throw new Error('store down'); } } as never, g.config, g.identity);
    const eng = new PayrollEngineService(prisma, g.audit, tabs, new TeacherPayFeedReader(prisma), undefined, broken);
    await expect(eng.submit(s.managerId, { month: MONTH })).resolves.toMatchObject({ status: 'submitted' });
  });
});

describe('C. a receipt arrived', () => {
  const billing = new BillingService(prisma, g.conversations, g.audit);
  // The real method on a service holding only what it uses (the upload itself is covered by the payments suites).
  const pp = Object.assign(Object.create(ParentPaymentsService.prototype), { billing, notices }) as unknown as {
    noticeReceipt(id: string, familyId: string, org: string): Promise<void>;
  };
  const org = async () => (await prisma.$queryRawUnsafe<{ o: string }[]>(`select chat.default_organization_id()::text as o`))[0]!.o;

  it('the family\'s supervisor and backup are told once; another supervisor, the manager and a teacher are not; nothing in the text', async () => {
    const receiptId = randomUUID();
    await pp.noticeReceipt(receiptId, s.familyId, await org());
    await pp.noticeReceipt(receiptId, s.familyId, await org());
    for (const who of [s.ownerId, backupId]) {
      const items = await itemsFor(who);
      expect(items.map((i) => i.eventType)).toEqual(['receipt_arrived']);
      expect(items[0]!.action).toMatchObject({ kind: 'open_receipts' });
      expect(JSON.stringify(items[0]!.variables)).toBe('{}');
    }
    expect(await itemsFor(outsiderId)).toHaveLength(0);
    expect(await itemsFor(s.managerId)).toHaveLength(0);
    expect(await itemsFor(s.teacherId)).toHaveLength(0);
    expect(await itemsFor(s.parentId)).toHaveLength(0);
    const d = (await deliveries(s.ownerId))[0]!;
    const text = await g.templates.render(d.templateKey, 'ar', (d.variables ?? {}) as Record<string, unknown>);
    expect(text!.body).not.toMatch(/\d|\{/);
  });
});

describe('D. applicants', () => {
  let teachersMgr: string;
  let teachersMember: string;
  let salesMgr: string;
  const org = async () => (await prisma.$queryRawUnsafe<{ o: string }[]>(`select chat.default_organization_id()::text as o`))[0]!.o;

  async function application(circle: 'teacher' | 'hiring', jobKey?: string): Promise<string> {
    const id = randomUUID();
    const job = jobKey
      ? (await prisma.$queryRawUnsafe<{ id: string }[]>(`select id::text from chat.hiring_job where department_key = $1 limit 1`, jobKey))[0]!.id
      : null;
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_application (id, organization_id, token, name, email, whatsapp, subject, country, experience_years, has_video, answers, submit_ip_hash, circle, job_id, teaching_audience)
       values ($1::uuid, chat.default_organization_id(), $2, 'applicant_z', $3, '+10000000000', 'quran', 'EG', 1, false, '[]'::jsonb, 'h', $4, $5::uuid, 'both')`,
      id, `tok-${id}`, `${id}@example.test`, circle, job);
    return id;
  }

  beforeEach(async () => {
    // The seed marker outlives the truncation of the catalog tables: drop it so the defaults are written again.
    await prisma.$executeRawUnsafe(`delete from chat.teacher_application_text`);
    await ensureHiringDefaults(prisma, await org());
    teachersMgr = await seedManagerOf(prisma, 'teachers', 'teachers_manager_notices');
    teachersMember = await staff('teachers_member_notices', 'admin', await deptIdOf(teachersMgr));
    salesMgr = await seedManagerOf(prisma, 'sales', 'sales_manager_notices');
    await noQuietHours(teachersMgr, teachersMember, salesMgr);
  });

  it('a teacher applicant -> the Teachers manager and the teachers\' supervisors, once; no one else', async () => {
    const id = await application('teacher');
    await applicants.arrived(id);
    await applicants.arrived(id);
    for (const who of [teachersMgr, teachersMember]) expect((await itemsFor(who)).map((i) => i.eventType)).toEqual(['applicant_teacher']);
    for (const who of [salesMgr, s.managerId, s.ownerId, superId]) expect(await itemsFor(who)).toHaveLength(0);
    const item = (await itemsFor(teachersMgr))[0]!;
    expect(item.action).toMatchObject({ kind: 'open_applicant', applicationId: id });
    expect(JSON.stringify(item.variables)).toBe('{}');
  });

  it('a staff applicant -> the manager of that job\'s department; another department\'s manager and the owner are not told', async () => {
    const id = await application('hiring', 'sales');
    await applicants.arrived(id);
    expect((await itemsFor(salesMgr)).map((i) => i.eventType)).toEqual(['applicant_staff']);
    expect((await itemsFor(salesMgr))[0]!.action).toMatchObject({ kind: 'open_hiring' });
    for (const who of [teachersMgr, s.managerId, superId]) expect(await itemsFor(who)).toHaveLength(0);
  });

  it('a staff applicant for a department with no manager goes to the super admin (the gate\'s own rule)', async () => {
    const id = await application('hiring', 'marketing');
    await applicants.arrived(id);
    expect((await itemsFor(superId)).map((i) => i.eventType)).toEqual(['applicant_staff']);
    expect(await itemsFor(salesMgr)).toHaveLength(0);
  });

  it('ready for final acceptance -> the super admin, once, and never a teacher applicant', async () => {
    const id = await application('hiring', 'sales');
    await applicants.readyForOwner(id, 'management_meeting', salesMgr);
    await applicants.readyForOwner(id, 'management_meeting', salesMgr);
    expect((await itemsFor(superId)).map((i) => i.eventType)).toEqual(['applicant_final']);
    expect(await itemsFor(salesMgr)).toHaveLength(0);
    const teacher = await application('teacher');
    await applicants.readyForOwner(teacher, 'management_meeting', null);
    expect(await itemsFor(superId)).toHaveLength(1);
  });

  it('the owner is not told about a move they made themselves', async () => {
    const id = await application('hiring', 'sales');
    await applicants.readyForOwner(id, 'management_meeting', superId);
    expect(await itemsFor(superId)).toHaveLength(0);
  });
});
