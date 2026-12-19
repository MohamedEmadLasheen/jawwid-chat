/**
 * PEOPLE PROVISIONING, END TO END (owner decisions 2026-12-02), against a real database.
 *
 * Starts from an EMPTY organization -- one super admin and nothing else -- and walks the whole flow
 * through the HTTP API exactly as the Admin Web does:
 *
 *   A  the super admin creates the three managers and the three departments, naming each manager
 *   B  each manager adds a supervisor and a substitute for THEIR OWN department; both are placed at
 *      once, sign in with their first-login code, and hold their department's working powers (no
 *      empty page)
 *   C  the Teachers manager and a Teachers supervisor add a teacher; the teacher signs in
 *   D  an Operations supervisor, a Sales member and the Operations manager add a family and a child;
 *      the parent signs up with the code the supervisor relays
 *   E  the first real action of each role
 *   F  permission leaks: nobody reaches another department, a manager, or the super admin
 *   G  the lifecycle of one account of each type: suspend, reactivate, anonymise -- and the refusals
 *      (a seat, children, work still open)
 *   H  consistency checks on the data
 *
 * Synthetic people only. Local/CI database only.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { hashPassword } from '@platform/auth/password';
import { CommErrorCode } from '@platform/errors';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { AccountAdminModule } from '../../src/account-admin/account-admin.module';
import { AccountDeletionModule } from '../../src/account-deletion/account-deletion.module';
import { FIRST_LOGIN_MAILER, type MailSender } from '../../src/account-recovery/recovery-delivery';
import { StaffAccountsModule } from '../../src/staff-accounts/staff-accounts.module';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { WhiteboardModule } from '../../src/whiteboards/whiteboard.module';
import { BillingModule } from '../../src/billing/billing.module';
import { ScheduledCallModule } from '../../src/scheduled-calls/scheduled-call.module';
import { LessonAudioModule } from '../../src/lesson-audio/lesson-audio.module';
import { ModerationModule } from '../../src/moderation/moderation.module';
import { RewardModule } from '../../src/rewards/reward.module';
import { CertificateModule } from '../../src/certificates/certificate.module';
import { StaffProfileModule } from '../../src/staff-profile/staff-profile.module';
import { TeacherSupervisorModule } from '../../src/teacher-supervisors/teacher-supervisor.module';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const DOMAIN = 'people.qa.jawwid.test';
/** Four characters is the owner's minimum for every account (2026-10-27); the flow must work at it. */
const PASSWORD = 'abcd';
const OWNER_PASSWORD = 'people-owner-password-1';

/** Stands in for SMTP, and keeps the mail so the test can read what a person would be sent. */
const mail = { sent: [] as Array<{ to: string; subject: string; text: string }> };
const mailer: MailSender = {
  available: true,
  async send(to, message) {
    mail.sent.push({ to, ...message });
  },
};

const g = buildGraph();
let app: INestApplication;
let base: string;
let orgId: string;
const tokens = new Map<string, string>();

async function call(tok: string | null, method: string, path: string, body?: unknown) {
  const send = body !== undefined && method !== 'GET';
  const headers: Record<string, string> = send ? { 'content-type': 'application/json' } : {};
  if (tok) headers.authorization = `Bearer ${tok}`;
  const r = await fetch(`${base}${path}`, { method, headers, body: send ? JSON.stringify(body) : undefined });
  const json = (await r.json().catch(() => ({}))) as Record<string, any>;
  return { status: r.status, code: json.error?.code as string | undefined, json };
}
async function login(subject: string, password: string) {
  const r = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: subject, password }),
  });
  const json = (await r.json().catch(() => ({}))) as { accessToken?: string };
  return { status: r.status, token: json.accessToken ?? '' };
}
/** Signs in (once) and remembers the token; `fresh` signs in again, so a changed seat shows in /me. */
async function tokenOf(who: Person, fresh = false) {
  if (fresh || !tokens.has(who.email)) {
    const l = await login(who.email, who.password);
    expect({ who: who.label, status: l.status }).toEqual({ who: who.label, status: 200 });
    tokens.set(who.email, l.token);
  }
  return tokens.get(who.email)!;
}
const as = async (who: Person, method: string, path: string, body?: unknown) => call(await tokenOf(who), method, path, body);

interface Person {
  label: string;
  email: string;
  password: string;
  staffId?: string;
  accountId?: string;
  id?: string; // teacher / contact id
}
const owner: Person = { label: 'owner', email: `owner@${DOMAIN}`, password: OWNER_PASSWORD };
const email = (key: string) => `${key}-${randomUUID().slice(0, 6)}@${DOMAIN}`;

/** A person completes the first sign-in with the code they were handed, choosing a password. */
async function firstLogin(who: Person, code: string) {
  const done = await call(null, 'POST', '/auth/password-reset', { username: who.email, code, password: who.password });
  expect({ who: who.label, status: done.status }).toEqual({ who: who.label, status: 200 });
}
const mailedCode = (to: string) => [...mail.sent].reverse().find((x) => x.to === to)?.text.match(/^([0-9]{6})$/m)?.[1];

