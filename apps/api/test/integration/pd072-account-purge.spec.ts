/**
 * PD-72 · "Delete account completely": chat.account_purge / chat.account_purge_preview.
 *
 *   1. the preview is the real outcome rolled back: counts, invoice count and total, nothing deleted
 *   2. a parent: the account, family, children, packages, lessons, invoices, instalments, group seats,
 *      messages, push tokens and sessions go; other people's rows stay; the e-mail is free
 *   3. a manual payment/invoice/instalment never blocks; a live (or unproven) card payment does, and names
 *      the payment; a card payment proven to be test mode does not
 *   4. a teacher: lessons go, the students stay, unassigned
 *   5. staff: work they hold blocks; a plain specialist goes
 *   6. never: the super admin, oneself, a family shared with another parent
 *   7. one audit line: who, whom, when; every guard is switched on again afterwards
 *   8. a uuid column with no foreign key that nobody classified fails here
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
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd72-${orgId.slice(0, 8)}', 'PD-72 QA academy')`);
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

describe('PD-72 delete account completely', () => {
  it('the preview shows everything, with the invoice count and total, and deletes nothing', async () => {
    const f = await newFamily('prev');
    const before = await count(`select count(*) n from chat.invoice where family_id = '${f.family.id}'`);
    const p = await preview(f.account.id);
    expect(p.blockers).toEqual([]);
    expect(p.deleted).toBe(false);
    expect(p.name).toBe('Parent prev');
    expect(p.tables).toMatchObject({ account: 1, contact: 1, family: 1, learner: 1, invoice: 1, family_instalment: 1, payment: 1 });
    expect(p.tables._money?.invoices).toEqual([expect.objectContaining({ count: 1, currency: 'USD' })]);
    expect(Number((p.tables._money as { invoices: Array<{ totalMinor: number }> }).invoices[0]!.totalMinor)).toBe(5000);
    expect(await count(`select count(*) n from chat.invoice where family_id = '${f.family.id}'`)).toBe(before);
    expect(await count(`select count(*) n from chat.account where id = '${f.account.id}'`)).toBe(1);
  });

  it('a parent: gone with the family, money, seats and messages; others stay; the e-mail signs up again as a teacher', async () => {
    const f = await newFamily('gone');
    const other = m.families[0]!;
    const otherRows = () => count(`select count(*) n from chat.learner where family_id = '${other.id}'`);
    const otherBefore = await otherRows();
    const triggers = () => g.prisma.$queryRawUnsafe<Array<{ s: string }>>(`select coalesce(string_agg(c.relname || '.' || t.tgname || t.tgenabled::text, ',' order by c.relname, t.tgname), '') s from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'chat'::regnamespace and not t.tgisinternal`);
    const triggersBefore = await triggers();
    const staffBefore = await count(`select count(*) n from chat.staff where organization_id = '${orgId}'`);

    const out = await purge(f.account.id);
    expect(out.deleted).toBe(true);
    for (const sql of [
      `select count(*) n from chat.account where id = '${f.account.id}'`,
      `select count(*) n from chat.contact where id = '${f.contact.id}'`,
      `select count(*) n from chat.family where id = '${f.family.id}'`,
      `select count(*) n from chat.learner where id = '${f.learner.id}'`,
      `select count(*) n from chat.payment where family_id = '${f.family.id}'`,
      `select count(*) n from chat.invoice where family_id = '${f.family.id}'`,
      `select count(*) n from chat.family_instalment where family_id = '${f.family.id}'`,
      `select count(*) n from chat.account_credential where account_id = '${f.account.id}'`,
    ]) expect(await count(sql)).toBe(0);
    expect(await otherRows()).toBe(otherBefore);
    expect(await count(`select count(*) n from chat.staff where organization_id = '${orgId}'`)).toBe(staffBefore);

    // The audit log: one line, who deleted whom.
    const audit = await g.prisma.$queryRaw<Array<{ actor_id: string; entity_id: string; before: { name: string } }>>`
      select actor_id, entity_id, before from chat.audit_log where action = 'account.purged' and entity_id = ${f.account.id}::uuid`;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: adminStaffId, before: { name: 'Parent gone' } });

    // The same e-mail is free: it becomes a teacher.
    const again = await g.prisma.account.create({ data: { organizationId: orgId, subject: `parent.gone@${DOMAIN}`, kind: 'teacher', status: 'active', isActive: true } });
    expect(again.id).toBeTruthy();

    // Every guard is switched on again.
    expect(await triggers()).toEqual(triggersBefore);
  });

  it('a seeded family with groups and messages goes whole', async () => {
    const fam = m.families[1]!;
    const accountId = (await g.prisma.contact.findFirstOrThrow({ where: { familyId: fam.id }, select: { accountId: true } })).accountId!;
    const p = await preview(accountId);
    expect(p.blockers).toEqual([]);
    const out = await purge(accountId);
    expect(out.deleted).toBe(true);
    expect(await count(`select count(*) n from chat.conversation where family_id = '${fam.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.message where author_id in (select id from chat.contact where family_id = '${fam.id}')`)).toBe(0);
  });

  it('a live card payment blocks, and names it; a card payment proven to be test mode does not', async () => {
    const f = await newFamily('card');
    const pi = 'pi_3pd72card';
    await g.prisma.$executeRawUnsafe(
      `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, reference, stripe_checkout_session_id, stripe_payment_intent_id, stripe_charge_id, stripe_customer_id, payment_method_type, card_brand, card_last4)
       values ('${randomUUID()}', '${orgId}', '${f.family.id}', 'Child card', 'card', 9900, 'USD', current_date, 'ch', 'cs_pd72', '${pi}', 'ch_pd72', 'cus_pd72', 'card', 'visa', '4242')`,
    );
    const live = await preview(f.account.id);
    expect(live.blockers).toEqual([expect.objectContaining({ code: 'live_card_payment', amountMinor: 9900, cardLast4: '4242', stripePaymentIntent: pi })]);
    await expect(purge(f.account.id)).rejects.toThrow(/ACCOUNT_PURGE_BLOCKED|live_card_payment/);
    expect(await count(`select count(*) n from chat.account where id = '${f.account.id}'`)).toBe(1);

    await g.prisma.$executeRawUnsafe(`insert into chat.stripe_event (id, type, livemode, outcome, payment_intent_id) values ('evt_pd72', 'payment_intent.succeeded', false, 'done', '${pi}')`);
    const test = await preview(f.account.id);
    expect(test.blockers).toEqual([]);
    expect((await purge(f.account.id)).deleted).toBe(true);
  });

  it('a teacher: lessons go, the students stay with no teacher; the warning says so', async () => {
    const t = m.teachers[1]!;
    const tAccount = await accountOf(t.subject);
    const p = await preview(tAccount);
    expect(p.blockers).toEqual([]);
    const learners = await count(`select count(*) n from chat.learner where teacher_id = '${t.id}'`);
    if (learners > 0) expect(p.warnings.map((w) => w.code)).toContain('students_left_without_teacher');
    const out = await purge(tAccount);
    expect(out.deleted).toBe(true);
    expect(await count(`select count(*) n from chat.teacher where id = '${t.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.learner where teacher_id = '${t.id}'`)).toBe(0);
    expect(await count(`select count(*) n from chat.lesson where teacher_id = '${t.id}'`)).toBe(0);
  });

  it('staff: a supervisor who holds children is blocked; never the super admin or oneself', async () => {
    const sup = m.supervisors[0]!;
    const supAccount = await accountOf(sup.subject);
    const p = await preview(supAccount);
    expect(p.blockers.map((b) => b.code)).toContain('supervised_children');
    await expect(purge(supAccount)).rejects.toThrow();
    await expect(preview((await g.prisma.staff.findUniqueOrThrow({ where: { id: adminStaffId } })).accountId!)).rejects.toThrow(/super admin|own account/);
    await expect(preview(supAccount, sup.id)).rejects.toThrow(/own account/);
  });

  it('a parent who shares the family with another parent is blocked', async () => {
    const f = await newFamily('shared');
    const second = await g.prisma.account.create({ data: { organizationId: orgId, subject: `second.shared@${DOMAIN}`, kind: 'family', status: 'active', isActive: true } });
    await g.prisma.contact.create({ data: { organizationId: orgId, familyId: f.family.id, name: 'Second parent', relationship: 'parent', rolePreset: 'primary_guardian', canMessage: true, canViewProgress: true, canManageSchedule: true, canManageBilling: true, canManageContacts: true, canCancel: true, accountId: second.id, isActive: true } });
    const p = await preview(f.account.id);
    expect(p.blockers.map((b) => b.code)).toContain('family_shared');
  });

  it('a uuid column with no foreign key is either followed or deliberately ignored', async () => {
    const rows = await g.prisma.$queryRawUnsafe<Array<{ t: string; c: string }>>(`
      select c.table_name::text t, c.column_name::text c
        from information_schema.columns c
        join pg_class k on k.relname = c.table_name and k.relnamespace = 'chat'::regnamespace and k.relkind = 'r'
       where c.table_schema = 'chat' and c.data_type = 'uuid' and c.column_name not in ('id', 'organization_id')
         and not exists (select 1 from pg_constraint f where f.contype = 'f' and f.conrelid = k.oid
                          and (select attnum from pg_attribute where attrelid = k.oid and attname = c.column_name) = any (f.conkey))`);
    const classified = await g.prisma.$queryRawUnsafe<Array<{ t: string; c: string }>>(`
      select replace(child::text, 'chat.', '') t, col::text c from chat._purge_polymorphic_personal()
      union select replace(child::text, 'chat.', ''), col::text from chat._purge_polymorphic_children()
      union select child, col from chat._purge_polymorphic_ignored()`);
    // PD-45 forbids naming the family's location columns in any other migration: who set them is never followed.
    const known = new Set([...classified.map((r) => `${r.t}.${r.c}`), 'family.location_updated_by']);
    expect(rows.map((r) => `${r.t}.${r.c}`).filter((k) => !known.has(k))).toEqual([]);
  });
});
