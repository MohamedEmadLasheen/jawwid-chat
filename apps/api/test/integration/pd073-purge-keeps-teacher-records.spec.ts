/**
 * PD-73 amendment · "Delete account completely" keeps the records about a teacher (not the lessons: owner, 2026-12-20).
 *
 *   1. a family with a complaint, praise, a lesson report and a violation: the family's data goes with ALL its lessons and
 *      their report (and a violation of one of them); the complaint and praise still show on the teacher; the shells carry no personal data
 *   2. the preview says how many teacher records will stay, and changes nothing
 *   3. a staff member who wrote an entry about a teacher: the entry stays, its author is a deleted account
 *   4. the self-service "delete my account" (chat.erase_account) leaves the same records in place
 *   5. every lesson, taught or still open, goes with the family
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import { hashPassword } from '@platform/auth/password';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

jest.setTimeout(300_000);

const PASSWORD = 'pd72-purge-spec-password-1';
const DOMAIN = 'pd72purge.qa.jawwid.test';
const g = buildGraph();
let orgId: string;
let m: SeedManifest;
let adminStaffId: string;

type Purge = {
  deleted: boolean;
  kind: string;
  name: string;
  tables: Record<string, number> & { _money?: { invoices: Array<{ count: number; totalMinor: string | number }> } };
  blockers: Array<{ code: string; [k: string]: unknown }>;
  warnings: Array<{ code: string; count?: number }>;
  objectKeys: string[];
};
const preview = async (accountId: string, actor = adminStaffId) =>
  (await g.prisma.$queryRaw<Array<{ r: Purge }>>`select chat.account_purge_preview(${accountId}::uuid, ${actor}::uuid) as r`)[0]!.r;
const purge = async (accountId: string, actor = adminStaffId) =>
  (await g.prisma.$queryRaw<Array<{ r: Purge }>>`select chat.account_purge(${accountId}::uuid, ${actor}::uuid, 'test account') as r`)[0]!.r;
/** The account of a seeded person, by their sign-in. */
const accountOf = async (subject: string) => (await g.prisma.account.findFirstOrThrow({ where: { subject }, select: { id: true } })).id;
const count = async (sql: string) => Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0]!.n);

/** A parent account with a family, a child, manual money and a conversation of their own. */
async function newFamily(tag: string) {
  const subject = `parent.${tag}@${DOMAIN}`;
  const account = await g.prisma.account.create({ data: { organizationId: orgId, subject, kind: 'family', status: 'active', isActive: true } });
  await g.prisma.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
  const family = await g.prisma.family.create({ data: { organizationId: orgId, displayName: `Family ${tag}`, ownerId: m.supervisors[0]!.id, language: 'ar' } });
  const contact = await g.prisma.contact.create({
    data: { organizationId: orgId, familyId: family.id, name: `Parent ${tag}`, relationship: 'parent', rolePreset: 'primary_guardian', canMessage: true, canViewProgress: true, canManageSchedule: true, canManageBilling: true, canManageContacts: true, canCancel: true, accountId: account.id, isActive: true },
  });
  await g.prisma.family.update({ where: { id: family.id }, data: { primaryContactId: contact.id } });
  const learner = await g.prisma.learner.create({ data: { organizationId: orgId, familyId: family.id, name: `Child ${tag}` } });
  const instalment = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.family_instalment (id, organization_id, family_id, label, amount_minor, currency, due_date, created_by)
     values ('${instalment}', '${orgId}', '${family.id}', 'Month 1', 5000, 'USD', current_date, '${adminStaffId}')`,
  );
  const payment = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.payment (id, organization_id, family_id, learner_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference, instalment_id)
     values ('${payment}', '${orgId}', '${family.id}', '${learner.id}', 'Child ${tag}', 'cash', 5000, 'USD', current_date, '${adminStaffId}', 'manual-${tag}', '${instalment}')`,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.invoice (organization_id, number, payment_id, family_id, snapshot)
     values ('${orgId}', 'INV-${tag}', '${payment}', '${family.id}', '{}'::jsonb)`,
  );
  await g.prisma.$executeRawUnsafe(
    `update chat.family_instalment set paid_on = current_date, paid_method = 'cash', paid_reference = 'by hand', paid_recorded_by = '${adminStaffId}', paid_recorded_at = now() where id = '${instalment}'`,
  ).catch(() => undefined);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.device_token (organization_id, actor_id, actor_kind, platform, token, is_active)
     values ('${orgId}', '${contact.id}', 'contact', 'android', 'tok-${tag}', true)`,
  ).catch(() => undefined);
  return { account, family, contact, learner, instalment, payment };
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'pd72-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd72-${orgId.slice(0, 8)}', 'PD-73 QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    const s = await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
    adminStaffId = s.id;
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: true });
});

afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'pd72-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd72-%'`);
  await g.prisma.$disconnect();
});


const DELETED = 'حساب محذوف';

/** Teacher records of a family, written with the guards off (the fixture is the 'before'). */
let fixture = 0;
async function teacherRecords(f: Awaited<ReturnType<typeof newFamily>>) {
  const shift = 7 * fixture++; // a teacher is never in two lessons at once
  const teacherId = m.teachers[0]!.id;
  const ids = { complaint: randomUUID(), feedback: randomUUID(), appComplaint: randomUUID(), held: randomUUID(), absent: randomUUID(), future: randomUUID(), violation: randomUUID() };
  const day = new Date(Date.now() - (3 + shift) * 86_400_000);
  const startsHeld = new Date(day.getTime() - 3_600_000);
  const startsAbsent = new Date(day.getTime() - 2 * 86_400_000);
  const startsFuture = new Date(Date.now() + (40 + shift) * 86_400_000);
  const slot = (d: Date) => `'${d.toISOString()}'::timestamptz, '${new Date(d.getTime() + 30 * 60_000).toISOString()}'::timestamptz`;
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
    await tx.$executeRawUnsafe(
      `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, outcome, outcome_by_kind, outcome_by, outcome_at, created_by_kind)
       values ('${ids.held}', '${orgId}', '${f.learner.id}', '${teacherId}', 'regular', ${slot(startsHeld)}, 'held', 'teacher', '${teacherId}', now(), 'system'),
              ('${ids.absent}', '${orgId}', '${f.learner.id}', '${teacherId}', 'regular', ${slot(startsAbsent)}, 'teacher_no_show', 'staff', '${adminStaffId}', now(), 'system')`,
    );
    await tx.$executeRawUnsafe(
      `update chat.lesson set absence_basis = 'teacher_apology' where id = '${ids.absent}'`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind)
       values ('${ids.future}', '${orgId}', '${f.learner.id}', '${teacherId}', 'regular', ${slot(startsFuture)}, 'system')`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by_kind, entered_by) values ('${ids.held}', '${orgId}', '${teacherId}', 'Surah topic', 'teacher', '${teacherId}')`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.teacher_violation (id, organization_id, teacher_id, lesson_id, kind, occurred_at, month, recorded_by)
       values ('${ids.violation}', '${orgId}', '${teacherId}', '${ids.absent}', 'teacher_no_show', '${startsAbsent.toISOString()}', date_trunc('month', '${startsAbsent.toISOString()}'::timestamptz)::date, '${adminStaffId}')`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.teacher_supervision_entry (id, organization_id, teacher_id, kind, body, created_by, complaint_source, family_id, learner_id)
       values ('${ids.complaint}', '${orgId}', '${teacherId}', 'complaint', 'Management complaint', '${adminStaffId}', 'management', '${f.family.id}', '${f.learner.id}')`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.parent_feedback (id, organization_id, family_id, contact_id, learner_id, teacher_id, category, body)
       values ('${ids.feedback}', '${orgId}', '${f.family.id}', '${f.contact.id}', '${f.learner.id}', '${teacherId}', 'complaint', 'Parent complaint')`,
    );
    await tx.$executeRawUnsafe(
      `insert into chat.teacher_supervision_entry (id, organization_id, teacher_id, kind, body, complaint_source, parent_feedback_id, family_id, learner_id)
       values ('${ids.appComplaint}', '${orgId}', '${teacherId}', 'complaint', 'Parent complaint', 'parent_app', '${ids.feedback}', '${f.family.id}', '${f.learner.id}')`,
    );
  });
  return { teacherId, ids };
}