/** The super admin or a manager adds a staff account; the creator sees the code once, and it is e-mailed too. */
async function addStaff(by: Person, body: Record<string, unknown>, label: string): Promise<Person> {
  const address = email(label);
  const r = await as(by, 'POST', '/admin/staff-accounts', { name: `QA ${label}`, email: address, reason: 'people e2e', ...body });
  expect({ label, status: r.status, code: r.code }).toEqual({ label, status: 201, code: undefined });
  const code = r.json.firstLogin.code as string;
  expect(code).toMatch(/^[0-9]{6}$/);
  // The same code reached the person's inbox: the channel works and agrees with what the creator saw.
  expect(r.json.firstLogin.emailed).toBe(true);
  expect(mailedCode(address)).toBe(code);
  const person: Person = { label, email: address, password: PASSWORD, staffId: r.json.account.staffId, accountId: r.json.account.accountId };
  await firstLogin(person, code);
  return person;
}
const permsOf = async (who: Person, fresh = false) => {
  if (fresh) tokens.delete(who.email);
  const me = await call(await tokenOf(who, fresh), 'GET', '/me');
  expect(me.status).toBe(200);
  return me.json as { staffRole: string; permissions: string[] };
};

let ops: Person, sales: Person, teachersMgr: Person;
let opsSup: Person, opsBackup: Person, salesMember: Person, teachersSup: Person;
let dept: { operations: string; sales: string; teachers: string };
let teacher: Person;
let family: { parent: Person; familyId: string; learnerId: string };

/** This spec's organizations and everything of theirs, closed accounts (subject "erased:...") included. */
async function removeOrganizations() {
  const orgs = `(select id from chat.organization where slug like 'people-%')`;
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.department where organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'people-%'`);
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await removeOrganizations();
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'people-${orgId.slice(0, 8)}', 'People e2e academy')`,
  );
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: owner.email, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(OWNER_PASSWORD) } });
    const staff = await tx.staff.create({ data: { organizationId: orgId, name: 'QA Owner', role: 'super_admin', isActive: true, accountId: account.id } });
    owner.staffId = staff.id;
    owner.accountId = account.id;
  });
  await g.prisma.$executeRawUnsafe(
    `insert into chat.config (key, value) values ('intake.contact_keys_ready', 'true'::jsonb) on conflict (key) do update set value = excluded.value`,
  );
  await g.prisma.$queryRaw`SELECT chat.seed_access_role_templates(${orgId}::uuid)`;

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [
      PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule, StaffAccountsModule,
      WhiteboardModule, BillingModule, ScheduledCallModule, AccountDeletionModule, AccountAdminModule, LessonAudioModule,
      ModerationModule, RewardModule, CertificateModule, StaffProfileModule, TeacherSupervisorModule,
    ],
  })
    .overrideProvider(FIRST_LOGIN_MAILER)
    .useValue(mailer)
    .compile();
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
  await removeOrganizations();
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('A. the super admin creates the managers and the departments', () => {
  it('adds three Manager-tier accounts; each completes the first sign-in; with no seat a manager holds no staff-account key', async () => {
    ops = await addStaff(owner, { tier: 'manager' }, 'ops-manager');
    sales = await addStaff(owner, { tier: 'manager' }, 'sales-manager');
    teachersMgr = await addStaff(owner, { tier: 'manager' }, 'teachers-manager');
    for (const who of [ops, sales, teachersMgr]) {
      const me = await permsOf(who);
      expect({ who: who.label, role: me.staffRole }).toEqual({ who: who.label, role: 'manager' });
      // No department record yet: the manager holds almost nothing, and no "New account".
      expect({ who: who.label, create: me.permissions.includes('staff_accounts.create') }).toEqual({ who: who.label, create: false });
      const refused = await as(who, 'POST', '/admin/staff-accounts', { name: 'x', email: email('nope'), tier: 'specialist', reason: 'x' });
      expect({ who: who.label, status: refused.status }).toEqual({ who: who.label, status: 403 });
    }
  });

  it('creates the three departments, naming each manager (the Admin Web "create department" card)', async () => {
    const ids: Record<string, string> = {};
    for (const [kind, name, mgr] of [['operations', 'العمليات', ops], ['sales', 'المبيعات', sales], ['teachers', 'المعلمون', teachersMgr]] as const) {
      const r = await as(owner, 'POST', '/org/departments', { kind, displayName: name, managerId: mgr.staffId, reason: 'people e2e' });
      expect({ kind, status: r.status }).toEqual({ kind, status: 201 });
      ids[kind] = r.json.id;
    }
    dept = ids as typeof dept;
    const structure = await as(owner, 'GET', '/org/structure');
    expect(structure.json.departments.map((d: any) => [d.kind, d.manager?.id])).toEqual([
      ['operations', ops.staffId], ['sales', sales.staffId], ['teachers', teachersMgr.staffId],
    ]);
  });

  it('only the super admin creates departments or names a manager; a manager never runs two', async () => {
    for (const who of [ops, sales, teachersMgr]) {
      const r = await as(who, 'POST', '/org/departments', { kind: 'sales', displayName: 'x', managerId: who.staffId, reason: 'x' });
      expect({ who: who.label, status: r.status }).toEqual({ who: who.label, status: 403 });
    }
    // The database allows one department per manager.
    const twice = await as(owner, 'POST', '/org/departments', { kind: 'sales', displayName: 'المبيعات', managerId: ops.staffId, reason: 'x' });
    expect(twice.status).toBeGreaterThanOrEqual(400);
    const still = await as(owner, 'GET', '/org/structure');
    expect(still.json.departments.find((d: any) => d.kind === 'sales').manager.id).toBe(sales.staffId);
  });

  it('after the seat and a fresh sign-in each manager holds the staff-account keys and the department\'s own powers', async () => {
    for (const [who, own] of [[ops, 'new_students.manage'], [sales, 'new_students.manage'], [teachersMgr, 'teachers.create']] as const) {
      const me = await permsOf(who, true);
      expect(me.permissions).toEqual(expect.arrayContaining(['staff_accounts.create', 'staff_accounts.view', 'staff_accounts.manage', own]));
    }
  });
});

