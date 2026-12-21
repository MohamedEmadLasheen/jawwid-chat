/**
 * PD-73 "Delete account completely" over real HTTP, as the Admin Web uses it.
 *
 *   1. a family entered by hand (parent e-mail + phone, a child), with a manual payment, an invoice and an
 *      instalment marked paid by hand: the preview counts them (invoice count and total) and does not block
 *   2. the confirmation: no reason, or a wrong name, deletes nothing; the right name does; one audit line
 *   3. the same e-mail then signs up again in ANOTHER role (a teacher), and the same phone enters a new family
 *   4. who may: the Operations manager a parent, the Teachers manager a teacher, never across departments, never a
 *      department member; the super admin anyone but the super admin's own account
 *   5. a real card payment stops it and the answer names the payment
 *
 * Synthetic people only (G-20).
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { AccountAdminModule } from '../../src/account-admin/account-admin.module';
import { NewStudentsModule } from '../../src/new-students/new-students.module';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { backfillFamilyContactKeys } from '../../src/parent-profile/family-contact-keys';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd72-purge-http-password-1';
const DOMAIN = 'pd72http.qa.jawwid.test';
const SLUG = 'pd72h-';
const OWNER = `owner@${DOMAIN}`;

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let ownerStaffId: string;
let app: INestApplication;
let base: string;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function http(subject: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${await tokenFor(subject)}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string; detail?: { blockers?: Array<{ code: string }> } } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json };
}
const count = async (sql: string) => Number((await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(sql))[0]!.n);
const accountOf = async (subject: string) => (await g.prisma.account.findFirstOrThrow({ where: { subject }, select: { id: true } })).id;

let seq = 0;
const phone = () => `010${String(20_000_000 + ++seq).slice(-8)}`;

/** The family an Operations member entered by hand: parent e-mail + phone, a child. */
async function enterFamily(subject: string, parent: Record<string, unknown>) {
  return http(subject, 'POST', '/family-intake', { intakeId: randomUUID(), parent, children: [{ name: 'child_http' }] });
}