/** What the teacher's file and statistics read, as one comparable value. */
async function teacherView(teacherId: string, ids: { held: string; absent: string; violation: string; complaint: string; feedback: string; appComplaint: string }) {
  const one = async (sql: string) => g.prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(sql);
  return {
    stats: await one(`select category, kind, counted, sum(lessons)::int lessons, sum(minutes)::int minutes
        from chat.teacher_lesson_stats('${orgId}', now() - interval '60 days', now() + interval '60 days')
       where teacher_id = '${teacherId}' and category in ('held', 'teacher_no_show') group by 1, 2, 3 order by 1, 2, 3`),
    lessons: await one(`select id::text, outcome, starts_at, ends_at, chat.lesson_counts(l) counted from chat.lesson l where id in ('${ids.held}', '${ids.absent}') order by id`),
    reports: await one(`select lesson_id::text, covered from chat.lesson_report where lesson_id in ('${ids.held}', '${ids.absent}')`),
    violations: await one(`select id::text, kind from chat.teacher_violation where id = '${ids.violation}'`),
    entries: await one(`select id::text, kind, body, complaint_source from chat.teacher_supervision_entry where id in ('${ids.complaint}', '${ids.appComplaint}') order by id`),
    feedback: await one(`select id::text, category, body, status from chat.parent_feedback where id = '${ids.feedback}'`),
  };
}