describe('B. each manager adds a supervisor and a substitute for their own department', () => {
  it('Operations: a supervisor and a substitute, placed at once, working on first sign-in', async () => {
    opsSup = await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, 'ops-supervisor');
    opsBackup = await addStaff(ops, { tier: 'coverage', departmentId: dept.operations, position: 'backup_supervisor' }, 'ops-substitute');
    const rows = await g.prisma.departmentMember.findMany({ where: { departmentId: dept.operations }, orderBy: { position: 'asc' } });
    expect(rows.map((r) => [r.staffId, r.position])).toEqual([[opsBackup.staffId, 'backup_supervisor'], [opsSup.staffId, 'supervisor']]);
    for (const who of [opsSup, opsBackup]) {
      const me = await permsOf(who);
      // The "empty page": a supervisor must hold working powers the moment they sign in.
      expect(me.permissions.length).toBeGreaterThan(5);
      expect(me.permissions).toEqual(expect.arrayContaining(['chat.use', 'new_students.manage', 'students.manage', 'billing.view']));
    }
    const listed = await as(ops, 'GET', '/admin/staff-accounts');
    const mine = (listed.json.accounts as any[]).filter((a) => [opsSup.staffId, opsBackup.staffId].includes(a.staffId));
    expect(mine.map((a) => [a.tier, a.position, a.lifecycle, a.departmentId]).sort()).toEqual(
      [['admin', 'supervisor', 'active', dept.operations], ['coverage', 'backup_supervisor', 'active', dept.operations]].sort(),
    );
  });

  it('Sales: a Sales member who can enter families; Teachers: a Teachers supervisor who can add teachers', async () => {
    salesMember = await addStaff(sales, { tier: 'admin', departmentId: dept.sales }, 'sales-member');
    teachersSup = await addStaff(teachersMgr, { tier: 'admin', departmentId: dept.teachers }, 'teachers-supervisor');
    expect((await permsOf(salesMember)).permissions).toEqual(expect.arrayContaining(['new_students.manage', 'trials.manage', 'billing.record']));
    expect((await permsOf(teachersSup)).permissions).toEqual(expect.arrayContaining(['teachers.create', 'teacher_files.view']));
    // A Sales member has no powers of another department -- except, owner 2026-12-17, adding a teacher (no pay, no sign-in management).
    expect((await permsOf(salesMember)).permissions).not.toContain('teachers.offboard');
  });

  it('a manager adds specialists too, and the staff list shows each manager only their own team', async () => {
    const spec = await addStaff(sales, { tier: 'specialist', departmentId: dept.sales }, 'sales-specialist');
    const list = await as(sales, 'GET', '/admin/staff-accounts');
    const ids = (list.json.accounts as any[]).map((a) => a.staffId).sort();
    expect(ids).toEqual([salesMember.staffId, spec.staffId].sort());
  });

  it('an invited supervisor is "invited" until the first sign-in; the manager who added them reissues a lost code by e-mail only', async () => {
    const address = email('ops-invited');
    const created = await as(ops, 'POST', '/admin/staff-accounts', { name: 'QA invited', email: address, tier: 'admin', departmentId: dept.operations, reason: 'people e2e' });
    expect(created.status).toBe(201);
    const staffId = created.json.account.staffId as string;
    expect(created.json.account).toMatchObject({ lifecycle: 'invited', position: 'supervisor', departmentId: dept.operations });
    // Before the first sign-in nothing logs in, and the supervisor is already placed.
    expect((await login(address, PASSWORD)).status).toBe(401);
    expect(await g.prisma.departmentMember.count({ where: { staffId } })).toBe(1);
    // A lost code: the manager reissues it; it goes by e-mail and is never returned to the manager (P1).
    mail.sent.length = 0;
    const again = await as(ops, 'POST', `/admin/staff-accounts/${staffId}/setup-code`, { reason: 'lost the e-mail' });
    expect({ status: again.status, code: again.code }).toEqual({ status: 201, code: undefined });
    expect(again.json.firstLogin.code).toBeUndefined();
    expect(again.json.firstLogin.emailed).toBe(true);
    const fresh = mailedCode(address);
    expect(fresh).toMatch(/^[0-9]{6}$/);
    // The old code is dead; the new one opens the account, which becomes active.
    expect((await call(null, 'POST', '/auth/password-reset', { username: address, code: created.json.firstLogin.code, password: PASSWORD })).status).toBe(
      created.json.firstLogin.code === fresh ? 200 : 401,
    );
    if (created.json.firstLogin.code !== fresh) await firstLogin({ label: 'invited', email: address, password: PASSWORD }, fresh!);
    expect((await as(ops, 'GET', `/admin/staff-accounts/${staffId}`)).json).toMatchObject({ lifecycle: 'active' });
    // Another department's manager can neither read nor reissue.
    expect((await as(sales, 'POST', `/admin/staff-accounts/${staffId}/setup-code`, { reason: 'x' })).status).toBe(404);
  });

  it('the audit trail names who added whom, with the department and place, never an e-mail', async () => {
    const rows = await g.prisma.auditLog.findMany({ where: { action: 'staff.account_created', entityId: opsBackup.staffId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actorId).toBe(ops.staffId);
    expect(rows[0]!.after).toMatchObject({ tier: 'coverage', departmentId: dept.operations, position: 'backup_supervisor' });
    expect(JSON.stringify(rows[0], (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain(DOMAIN);
  });
});

describe('C. teachers', () => {
  it('the Teachers manager adds a teacher; the teacher signs in with the first-login code, and is told where it goes', async () => {
    const id = randomUUID();
    const address = email('teacher-one');
    const r = await as(teachersMgr, 'POST', '/teachers', { id, name: 'QA Teacher One', email: address, supervisorId: teachersSup.staffId });
    expect(r.status).toBe(201);
    const code = (r.json.firstLogin ?? r.json).code as string;
    expect(code).toMatch(/^[0-9]{6}$/);
    teacher = { label: 'teacher-one', email: address, password: PASSWORD, id };
    // The code is entered where a forgotten password is: the reset form (the app's "I have a first-login code" link).
    await firstLogin(teacher, code);
    expect((await login(address, PASSWORD)).status).toBe(200);
    // The teacher is not staff: the Admin Web's staff routes refuse them.
    expect((await as(teacher, 'GET', '/admin/staff-accounts')).status).toBe(403);
  });

  it('a Teachers supervisor adds a teacher for themself; the Operations and Sales members add one too (owner 2026-12-17)', async () => {
    const mine = await as(teachersSup, 'POST', '/teachers', { id: randomUUID(), name: 'QA Teacher Two', email: email('teacher-two'), supervisorId: 'self' });
    expect(mine.status).toBe(201);
    for (const who of [opsSup, salesMember, ops, sales]) {
      const r = await as(who, 'POST', '/teachers', { id: randomUUID(), name: `QA Clerk ${who.label}`, email: email(`clerk-${who.label}`), supervisorId: null });
      expect({ who: who.label, status: r.status, why: r.status === 201 ? null : (r.json as { error?: { message?: string } })?.error?.message }).toEqual({ who: who.label, status: 201, why: null });
    }
  });
});

describe('D. families, children and parents', () => {
  it('an Operations supervisor enters a family with a child; the parent signs up with the code the supervisor relays', async () => {
    const parentEmail = email('parent-one');
    const r = await as(opsSup, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Parent One', email: parentEmail }, children: [{ name: 'QA Child One', teacherId: teacher.id }],
    });
    expect({ status: r.status, code: r.code }).toEqual({ status: 201, code: undefined });
    expect(r.json.supervision).toBe('placed');
    // The parent asks for a code in the app; it is relayed by the supervisor (no WhatsApp sender yet).
    expect((await call(null, 'POST', '/auth/signup/request', { email: parentEmail })).status).toBe(200);
    const entered = await as(opsSup, 'GET', '/family-intake/entered');
    const row = (entered.json.families as any[]).find((f) => f.familyId === r.json.familyId);
    expect(row.parentSignup).toMatchObject({ state: 'code_waiting' });
    expect(row.parentSignup.code).toMatch(/^[0-9]{6}$/);
    const verified = await call(null, 'POST', '/auth/signup/verify', { email: parentEmail, code: row.parentSignup.code, password: PASSWORD });
    expect(verified.status).toBe(200);
    expect((await login(parentEmail, PASSWORD)).status).toBe(200);
    family = { parent: { label: 'parent-one', email: parentEmail, password: PASSWORD }, familyId: r.json.familyId, learnerId: r.json.learnerIds[0] };
  });

  it('a Sales member owns a family they enter; the Operations manager then places a supervisor on it', async () => {
    const r = await as(salesMember, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Parent Two', email: email('parent-two') }, children: [{ name: 'QA Child Two' }],
    });
    expect(r.status).toBe(201);
    expect(r.json.supervision).toBe('needs_operations_supervisor');
    expect(r.json.salesOwnerId).toBe(salesMember.staffId);
    const placed = await as(ops, 'POST', `/family-intake/families/${r.json.familyId}/operations-supervisor`, { supervisorId: opsSup.staffId });
    expect({ status: placed.status, code: placed.code }).toEqual({ status: 201, code: undefined });
  });

  it('the Operations manager enters a family on behalf of one of their supervisors; the Sales manager for their member', async () => {
    const forSup = await as(ops, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Parent Three', email: email('parent-three') }, children: [{ name: 'QA Child Three' }], onBehalfOf: opsSup.staffId,
    });
    expect(forSup.status).toBe(201);
    const forMember = await as(sales, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Parent Four', email: email('parent-four') }, children: [{ name: 'QA Child Four' }], onBehalfOf: salesMember.staffId,
    });
    expect(forMember.status).toBe(201);
    // A manager cannot enter for another department's person.
    const wrong = await as(sales, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'x', email: email('p-x') }, children: [{ name: 'x' }], onBehalfOf: opsSup.staffId,
    });
    expect(wrong.status).toBe(400);
  });

  it('adding a child to a family: the supervisor who owns it can; a Teachers supervisor cannot add any family', async () => {
    const add = await as(opsSup, 'POST', `/family-intake/families/${family.familyId}/children`, { intakeId: randomUUID(), children: [{ name: 'QA Child Five' }] });
    expect(add.status).toBe(201);
    const refused = await as(teachersSup, 'POST', '/family-intake', { intakeId: randomUUID(), parent: { name: 'x', email: email('p-y') }, children: [{ name: 'x' }] });
    expect({ status: refused.status, code: refused.code }).toEqual({ status: 403, code: CommErrorCode.INTAKE_DENIED });
  });
});

