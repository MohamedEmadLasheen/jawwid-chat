/**
 * PD-73 amendment 3 · "Delete account completely": the owner resolves every blocker himself.
 *
 *   1. open work and a live trial chat are listed as structured blockers, one per item; they name the item
 *   2. a task is handed to a live person, or closed with a note (the note is required); a task that follows its
 *      source is handed on too
 *   3. a trial chat is moved to another teacher (never to one who already has a live one), or closed with a note
 *   4. birthdays and join anniversaries never block and go with the account
 *   5. payroll never blocks: drafts go; a payee with slips stays as a named shell (approved and paid slips intact)
 *   6. finished work of the person goes with them; a task they set for somebody else stays, its creator erased
 *   7. a refusal found mid-way keeps the person's name and its own list of blockers (the Admin Web label said "undefined")
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from '@platform/auth/password';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

jest.setTimeout(300_000);

const PASSWORD = 'pd73-resolve-spec-password-1';
const DOMAIN = 'pd73resolve.qa.jawwid.test';
const g = buildGraph();
let orgId: string;
let m: SeedManifest;
let adminStaffId: string;

type Blocker = { code: string; [k: string]: unknown };
type Purge = { deleted: boolean; kind: string; name: string; tables: Record<string, number>; blockers: Blocker[] };
const preview = async (accountId: string) =>
  (await g.prisma.$queryRaw<Array<{ r: Purge }>>`select chat.account_purge_preview(${accountId}::uuid, ${adminStaffId}::uuid) as r`)[0]!.r;
const purge = async (accountId: string) =>
  (await g.prisma.$queryRaw<Array<{ r: Purge }>>`select chat.account_purge(${accountId}::uuid, ${adminStaffId}::uuid, 'test account') as r`)[0]!.r;
const accountOf = async (subject: string) => (await g.prisma.account.findFirstOrThrow({ where: { subject }, select: { id: true } })).id;
const count = async (sql: string) => Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0]!.n);
const resolveTask = (account: string, task: string, action: string, toKind: string | null, toId: string | null, note: string | null) =>
  g.prisma.$queryRaw`select chat.account_purge_resolve_task(${account}::uuid, ${adminStaffId}::uuid, ${task}::uuid, ${action}, ${toKind}, ${toId}::uuid, ${note}) as r`;
const resolveTrial = (account: string, conv: string, action: string, to: string | null, note: string | null) =>
  g.prisma.$queryRaw`select chat.account_purge_resolve_trial(${account}::uuid, ${adminStaffId}::uuid, ${conv}::uuid, ${action}, ${to}::uuid, ${note}) as r`;

/** A manual task, made the way the app makes it: with its actor named for the transaction. */
async function manualTask(creator: string, assigneeKind: 'staff' | 'teacher', assignee: string, title: string) {
  const id = randomUUID();
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.task_actor', '${creator}', true)`);
    await tx.$executeRawUnsafe(
      `insert into chat.work_task (id, organization_id, kind, assignee_staff_id, assignee_teacher_id, title, created_by)
       values ('${id}', '${orgId}', 'manual', ${assigneeKind === 'staff' ? `'${assignee}'` : 'null'}, ${assigneeKind === 'teacher' ? `'${assignee}'` : 'null'}, '${title}', '${creator}')`,
    );
  });
  return id;
}
async function trialChat(teacherId: string, title: string) {
  const id = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.conversation (id, organization_id, type, trial_teacher_id, title) values ('${id}', '${orgId}', 'trial_group', '${teacherId}', '${title}')`);
  await g.prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role) values ('${id}', 'teacher', '${teacherId}', 'teacher')`);
  return id;
}
async function payee(teacherId: string) {
  const id = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.payroll_payee (id, organization_id, teacher_id, dept, updated_by) values ('${id}', '${orgId}', '${teacherId}', 'teaching', '${adminStaffId}')`);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.payroll_line (organization_id, payee_id, month, kind, amount_minor, reason, created_by) values ('${orgId}', '${id}', date_trunc('month', now())::date, 'bonus', 500, 'draft bonus', '${adminStaffId}')`,
  );
  return id;
}
async function slip(payeeId: string, status: 'approved' | 'paid', monthsAgo: number) {
  const id = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.payroll_slip (id, organization_id, payee_id, dept, month, status, currency, lines, net_minor, rate_units_per_usd, net_usd_minor, approved_by)
     values ('${id}', '${orgId}', '${payeeId}', 'teaching', (date_trunc('month', now()) - interval '${monthsAgo} month')::date, 'approved', 'USD', '[]'::jsonb, 1000, 1, 1000, '${adminStaffId}')`,
  );
  if (status === 'paid') await g.prisma.$executeRawUnsafe(`update chat.payroll_slip set status = 'paid', paid_by = '${adminStaffId}', paid_at = now() where id = '${id}'`);
  return id;
}

/** A plain staff member who holds nothing the purge refuses for another reason. */
async function newStaff(tag: string) {
  const account = await g.prisma.account.create({ data: { organizationId: orgId, subject: `staff.${tag}@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
  const s = await g.prisma.staff.create({ data: { organizationId: orgId, name: `Staff ${tag}`, role: 'admin', isActive: true, accountId: account.id } });
  return { id: s.id, name: s.name, accountId: account.id };
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'pd73r-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd73r-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd73r-${orgId.slice(0, 8)}', 'PD-73 resolve QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    const s = await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
    adminStaffId = s.id;
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
});

afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'pd73r-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd73r-%'`);
  await g.prisma.$disconnect();
});

describe('PD-73 amendment 3: the owner resolves the blockers', () => {
  it('a teacher: tasks and a trial chat block one by one; resolving them lets the purge through, payroll and birthdays included', async () => {
    const t = m.teachers[0]!;
    const other = m.teachers[1]!;
    const account = await accountOf(t.subject);
    const sup = m.supervisors[0]!;

    const taskA = await manualTask(adminStaffId, 'teacher', t.id, 'Call the family');
    const taskB = await manualTask(adminStaffId, 'teacher', t.id, 'Send the report');
    const conv = await trialChat(t.id, 'Trial chat A');
    await g.prisma.$executeRawUnsafe(`insert into chat.person_occasion (organization_id, teacher_id, birth_month, birth_day) values ('${orgId}', '${t.id}', 3, 4)`);
    const payeeId = await payee(t.id);
    const approved = await slip(payeeId, 'approved', 0);
    const paid = await slip(payeeId, 'paid', 1);

    const p = await preview(account);
    expect(p.name).toBe(t.name);
    expect(p.blockers.filter((b) => b.code === 'work_task').map((b) => b.title).sort()).toEqual(['Call the family', 'Send the report']);
    expect(p.blockers.filter((b) => b.code === 'trial_conversation')).toEqual([expect.objectContaining({ conversationId: conv })]);
    // Birthdays and payroll are never blockers.
    expect(p.blockers.map((b) => b.code).sort()).toEqual(['trial_conversation', 'work_task', 'work_task']);
    await expect(purge(account)).rejects.toThrow(/ACCOUNT_PURGE_BLOCKED/);

    // A close needs its note; a hand-over needs a live person who is not the one leaving.
    await expect(resolveTask(account, taskA, 'close', null, null, '  ')).rejects.toThrow(/note_required/);
    await expect(resolveTask(account, taskA, 'reassign', 'teacher', t.id, null)).rejects.toThrow(/target_not_live/);
    await expect(resolveTask(account, randomUUID(), 'close', null, null, 'x')).rejects.toThrow(/task_not_held/);
    await resolveTask(account, taskA, 'reassign', 'staff', sup.id, 'handed on');
    await resolveTask(account, taskB, 'close', null, null, 'الحصة اتلغت');
    const a = (await g.prisma.$queryRawUnsafe<Array<{ assignee_staff_id: string; state: string }>>(`select assignee_staff_id, state from chat.work_task where id = '${taskA}'`))[0]!;
    expect(a).toMatchObject({ assignee_staff_id: sup.id, state: 'open' });
    const b = (await g.prisma.$queryRawUnsafe<Array<{ state: string; close_reason: string; closed_by: string }>>(`select state, close_reason, closed_by from chat.work_task where id = '${taskB}'`))[0]!;
    expect(b).toMatchObject({ state: 'removed', close_reason: 'الحصة اتلغت', closed_by: adminStaffId });

    // The trial chat: not to a teacher who already has a live one; then to one who has none.
    const otherConv = await trialChat(other.id, 'Trial chat B');
    await expect(resolveTrial(account, conv, 'move', other.id, null)).rejects.toThrow(/target_has_trial_chat/);
    await expect(resolveTrial(account, conv, 'close', null, '')).rejects.toThrow(/note_required/);
    const third = m.teachers[2]!;
    await resolveTrial(account, conv, 'move', third.id, null);
    expect(await count(`select count(*) n from chat.conversation where id = '${conv}' and trial_teacher_id = '${third.id}'`)).toBe(1);
    expect(await count(`select count(*) n from chat.conversation_member where conversation_id = '${conv}' and actor_id = '${third.id}' and left_at is null`)).toBe(1);
    expect(await count(`select count(*) n from chat.conversation_member where conversation_id = '${conv}' and actor_id = '${t.id}' and left_at is null`)).toBe(0);

    // Nothing of this teacher blocks any more: the task and the chat are no longer theirs.
    expect((await preview(account)).blockers).toEqual([]);
    // An old, closed task of theirs is only about them.
    const done = await manualTask(adminStaffId, 'teacher', t.id, 'Old job');
    await resolveTask(account, done, 'close', null, null, 'finished long ago');
    expect((await preview(account)).blockers).toEqual([]);

    const out = await purge(account);
    expect(out.deleted).toBe(true);
    expect(await count(`select count(*) n from chat.teacher where id = '${t.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.person_occasion where teacher_id = '${t.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.work_task where id = '${done}'`)).toBe(0);
    // The handed-on task stays with its new person.
    expect(await count(`select count(*) n from chat.work_task where id = '${taskA}'`)).toBe(1);
    // Payroll: the draft is gone, the payee stays as a named shell with its slips.
    expect(await count(`select count(*) n from chat.payroll_line where payee_id = '${payeeId}'`)).toBe(0);
    const shell = (await g.prisma.$queryRawUnsafe<Array<{ person_name: string; teacher_id: string | null; staff_id: string | null; purged_at: Date | null }>>(
      `select person_name, teacher_id, staff_id, purged_at from chat.payroll_payee where id = '${payeeId}'`))[0]!;
    expect(shell).toMatchObject({ person_name: t.name, teacher_id: null, staff_id: null });
    expect(shell.purged_at).not.toBeNull();
    expect(await count(`select count(*) n from chat.payroll_slip where id = '${approved}' and status = 'approved'`)).toBe(1);
    expect(await count(`select count(*) n from chat.payroll_slip where id = '${paid}' and status = 'paid'`)).toBe(1);
    // The other teacher's trial chat is untouched.
    expect(await count(`select count(*) n from chat.conversation where id = '${otherConv}' and trial_teacher_id = '${other.id}'`)).toBe(1);
  });

  it('a trial chat closed with a note stays as history with no teacher', async () => {
    const t = m.teachers[3]!;
    const account = await accountOf(t.subject);
    const conv = await trialChat(t.id, 'Trial chat C');
    await resolveTrial(account, conv, 'close', null, 'الحصة اتلغت');
    expect((await preview(account)).blockers).toEqual([]);
    await purge(account);
    expect(await count(`select count(*) n from chat.conversation where id = '${conv}' and trial_teacher_id is null and archived_at is not null`)).toBe(1);
    expect(await count(`select count(*) n from chat.audit_log where action = 'account.purge_trial_resolved' and entity_id = '${conv}'`)).toBe(1);
  });

  it('a payee with only drafts goes with the person; a task they set for someone else stays, its creator erased', async () => {
    const t = m.teachers[4]!;
    const account = await accountOf(t.subject);
    const payeeId = await payee(t.id);
    await purge(account);
    expect(await count(`select count(*) n from chat.payroll_payee where id = '${payeeId}'`)).toBe(0);

    const leaver = await newStaff('leaver');
    const other = m.supervisors[1]!;
    const task = await manualTask(leaver.id, 'staff', other.id, 'Set by the leaver');
    expect((await preview(leaver.accountId)).blockers).toEqual([]);
    await purge(leaver.accountId);
    expect(await count(`select count(*) n from chat.work_task where id = '${task}' and created_by is null and creator_erased`)).toBe(1);
  });

  it('a refusal found mid-way keeps the name, names the table and counts the rows', async () => {
    const sup = await newStaff('payer');
    const supAccount = sup.accountId;
    // A payment this person recorded by hand cannot lose its recorder.
    await g.prisma.$executeRawUnsafe(
      `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference)
       values ('${randomUUID()}', '${orgId}', '${m.families[2]!.id}', 'Child', 'cash', 100, 'USD', current_date, '${sup.id}', 'manual-recorder')`,
    );
    const p = await preview(supAccount);
    expect(p.name).toBe(sup.name);
    expect(p.kind).toBe('staff');
    expect(p.blockers).toEqual([expect.objectContaining({ code: 'cannot_detach', table: 'payment', columns: ['recorded_by'], count: 1 })]);
  });
});