async function addManualMoney(familyId: string) {
  const instalment = randomUUID();
  const payment = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.family_instalment (id, organization_id, family_id, label, amount_minor, currency, due_date, created_by)
     values ('${instalment}', '${orgId}', '${familyId}', 'Month 1', 7000, 'USD', current_date, '${ownerStaffId}')`,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference, instalment_id)
     values ('${payment}', '${orgId}', '${familyId}', 'child_http', 'bank_transfer', 7000, 'USD', current_date, '${ownerStaffId}', 'by hand', '${instalment}')`,
  );
  await g.prisma.$executeRawUnsafe(
    `insert into chat.invoice (organization_id, number, payment_id, family_id, snapshot) values ('${orgId}', 'INV-H-${++seq}', '${payment}', '${familyId}', '{}'::jsonb)`,
  );
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-73 QA academy')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: OWNER, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    ownerStaffId = (await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } })).id;
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });

  // The hand-entry of families opens once every existing parent is keyed (PD-42).
  await backfillFamilyContactKeys(g.prisma, { apply: true, acceptGaps: true });

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, AccountAdminModule, NewStudentsModule, TeacherFileModule, LessonModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('PD-73 over HTTP', () => {
  const email = `reuse.${randomUUID().slice(0, 8)}@${DOMAIN}`;
  const number = phone();

  it('a test parent with manual money: preview, confirm, delete; then the same e-mail is a teacher and the same phone a new family', async () => {
    const entered = await enterFamily(m.supervisors[0]!.subject, { name: 'Test Parent', email, phone: number });
    expect(entered.status).toBeLessThan(300);
    const familyId = entered.json.familyId as string;
    await addManualMoney(familyId);
    const accountId = await accountOf(email);
    expect(await count(`select count(*) n from chat.family_contact_key where family_id = '${familyId}'`)).toBeGreaterThan(0);

    const pre = await http(OWNER, 'GET', `/admin/accounts/${accountId}/purge-preview`);
    expect(pre.status).toBe(200);
    expect(pre.json.blockers).toEqual([]);
    expect(pre.json.name).toBe('Test Parent');
    expect(pre.json.invoices).toEqual([expect.objectContaining({ currency: 'USD', count: 1, totalMinor: 7000 })]);
    expect(pre.json.instalments).toEqual([expect.objectContaining({ count: 1, totalMinor: 7000 })]);
    expect(pre.json.tables).toMatchObject({ account: 1, contact: 1, family: 1, learner: 1, invoice: 1, payment: 1 });
    expect(pre.json.tables.family_contact_key).toBeGreaterThan(0);
    expect(await count(`select count(*) n from chat.family where id = '${familyId}'`)).toBe(1);

    // No reason / a wrong name: nothing is deleted.
    expect((await http(OWNER, 'POST', `/admin/accounts/${accountId}/purge`, { confirmName: 'Test Parent' })).status).toBe(400);
    expect((await http(OWNER, 'POST', `/admin/accounts/${accountId}/purge`, { reason: 'test', confirmName: 'Somebody Else' })).status).toBe(400);
    expect(await count(`select count(*) n from chat.account where id = '${accountId}'`)).toBe(1);

    const done = await http(OWNER, 'POST', `/admin/accounts/${accountId}/purge`, { reason: 'manual test account', confirmName: ' test  parent ' });
    expect(done.status).toBe(200);
    expect(done.json).toMatchObject({ deleted: true, kind: 'family', name: 'Test Parent' });
    for (const sql of [
      `select count(*) n from chat.account where id = '${accountId}'`,
      `select count(*) n from chat.family where id = '${familyId}'`,
      `select count(*) n from chat.family_contact_key where family_id = '${familyId}'`,
      `select count(*) n from chat.invoice where family_id = '${familyId}'`,
    ]) expect({ sql, n: await count(sql) }).toEqual({ sql, n: 0 });
    const audit = await g.prisma.$queryRaw<Array<{ actor_id: string; reason: string }>>`select actor_id, reason from chat.audit_log where action = 'account.purged' and entity_id = ${accountId}::uuid`;
    expect(audit).toEqual([{ actor_id: ownerStaffId, reason: 'manual test account' }]);

    // The same e-mail, another role.
    const teacher = await http(m.teachersManager.subject, 'POST', '/teachers', { id: randomUUID(), name: 'Test Parent Now Teacher', email, confirmSimilarName: true });
    expect(teacher.status).toBeLessThan(300);
    expect(await count(`select count(*) n from chat.account where subject = '${email}' and kind = 'teacher'`)).toBe(1);
    // The same phone, a new family.
    const again = await enterFamily(m.supervisors[0]!.subject, { name: 'Test Parent Again', phone: number });
    expect(again.status).toBeLessThan(300);
    expect(again.json.familyId).not.toBe(familyId);
  });

  it('who may: the Teachers manager the teacher, the Operations manager the parent; never across, never a member', async () => {
    const teacherAccount = await accountOf(email);
    const parentFamily = (await g.prisma.$queryRaw<Array<{ id: string }>>`select f.id from chat.family f join chat.contact c on c.family_id = f.id where c.name = 'Test Parent Again'`)[0]!.id;
    const parentAccount = (await g.prisma.contact.findFirstOrThrow({ where: { familyId: parentFamily } })).accountId;
    // The second family has no account yet (phone only): give it one to delete.
    const pa = parentAccount ?? (await g.prisma.account.create({ data: { organizationId: orgId, subject: `again.${randomUUID().slice(0, 6)}@${DOMAIN}`, kind: 'family', status: 'active', isActive: true } })).id;
    if (!parentAccount) await g.prisma.contact.updateMany({ where: { familyId: parentFamily }, data: { accountId: pa } });

    // Across departments, and members: refused.
    expect((await http(m.operationsManager.subject, 'GET', `/admin/accounts/${teacherAccount}/purge-preview`)).status).toBe(403);
    expect((await http(m.teachersManager.subject, 'GET', `/admin/accounts/${pa}/purge-preview`)).status).toBe(403);
    expect((await http(m.supervisors[0]!.subject, 'GET', `/admin/accounts/${pa}/purge-preview`)).status).toBe(403);
    // The owner's own account: refused.
    expect((await http(OWNER, 'GET', `/admin/accounts/${await accountOf(OWNER)}/purge-preview`)).status).toBe(403);

    const gone = await http(m.teachersManager.subject, 'POST', `/admin/accounts/${teacherAccount}/purge`, { reason: 'test', confirmName: 'Test Parent Now Teacher' });
    expect(gone.status).toBe(200);
    expect((await http(m.operationsManager.subject, 'POST', `/admin/accounts/${pa}/purge`, { reason: 'test', confirmName: 'Test Parent Again' })).status).toBe(200);
    expect(await count(`select count(*) n from chat.account where id in ('${teacherAccount}', '${pa}')`)).toBe(0);
    expect(await count(`select count(*) n from chat.conversation where supervised_teacher_id is not null and organization_id = '${orgId}' and supervised_teacher_id not in (select id from chat.teacher)`)).toBe(0);
  });

  it('a real card payment stops it, and the answer names the payment', async () => {
    const r = await enterFamily(m.supervisors[0]!.subject, { name: 'Card Parent', email: `card.${randomUUID().slice(0, 6)}@${DOMAIN}` });
    const familyId = r.json.familyId as string;
    await g.prisma.$executeRawUnsafe(
      `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, reference, stripe_checkout_session_id, stripe_payment_intent_id, stripe_charge_id, stripe_customer_id, payment_method_type, card_brand, card_last4)
       values ('${randomUUID()}', '${orgId}', '${familyId}', 'child_http', 'card', 12300, 'USD', current_date, 'ch', 'cs_h72', 'pi_3h72card', 'ch_h72', 'cus_h72', 'card', 'visa', '4242')`,
    );
    const accountId = (await g.prisma.contact.findFirstOrThrow({ where: { familyId } })).accountId!;
    const pre = await http(OWNER, 'GET', `/admin/accounts/${accountId}/purge-preview`);
    expect(pre.json.blockers).toEqual([expect.objectContaining({ code: 'live_card_payment', amountMinor: 12300, cardLast4: '4242' })]);
    const refused = await http(OWNER, 'POST', `/admin/accounts/${accountId}/purge`, { reason: 'test', confirmName: 'Card Parent' });
    expect(refused.status).toBe(409);
    expect(refused.json.error?.detail?.blockers).toEqual([expect.objectContaining({ code: 'live_card_payment' })]);
    expect(await count(`select count(*) n from chat.account where id = '${accountId}'`)).toBe(1);
  });

  it('a teacher with open work and a live trial chat: the owner resolves each item over HTTP, then deletes', async () => {
    const t = m.teachers[7]!;
    const other = m.teachers[8]!;
    const account = await accountOf(t.subject);
    const taskId = randomUUID();
    await g.prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`select set_config('chat.task_actor', '${ownerStaffId}', true)`);
      await tx.$executeRawUnsafe(
        `insert into chat.work_task (id, organization_id, kind, assignee_teacher_id, title, created_by) values ('${taskId}', '${orgId}', 'manual', '${t.id}', 'Call the family', '${ownerStaffId}')`,
      );
    });
    const convId = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.conversation (id, organization_id, type, trial_teacher_id, title) values ('${convId}', '${orgId}', 'trial_group', '${t.id}', 'Trial chat')`);

    const pre = await http(OWNER, 'GET', `/admin/accounts/${account}/purge-preview`);
    expect(pre.status).toBe(200);
    expect(pre.json.name).toBe(t.name);
    expect(pre.json.blockers.map((b: { code: string }) => b.code).sort()).toEqual(['trial_conversation', 'work_task']);
    const refused = await http(OWNER, 'POST', `/admin/accounts/${account}/purge`, { reason: 'test', confirmName: t.name });
    expect(refused.status).toBe(409);
    expect((refused.json.error?.detail?.blockers ?? []).map((b: { code: string }) => b.code).sort()).toEqual(['trial_conversation', 'work_task']);

    // The pickers: live staff and teachers, never the person leaving.
    const targets = await http(OWNER, 'GET', `/admin/accounts/${account}/purge-targets`);
    expect(targets.status).toBe(200);
    expect(targets.json.teachers.map((x: { id: string }) => x.id)).toContain(other.id);
    expect(targets.json.teachers.map((x: { id: string }) => x.id)).not.toContain(t.id);
    expect(targets.json.staff.length).toBeGreaterThan(0);

    // Bad input is refused; the wrong department's manager may not resolve.
    expect((await http(OWNER, 'POST', `/admin/accounts/${account}/purge-resolve/task`, { taskId, action: 'close' })).json.error?.detail).toEqual({ reason: 'note_required' });
    expect((await http(OWNER, 'POST', `/admin/accounts/${account}/purge-resolve/task`, { taskId: 'nope', action: 'close', note: 'x' })).status).toBe(400);
    expect((await http(m.operationsManager.subject, 'POST', `/admin/accounts/${account}/purge-resolve/task`, { taskId, action: 'close', note: 'x' })).status).toBe(403);

    const handed = await http(OWNER, 'POST', `/admin/accounts/${account}/purge-resolve/task`, { taskId, action: 'reassign', to: { kind: 'teacher', id: other.id }, note: 'handed on' });
    expect(handed.status).toBe(200);
    const closed = await http(OWNER, 'POST', `/admin/accounts/${account}/purge-resolve/trial`, { conversationId: convId, action: 'close', note: 'الحصة اتلغت' });
    expect(closed.status).toBe(200);
    expect(await count(`select count(*) n from chat.work_task where id = '${taskId}' and assignee_teacher_id = '${other.id}'`)).toBe(1);

    expect((await http(OWNER, 'GET', `/admin/accounts/${account}/purge-preview`)).json.blockers).toEqual([]);
    expect((await http(OWNER, 'POST', `/admin/accounts/${account}/purge`, { reason: 'test', confirmName: t.name })).status).toBe(200);
  });
});