describe('D2. PD-83: a backup supervisor does the main supervisor\'s job, with no cover and no activation', () => {
  it('she sees the Parents page, enters a family for the supervisor she stands in for, adds a child to that supervisor\'s family, and reads the same lists', async () => {
    const link = await as(ops, 'POST', '/org/backups', { primaryId: opsSup.staffId, backupId: opsBackup.staffId, reason: 'people e2e parity' });
    expect(link.status).toBe(201);
    try {
      // The pages: the same server answers as for the main supervisor.
      for (const path of ['/instalments/access', '/lessons/access', '/family-intake/options']) {
        const main = await as(opsSup, 'GET', path);
        const sub = await as(opsBackup, 'GET', path);
        expect({ path, status: sub.status }).toEqual({ path, status: 200 });
        if (path === '/instalments/access') expect(sub.json).toEqual(main.json);
        if (path === '/lessons/access') expect({ operations: sub.json.operations, teacherFiles: sub.json.teacherFiles, supervisionPage: sub.json.supervisionPage }).toEqual({ operations: main.json.operations, teacherFiles: main.json.teacherFiles, supervisionPage: main.json.supervisionPage });
      }
      const options = await as(opsBackup, 'GET', '/family-intake/options');
      expect({ standing: options.json.standing, noTeam: options.json.noTeam, onBehalfOf: (options.json.onBehalfOf as Array<{ id: string }>).map((x) => x.id) })
        .toEqual({ standing: 'operations_supervisor', noTeam: false, onBehalfOf: [opsSup.staffId] });
      // The Parents page (parents.view) is a permission key, identical for her; the unit parity spec asserts the bundle.

      // Entering a family: it belongs to the main supervisor, as if she had entered it herself.
      const r = await as(opsBackup, 'POST', '/family-intake', {
        intakeId: randomUUID(), parent: { name: 'QA Parent Backup', email: email('parent-backup') }, children: [{ name: 'QA Child Backup' }],
      });
      expect({ status: r.status, code: r.code }).toEqual({ status: 201, code: undefined });
      expect(r.json.supervision).toBe('placed');
      expect((await g.prisma.family.findUniqueOrThrow({ where: { id: r.json.familyId } })).ownerId).toBe(opsSup.staffId);
      expect((await g.prisma.learnerSupervision.findFirstOrThrow({ where: { learnerId: r.json.learnerIds[0] } })).supervisorId).toBe(opsSup.staffId);
      const seenByMain = await as(opsSup, 'GET', '/family-intake/entered');
      expect((seenByMain.json.families as any[]).some((f) => f.familyId === r.json.familyId)).toBe(true);

      // Adding a child (a renewal's sibling) to a family of the main supervisor.
      const add = await as(opsBackup, 'POST', `/family-intake/families/${family.familyId}/children`, { intakeId: randomUUID(), children: [{ name: 'QA Child Six' }] });
      expect({ status: add.status, code: add.code }).toEqual({ status: 201, code: undefined });
      expect(add.json.supervision).toBe('placed');
    } finally {
      expect((await as(ops, 'POST', `/org/backups/${link.json.id}/end`, { reason: 'people e2e parity done' })).status).toBe(201);
    }
  });
});