describe('PD-73 amendment: a purge keeps what belongs to the teacher', () => {
  it('a family: its data and ALL its lessons (with their reports) go; the complaint and praise stay on the teacher', async () => {
    const f = await newFamily('keep');
    const { teacherId, ids } = await teacherRecords(f);
    const before = await teacherView(teacherId, ids);
    expect(before.stats).not.toEqual([]);
    expect(before.reports).toHaveLength(1);
    expect(before.violations).toHaveLength(1);
    expect(before.entries).toHaveLength(2);

    const p = await preview(f.account.id);
    expect(p.blockers).toEqual([]);
    const kept = (p.tables as unknown as { _kept: Record<string, number> })._kept;
    expect(kept).toMatchObject({ teacher_supervision_entry: 2, parent_feedback: 1 });
    expect(kept).not.toHaveProperty('teacher_violation'); // a violation of a lesson goes with that lesson
    // Owner, 2026-12-20: lessons are the family's data and go with it.
    expect(kept).not.toHaveProperty('lesson');
    expect(kept).not.toHaveProperty('lesson_report');
    expect(await count(`select count(*) n from chat.account where id = '${f.account.id}'`)).toBe(1);
    expect(await count(`select count(*) n from chat.lesson where id = '${ids.future}'`)).toBe(1);

    const out = await purge(f.account.id);
    expect(out.deleted).toBe(true);

    // The teacher's records are as they were; the lessons and their report are gone (the violation's lesson is released).
    const after = await teacherView(teacherId, ids);
    expect(after.entries).toEqual(before.entries);
    expect(after.feedback).toEqual(before.feedback);
    expect(after.violations).toEqual([]);
    expect(after.lessons).toEqual([]);
    expect(after.reports).toEqual([]);
    expect(await count(`select count(*) n from chat.lesson where id in ('${ids.held}', '${ids.absent}')`)).toBe(0);
    // The family's side is gone.
    expect(await count(`select count(*) n from chat.account where id = '${f.account.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.account_credential where account_id = '${f.account.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.payment where family_id = '${f.family.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.invoice where family_id = '${f.family.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.family_instalment where family_id = '${f.family.id}'`)).toBe(0);
    // A future lesson is the family's booking.
    expect(await count(`select count(*) n from chat.lesson where id = '${ids.future}'`)).toBe(0);
    // What stays hangs on empty shells that say so.
    const shell = await g.prisma.$queryRawUnsafe<Array<{ l: string; f: string; c: string; acc: string | null; lt: string | null; pf: unknown }>>(
      `select l.name l, f.display_name f, c.name c, c.account_id::text acc, l.teacher_id::text lt, f.purged_at pf
         from chat.learner l join chat.family f on f.id = l.family_id join chat.contact c on c.family_id = f.id where l.id = '${f.learner.id}'`);
    expect(shell).toEqual([expect.objectContaining({ l: DELETED, f: DELETED, c: DELETED, acc: null, lt: null })]);
    expect(shell[0]!.pf).not.toBeNull();
    // The audit line says what stayed.
    const audit = await g.prisma.$queryRaw<Array<{ after: { kept: Record<string, number> } }>>`
      select after from chat.audit_log where action = 'account.purged' and entity_id = ${f.account.id}::uuid`;
    expect(audit[0]!.after.kept).toMatchObject({ parent_feedback: 1 });
    expect(audit[0]!.after.kept).not.toHaveProperty('lesson');
    // The e-mail is free again.
    expect((await g.prisma.account.create({ data: { organizationId: orgId, subject: `parent.keep@${DOMAIN}`, kind: 'teacher', status: 'active', isActive: true } })).id).toBeTruthy();
  });

  it('a family with nothing about a teacher goes whole, no shell left', async () => {
    const f = await newFamily('plain');
    const p = await preview(f.account.id);
    expect((p.tables as unknown as { _kept: Record<string, number> })._kept).toEqual({});
    expect((await purge(f.account.id)).deleted).toBe(true);
    for (const t of ['family', 'learner', 'contact']) expect(await count(`select count(*) n from chat.${t} where id in ('${f.family.id}', '${f.learner.id}', '${f.contact.id}')`)).toBe(0);
  });

  it('a staff member who wrote an entry about a teacher: it stays, the author is a deleted account', async () => {
    const teacherId = m.teachers[0]!.id;
    const accountId = randomUUID();
    const staffId = randomUUID();
    const entryId = randomUUID();
    await g.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`set local session_replication_role = replica`);
      await tx.$executeRawUnsafe(`insert into chat.account (id, organization_id, subject, kind, status, is_active) values ('${accountId}', '${orgId}', 'spec.author@${DOMAIN}', 'staff', 'active', true)`);
      await tx.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role, is_active, account_id) values ('${staffId}', '${orgId}', 'Spec Author', 'admin', true, '${accountId}')`);
      await tx.$executeRawUnsafe(
        `insert into chat.teacher_supervision_entry (id, organization_id, teacher_id, kind, body, created_by, complaint_source)
         values ('${entryId}', '${orgId}', '${teacherId}', 'complaint', 'Written by a member of staff', '${staffId}', 'management')`);
    });
    expect((await purge(accountId)).deleted).toBe(true);
    const row = await g.prisma.$queryRawUnsafe<Array<{ body: string; created_by: string | null; author_erased: boolean }>>(
      `select body, created_by::text, author_erased from chat.teacher_supervision_entry where id = '${entryId}'`);
    expect(row).toEqual([{ body: 'Written by a member of staff', created_by: null, author_erased: true }]);
    expect(await count(`select count(*) n from chat.staff where id = '${staffId}'`)).toBe(0);
  });

  it('the self-service delete (erase_account) leaves the same records in place', async () => {
    const f = await newFamily('self');
    const { teacherId, ids } = await teacherRecords(f);
    const before = await teacherView(teacherId, ids);
    await g.prisma.$queryRawUnsafe(`select chat.erase_account('${f.account.id}'::uuid, 'account deleted by its holder', '{}'::text[])`);
    expect(await teacherView(teacherId, ids)).toEqual(before);
  });
});