describe('E. the first real action of each remaining role', () => {
  it('the Operations manager moves a child to another Operations supervisor', async () => {
    const other = await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, 'ops-supervisor-2');
    const moved = await as(ops, 'POST', `/org/learners/${family.learnerId}/supervisor`, { supervisorId: other.staffId, reason: 'people e2e' });
    expect({ status: moved.status, code: moved.code }).toEqual({ status: 201, code: undefined });
    const back = await as(ops, 'POST', `/org/learners/${family.learnerId}/supervisor`, { supervisorId: opsSup.staffId, reason: 'people e2e' });
    expect(back.status).toBe(201);
  });

  it('there is no per-teacher supervisor to assign: the route is gone, the whole Teachers team reaches the teacher', async () => {
    const r = await as(teachersMgr, 'POST', `/org/teachers/${teacher.id}/supervisor`, { supervisorId: teachersSup.staffId });
    expect(r.status).toBe(404);
  });

  it('the substitute: a backup link is made, activated, and ended by the Operations manager', async () => {
    const link = await as(ops, 'POST', '/org/backups', { primaryId: opsSup.staffId, backupId: opsBackup.staffId, reason: 'people e2e' });
    expect({ status: link.status, code: link.code }).toEqual({ status: 201, code: undefined });
    const activated = await as(ops, 'POST', `/org/backups/${link.json.id}/activate`, { reason: 'away', until: new Date(Date.now() + 86_400_000).toISOString() });
    expect({ status: activated.status, code: activated.code }).toEqual({ status: 201, code: undefined });
    const ended = await as(ops, 'POST', `/org/backups/${link.json.id}/end`, { reason: 'back' });
    expect(ended.status).toBe(201);
  });
});

describe('F. permission leaks: each person only inside their own department', () => {
  it('a manager never adds into another department, a manager, or a super admin; a supervisor adds nobody', async () => {
    const cases: Array<[Person, Record<string, unknown>]> = [
      [ops, { tier: 'admin', departmentId: dept.sales }],
      [ops, { tier: 'admin', departmentId: dept.teachers }],
      [sales, { tier: 'specialist', departmentId: dept.operations }],
      [teachersMgr, { tier: 'coverage', departmentId: dept.operations }],
      [ops, { tier: 'manager', departmentId: dept.operations }],
      [ops, { tier: 'admin' }],
      [opsSup, { tier: 'specialist', departmentId: dept.operations }],
      [salesMember, { tier: 'admin', departmentId: dept.sales }],
      [teachersSup, { tier: 'admin', departmentId: dept.teachers }],
    ];
    for (const [who, body] of cases) {
      const address = email('leak');
      const r = await as(who, 'POST', '/admin/staff-accounts', { name: 'x', email: address, reason: 'leak', ...body });
      expect({ who: who.label, body, status: r.status }).toEqual({ who: who.label, body, status: 403 });
      expect(await g.prisma.account.count({ where: { subject: address } })).toBe(0);
    }
  });

  it('a manager never reaches another department\'s person: no read, no code, no suspend, no erase', async () => {
    for (const [mgr, other] of [[ops, salesMember], [ops, teachersSup], [sales, opsSup], [teachersMgr, opsBackup]] as const) {
      expect({ mgr: mgr.label, read: (await as(mgr, 'GET', `/admin/staff-accounts/${other.staffId}`)).status }).toEqual({ mgr: mgr.label, read: 404 });
      expect((await as(mgr, 'POST', `/admin/staff-accounts/${other.staffId}/setup-code`, { reason: 'x' })).status).toBe(404);
      const suspend = await as(mgr, 'POST', `/admin/accounts/${other.accountId}/suspend`, { reason: 'x' });
      expect({ mgr: mgr.label, suspend: suspend.status, code: suspend.code }).toEqual({ mgr: mgr.label, suspend: 403, code: CommErrorCode.ACCOUNT_ADMIN_DENIED });
      expect((await as(mgr, 'POST', `/admin/staff-accounts/${other.staffId}/erase`, { reason: 'x' })).status).toBeGreaterThanOrEqual(403);
    }
    // Nobody manages a manager but the super admin.
    for (const [mgr, otherManager] of [[ops, sales], [sales, teachersMgr]] as const) {
      expect((await as(mgr, 'GET', `/admin/staff-accounts/${otherManager.staffId}`)).status).toBe(404);
    }
  });

  it('only the super admin closes an account: a manager is refused even for their own supervisor; the super admin is never closable', async () => {
    const own = await as(ops, 'POST', `/admin/staff-accounts/${opsBackup.staffId}/erase`, { reason: 'x' });
    expect({ status: own.status }).toEqual({ status: 403 });
    expect((await as(owner, 'POST', `/admin/staff-accounts/${owner.staffId}/erase`, { reason: 'x' })).status).toBe(403);
    // Nor through SQL: the database refuses the super admin as a target and anyone but the super admin as the actor.
    await expect(
      g.prisma.$queryRaw`SELECT chat.erase_staff_account(${owner.staffId}::uuid, 'direct', ${owner.staffId}::uuid)`,
    ).rejects.toThrow(/never closed|nobody closes their own/);
    await expect(
      g.prisma.$queryRaw`SELECT chat.erase_staff_account(${opsBackup.staffId}::uuid, 'direct', ${ops.staffId}::uuid)`,
    ).rejects.toThrow(/only the super admin closes a staff account/);
    expect(await g.prisma.account.count({ where: { subject: owner.email } })).toBe(1);
  });

  it('the ordinary roles stay inside their own pages', async () => {
    expect((await as(opsSup, 'GET', '/admin/staff-accounts')).status).toBe(403);
    expect((await as(salesMember, 'POST', '/org/departments', { kind: 'sales', displayName: 'x', managerId: salesMember.staffId, reason: 'x' })).status).toBe(403);
    expect((await as(teachersSup, 'POST', `/admin/staff-accounts/${teachersMgr.staffId}/erase`, { reason: 'x' })).status).toBeGreaterThanOrEqual(403);
    expect((await as(family.parent, 'GET', '/admin/staff-accounts')).status).toBe(403);
  });
});

describe('G. the lifecycle: suspend, reactivate, anonymise', () => {
  it('a manager suspends and reactivates their own supervisor; the supervisor cannot sign in while suspended', async () => {
    const target = await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, 'ops-lifecycle');
    expect((await login(target.email, target.password)).status).toBe(200);
    const s = await as(ops, 'POST', `/admin/accounts/${target.accountId}/suspend`, { reason: 'people e2e' });
    expect({ status: s.status, code: s.code }).toEqual({ status: 200, code: undefined });
    expect((await login(target.email, target.password)).status).not.toBe(200);
    expect((await as(ops, 'GET', `/admin/staff-accounts/${target.staffId}`)).json).toMatchObject({ lifecycle: 'suspended' });
    const r = await as(ops, 'POST', `/admin/accounts/${target.accountId}/reactivate`, { reason: 'people e2e' });
    expect({ status: r.status, code: r.code }).toEqual({ status: 200, code: undefined });
    expect((await login(target.email, target.password)).status).toBe(200);
    expect((await as(ops, 'GET', `/admin/staff-accounts/${target.staffId}`)).json).toMatchObject({ lifecycle: 'active' });
  });

  it('the super admin anonymises a supervisor with no work: the person is gone, the record stays, the e-mail is free again', async () => {
    const target = await addStaff(sales, { tier: 'admin', departmentId: dept.sales }, 'sales-closing');
    const closed = await as(owner, 'POST', `/admin/staff-accounts/${target.staffId}/erase`, { reason: 'people e2e' });
    expect({ status: closed.status, code: closed.code, body: closed.json }).toEqual({ status: 200, code: undefined, body: { closed: true } });
    const staff = await g.prisma.staff.findUniqueOrThrow({ where: { id: target.staffId } });
    expect(staff).toMatchObject({ name: 'Deleted user', isActive: false, avatarObjectKey: null });
    expect(staff.leftAt).not.toBeNull();
    const account = await g.prisma.account.findUniqueOrThrow({ where: { id: target.accountId } });
    expect(account.subject).toBe(`erased:${account.id}`);
    expect(account.isActive).toBe(false);
    expect(await g.prisma.accountCredential.count({ where: { accountId: target.accountId } })).toBe(0);
    expect(await g.prisma.departmentMember.count({ where: { staffId: target.staffId } })).toBe(0);
    expect((await login(target.email, target.password)).status).not.toBe(200);
    const audit = await g.prisma.auditLog.findMany({ where: { entityId: target.staffId, action: 'staff.account_erased' } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0], (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain(DOMAIN);
    // The manager's list still shows nothing of them as a person, and the e-mail address can sign up again.
    const again = await as(sales, 'POST', '/admin/staff-accounts', { name: 'QA Returning', email: target.email, tier: 'admin', departmentId: dept.sales, reason: 'back' });
    expect(again.status).toBe(201);
    // Closing twice changes nothing.
    expect((await as(owner, 'POST', `/admin/staff-accounts/${target.staffId}/erase`, { reason: 'again' })).status).toBe(200);
  });

  it('a person who still holds work is refused, naming it: a seat, children, a backup link', async () => {
    const seat = await as(owner, 'POST', `/admin/staff-accounts/${ops.staffId}/erase`, { reason: 'people e2e' });
    expect({ status: seat.status, code: seat.code, blocked: seat.json.error?.detail?.blocked, json: seat.json }).toEqual({
      status: 409, code: CommErrorCode.STAFF_ACCOUNT_CONFLICT, blocked: ['department_manager'], json: seat.json,
    });
    const kids = await as(owner, 'POST', `/admin/staff-accounts/${opsSup.staffId}/erase`, { reason: 'people e2e' });
    expect(kids.status).toBe(409);
    expect(kids.json.error.detail.blocked).toEqual(expect.arrayContaining(['supervised_children']));
    // A teacher has no single supervisor, so holding teachers blocks nothing any more (2026-12-07).
    // Nothing was written by a refused close.
    for (const who of [ops, opsSup]) {
      expect(await g.prisma.staff.findUniqueOrThrow({ where: { id: who.staffId! } })).toMatchObject({ isActive: true });
      expect(await g.prisma.staff.findUniqueOrThrow({ where: { id: who.staffId! } })).not.toMatchObject({ name: 'Deleted user' });
    }
    // A live backup link blocks both ends.
    const link = await as(ops, 'POST', '/org/backups', { primaryId: opsSup.staffId, backupId: opsBackup.staffId, reason: 'people e2e' });
    const blocked = await as(owner, 'POST', `/admin/staff-accounts/${opsBackup.staffId}/erase`, { reason: 'people e2e' });
    expect(blocked.json.error.detail.blocked).toEqual(['backup_links']);
    expect((await as(ops, 'POST', `/org/backups/${link.json.id}/end`, { reason: 'done' })).status).toBe(201);
    // Once the link ends the substitute can be closed.
    expect((await as(owner, 'POST', `/admin/staff-accounts/${opsBackup.staffId}/erase`, { reason: 'people e2e' })).status).toBe(200);
  });

  it('a manager is closed only after their department has another manager', async () => {
    const replacement = await addStaff(owner, { tier: 'manager' }, 'teachers-manager-2');
    const move = await as(owner, 'POST', '/org/departments', { kind: 'teachers', displayName: 'المعلمون', managerId: replacement.staffId, reason: 'handover' });
    expect(move.status).toBe(201);
    expect((await as(owner, 'POST', `/admin/staff-accounts/${teachersMgr.staffId}/erase`, { reason: 'left the academy' })).status).toBe(200);
    expect((await login(teachersMgr.email, teachersMgr.password)).status).not.toBe(200);
    // The replacement now holds the seat and the powers.
    expect((await permsOf(replacement, true)).permissions).toEqual(expect.arrayContaining(['staff_accounts.create', 'teachers.create']));
  });

  it('a teacher: suspend, reactivate, and the super admin anonymises one with no work; one with a student is refused', async () => {
    const free = await as(owner, 'POST', '/teachers', { id: randomUUID(), name: 'QA Teacher Free', email: email('teacher-free'), supervisorId: null });
    expect(free.status).toBe(201);
    const freeId = free.json.id ?? free.json.teacher?.id;
    const freeAccount = (await g.prisma.teacher.findFirstOrThrow({ where: { name: 'QA Teacher Free' } })).accountId!;
    const freeEmail = (await g.prisma.account.findUniqueOrThrow({ where: { id: freeAccount } })).subject;
    await firstLogin({ label: 'free', email: freeEmail, password: PASSWORD }, (free.json.firstLogin ?? free.json).code);
    const s = await as(teachersMgr === undefined ? owner : owner, 'POST', `/admin/accounts/${freeAccount}/suspend`, { reason: 'people e2e' });
    expect({ status: s.status, code: s.code }).toEqual({ status: 200, code: undefined });
    expect((await login(freeEmail, PASSWORD)).status).not.toBe(200);
    expect((await as(owner, 'POST', `/admin/accounts/${freeAccount}/reactivate`, { reason: 'people e2e' })).status).toBe(200);
    expect((await login(freeEmail, PASSWORD)).status).toBe(200);

    // A manager, whatever their key, never deletes a teacher; the super admin does.
    const byManager = await as(sales, 'POST', `/teacher-files/${freeId}/deletion-request/erase`, { reason: 'x', confirm: true });
    expect(byManager.status).toBeGreaterThanOrEqual(403);
    const noConfirm = await as(owner, 'POST', `/teacher-files/${freeId}/deletion-request/erase`, { reason: 'x' });
    expect(noConfirm.status).toBe(400);
    const done = await as(owner, 'POST', `/teacher-files/${freeId}/deletion-request/erase`, { reason: 'people e2e', confirm: true });
    expect({ status: done.status, code: done.code, body: done.json }).toEqual({ status: 200, code: undefined, body: { deleted: true } });
    expect(await g.prisma.teacher.findUniqueOrThrow({ where: { id: freeId } })).toMatchObject({ name: 'Deleted user', isActive: false });
    expect((await login(freeEmail, PASSWORD)).status).not.toBe(200);

    // The first teacher teaches a child: refused, the work named.
    const busy = await as(owner, 'POST', `/teacher-files/${teacher.id}/deletion-request/erase`, { reason: 'people e2e', confirm: true });
    expect({ status: busy.status, code: busy.code }).toEqual({ status: 409, code: CommErrorCode.TEACHER_FILE_CONFLICT });
    expect(busy.json.error.detail.blocked.length).toBeGreaterThan(0);
    expect(await g.prisma.teacher.findUniqueOrThrow({ where: { id: teacher.id! } })).not.toMatchObject({ name: 'Deleted user' });
  });

  it('a parent: Operations suspend and reactivate the account; the parent deletes their own', async () => {
    const accountId = (await g.prisma.account.findFirstOrThrow({ where: { subject: family.parent.email } })).id;
    const s = await as(opsSup, 'POST', `/admin/accounts/${accountId}/suspend`, { reason: 'people e2e' });
    expect({ status: s.status, code: s.code }).toEqual({ status: 200, code: undefined });
    expect((await login(family.parent.email, PASSWORD)).status).not.toBe(200);
    expect((await as(opsSup, 'POST', `/admin/accounts/${accountId}/reactivate`, { reason: 'people e2e' })).status).toBe(200);
    const signed = await login(family.parent.email, PASSWORD);
    expect(signed.status).toBe(200);
    const del = await call(signed.token, 'POST', '/me/account/delete', { password: PASSWORD });
    expect({ status: del.status, body: del.json }).toEqual({ status: 200, body: { deleted: true } });
    expect((await login(family.parent.email, PASSWORD)).status).not.toBe(200);
  });
});

describe('H. the data is consistent when everything is done', () => {
  it('no staff member without an account, no supervisor without a place, no live seat for a closed person', async () => {
    const q = async (sql: string) => g.prisma.$queryRawUnsafe<Array<Record<string, any>>>(sql);
    expect(await q(`select id from chat.staff where organization_id = '${orgId}' and account_id is null`)).toEqual([]);
    // Every supervisor this flow created sits in exactly one department -- except the ones closed on purpose.
    expect(await q(
      `select s.id from chat.staff s join chat.account a on a.id = s.account_id
        where s.organization_id = '${orgId}' and s.role in ('admin','coverage') and a.subject not like 'erased:%'
          and not exists (select 1 from chat.department_member m where m.staff_id = s.id)`,
    )).toEqual([]);
    // A closed person holds no seat, no placement, no credential, no live code.
    expect(await q(
      `select s.id from chat.staff s join chat.account a on a.id = s.account_id
        where s.organization_id = '${orgId}' and a.subject like 'erased:%'
          and (s.is_active or s.name <> 'Deleted user'
               or exists (select 1 from chat.department d where d.manager_id = s.id)
               or exists (select 1 from chat.department_member m where m.staff_id = s.id)
               or exists (select 1 from chat.account_credential c where c.account_id = a.id)
               or exists (select 1 from chat.password_reset_code c where c.account_id = a.id and c.used_at is null and c.superseded_at is null))`,
    )).toEqual([]);
    // Each department has exactly one manager, who is live and a Manager.
    const depts = await q(
      `select d.kind, s.role, s.is_active from chat.department d left join chat.staff s on s.id = d.manager_id where d.organization_id = '${orgId}' order by d.kind`,
    );
    expect(depts).toEqual([
      { kind: 'operations', role: 'manager', is_active: true },
      { kind: 'sales', role: 'manager', is_active: true },
      { kind: 'teachers', role: 'manager', is_active: true },
    ]);
    // No e-mail in the audit trail; every account created or closed left a row.
    expect(Number((await q(`select count(*) n from chat.audit_log where after::text like '%${DOMAIN}%' or before::text like '%${DOMAIN}%'`))[0]!.n)).toBe(0);
    expect(Number((await q(`select count(*) n from chat.audit_log where action = 'staff.account_created'`))[0]!.n)).toBeGreaterThan(10);
    expect(Number((await q(`select count(*) n from chat.audit_log where action = 'staff.account_erased'`))[0]!.n)).toBeGreaterThanOrEqual(3);
    // Payments, children and families are untouched by any of it.
    expect(Number((await q(`select count(*) n from chat.learner where organization_id = '${orgId}'`))[0]!.n)).toBeGreaterThanOrEqual(5);
  });
});
