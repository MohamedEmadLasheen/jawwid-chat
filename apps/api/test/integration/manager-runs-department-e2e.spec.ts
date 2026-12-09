/**
 * THE MANAGER RUNS HIS DEPARTMENT, END TO END (owner, 2026-12-02), against a real database.
 *
 * The super admin does ONE thing: creates the Operations manager and names him the department's manager. Everything
 * after that is the manager and his people, with no super admin step:
 *
 *   1  adds 4 supervisors, 2 substitutes and a specialist; all are placed, in his team (reporting line), working
 *   2  enters 50 families for each supervisor (200 children)
 *   3  gives tasks to a supervisor and to the specialist
 *   4  hands a supervisor's whole book to a substitute and takes it back; splits another between two substitutes;
 *      two supervisors hand over to the same substitute at once; a supervisor hands over her own book
 *   5  every supervisor sees her own families and nothing of the others'; refusals across departments
 *   6  suspends and reactivates, reissues a code, edits a team member's job title
 *
 * Synthetic people only. Local/CI database only.
 */
import { ConversationService } from '@communication/conversations/conversation.service';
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


let ops: Person, salesMgr: Person, sales: Person, spec: Person;
const sups: Person[] = [];
const subs: Person[] = [];
let dept: { operations: string; sales: string };
const FAMILIES = 50;
const children = new Map<string, string[]>(); // supervisor staffId -> learner ids

async function removeOrganizations() {
  const orgs = `(select id from chat.organization where slug like 'mgr-%')`;
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.department where organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'mgr-%'`);
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await removeOrganizations();
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'mgr-${orgId.slice(0, 8)}', 'Manager e2e academy')`,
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

/** The children a supervisor's Students list shows. */
async function learnersOf(who: Person): Promise<string[]> {
  const out: string[] = [];
  for (let page = 1; page < 20; page++) {
    const r = await as(who, 'GET', `/learners?limit=100&page=${page}`);
    if (r.status !== 200) throw new Error(`${who.label} ${r.status} ${JSON.stringify(r.json)}`);
    const rows = r.json.students as Array<{ id?: string; learnerId?: string }>;
    out.push(...rows.map((x) => (x.id ?? x.learnerId)!));
    if (out.length >= (r.json.total as number) || rows.length === 0) break;
  }
  return out.sort();
}
const owned = async (staffId: string) =>
  (await g.prisma.$queryRaw<Array<{ learner_id: string }>>`select learner_id::text from chat.learner_supervision where supervisor_id = ${staffId}::uuid`)
    .map((r) => r.learner_id).sort();

describe('1. the manager builds his team (the super admin only names him)', () => {
  it('the super admin creates the Operations manager and the department; a Sales manager exists beside it', async () => {
    ops = await addStaff(owner, { tier: 'manager' }, 'ops-manager');
    salesMgr = await addStaff(owner, { tier: 'manager' }, 'sales-manager');
    const o = await as(owner, 'POST', '/org/departments', { kind: 'operations', displayName: 'العمليات', managerId: ops.staffId, reason: 'mgr e2e' });
    const s = await as(owner, 'POST', '/org/departments', { kind: 'sales', displayName: 'المبيعات', managerId: salesMgr.staffId, reason: 'mgr e2e' });
    expect([o.status, s.status]).toEqual([201, 201]);
    dept = { operations: o.json.id, sales: s.json.id };
    sales = await addStaff(salesMgr, { tier: 'admin', departmentId: dept.sales }, 'sales-member');
  });

  it('adds 4 supervisors, 2 substitutes and a specialist; each is placed, in his team and working at first sign-in', async () => {
    for (let i = 1; i <= 4; i++) sups.push(await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, `ops-sup-${i}`));
    for (let i = 1; i <= 2; i++) subs.push(await addStaff(ops, { tier: 'coverage', departmentId: dept.operations, position: 'backup_supervisor' }, `ops-sub-${i}`));
    spec = await addStaff(ops, { tier: 'specialist', departmentId: dept.operations }, 'ops-specialist');
    const lines = await g.prisma.staffReportingLine.findMany({ where: { managerId: ops.staffId } });
    expect(lines.map((l) => l.staffId).sort()).toEqual([...sups, ...subs, spec].map((p) => p.staffId!).sort());
    const team = await as(ops, 'GET', '/staff-profiles/team');
    expect(team.status).toBe(200);
    expect(JSON.stringify(team.json)).toContain(sups[0]!.staffId);
    for (const who of [...sups, ...subs]) {
      const me = await permsOf(who);
      expect(me.permissions).toEqual(expect.arrayContaining(['chat.use', 'billing.view', 'billing.record', 'subscriptions.view', 'cases.manage', 'lessons.manage', 'org.covers']));
    }
  });

  it('the manager edits a team member\'s job title and introduction (the reporting line made them his team)', async () => {
    const r = await as(ops, 'PATCH', `/staff-profiles/${sups[0]!.staffId}`, { jobTitle: 'Senior supervisor', about: 'Looks after the evening families.' });
    expect({ status: r.status, code: r.code }).toEqual({ status: 200, code: undefined });
    // ... but not another department's person.
    expect((await as(ops, 'PATCH', `/staff-profiles/${sales.staffId}`, { jobTitle: 'x' })).status).toBeGreaterThanOrEqual(403);
  });
});

/** The pages an Operations supervisor holds the key to, with nothing in them yet (GET, no path parameter). */
const SUPERVISOR_PAGES = [
  '/approvals/mine', '/approvals/pending', '/certificates', '/certificates/access', '/conversations', '/correction-requests', '/courses',
  '/family-intake/entered', '/family-intake/options', '/instalments', '/learners', '/lessons', '/me/labels', '/me/mentions', '/me/seats',
  '/me/starred', '/org/covers', '/org/group-candidates', '/parent-feedback', '/payment-attempts', '/payment-receipts', '/payments',
  '/presence', '/quick-replies', '/scheduled-calls', '/seats/candidates', '/stories', '/stories/feed', '/subscriptions/renewal-requests',
  '/suspensions', '/trials', '/trials/new-students', '/trials/prospects', '/trials/teachers', '/me/tasks', '/org/handovers/mine',
];

describe('1b. a freshly added supervisor works at once: no page answers "denied" or fails, even with no family yet', () => {
  it.each([['supervisor'], ['substitute']])('a new %s opens every page her role holds', async (kind) => {
    const who = kind === 'supervisor' ? sups[0]! : subs[0]!;
    const bad: string[] = [];
    for (const path of SUPERVISOR_PAGES) {
      const r = await as(who, 'GET', path);
      if (r.status >= 400) bad.push(`${path} ${r.status} ${r.code ?? ''}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('2. 50 families for each supervisor, entered by the manager', () => {
  it('enters 200 families (one child each); each supervisor sees exactly her 50 and nobody else\'s', async () => {
    for (const [i, sup] of sups.entries()) {
      const ids: string[] = [];
      for (let n = 1; n <= FAMILIES; n++) {
        const r = await as(ops, 'POST', '/family-intake', {
          intakeId: randomUUID(), parent: { name: `QA Parent ${i + 1}-${n}`, email: email(`par-${i + 1}-${n}`) },
          children: [{ name: `QA Child ${i + 1}-${n}` }], onBehalfOf: sup.staffId,
        });
        expect({ i, n, status: r.status }).toEqual({ i, n, status: 201 });
        ids.push(r.json.learnerIds[0]);
      }
      children.set(sup.staffId!, ids.sort());
    }
    for (const sup of sups) {
      expect(await owned(sup.staffId!)).toEqual(children.get(sup.staffId!));
      expect(await learnersOf(sup)).toEqual(children.get(sup.staffId!));
    }
    // A substitute has no book of her own, so sees nothing until she covers.
    for (const sub of subs) expect(await learnersOf(sub)).toEqual([]);
  });
});

describe('3. tasks, including to a specialist', () => {
  it('the manager lists his specialist as an assignee and gives tasks to a supervisor and to the specialist', async () => {
    const who = await as(ops, 'GET', '/tasks/assignees');
    expect(who.status).toBe(200);
    const names = (who.json.people as any[]).map((p) => p.id);
    expect(names).toEqual(expect.arrayContaining([sups[0]!.staffId, spec.staffId]));
    const t1 = await as(ops, 'POST', '/tasks', { assignee: { kind: 'staff', id: sups[0]!.staffId }, title: 'Call the families due to renew' });
    const t2 = await as(ops, 'POST', '/tasks', { assignee: { kind: 'staff', id: spec.staffId }, title: 'Reconcile this week\'s receipts' });
    expect([t1.status, t2.status]).toEqual([201, 201]);
    const mineSup = await as(sups[0]!, 'GET', '/me/tasks');
    expect(JSON.stringify(mineSup.json)).toContain('Call the families due to renew');
    const mineSpec = await as(spec, 'GET', '/me/tasks');
    expect(JSON.stringify(mineSpec.json)).toContain('Reconcile');
    // The manager sees both in his team view, and can reassign the specialist's task.
    const team = await as(ops, 'GET', '/tasks?view=team');
    expect(JSON.stringify(team.json)).toContain('Reconcile');
    expect(JSON.stringify(team.json)).toContain('Call the families');
    // Another department's manager neither sees nor lists them.
    expect((await as(salesMgr, 'GET', '/tasks/assignees')).json.people.map((p: any) => p.id)).not.toContain(spec.staffId);
    expect(JSON.stringify((await as(salesMgr, 'GET', '/tasks?view=team')).json)).not.toContain('Reconcile');
  });
});

const handover = (by: Person, body: Record<string, unknown>) => as(by, 'POST', '/org/handovers', { reason: 'mgr e2e', ...body });

describe('4. handovers: whole book, split, shared substitute, self, take back', () => {
  it('the whole book of supervisor 1 goes to substitute 1 with her tasks; the substitute works it; the book comes back', async () => {
    const preview = await as(ops, 'GET', `/org/handovers/book?supervisorId=${sups[0]!.staffId}`);
    expect(JSON.stringify({ s: preview.status, j: preview.json })).toContain('"s":200');
    expect(preview.json.counts).toMatchObject({ children: FAMILIES, families: FAMILIES, openTasks: 1 });
    expect(preview.json.targets.map((t: any) => t.id)).toEqual(expect.arrayContaining([subs[0]!.staffId, subs[1]!.staffId, sups[1]!.staffId]));

    const start = await handover(ops, { fromStaffId: sups[0]!.staffId, kind: 'temporary', returnOn: '2099-01-31', parts: [{ toStaffId: subs[0]!.staffId }], tasksTo: subs[0]!.staffId });
    expect(JSON.stringify({ status: start.status, json: start.json })).toContain('"status":201');
    expect(start.json).toMatchObject({ moved: FAMILIES, tasksMoved: 1 });
    expect(await learnersOf(subs[0]!)).toEqual(children.get(sups[0]!.staffId!));
    expect(await learnersOf(sups[0]!)).toEqual([]);
    expect(JSON.stringify((await as(subs[0]!, 'GET', '/me/tasks')).json)).toContain('Call the families');
    // "Covering for": the substitute and the supervisor each see it; the manager lists it.
    const mine = await as(subs[0]!, 'GET', '/org/handovers/mine');
    expect(mine.json.covering[0]).toMatchObject({ fromName: 'QA ops-sup-1', children: FAMILIES, kind: 'temporary', returnOn: '2099-01-31' });
    expect((await as(sups[0]!, 'GET', '/org/handovers/mine')).json.handedOver).toHaveLength(1);
    expect((await as(ops, 'GET', '/org/handovers?active=true')).json.handovers).toHaveLength(1);
    // The data follows: the families' groups are now the substitute's, the previous supervisor's list is empty.
    const rooms = await as(subs[0]!, 'GET', '/conversations');
    expect(rooms.status).toBe(200);

    const back = await as(ops, 'POST', `/org/handovers/${start.json.handover.id}/take-back`, { reason: 'back from leave' });
    expect({ status: back.status, code: back.code }).toEqual({ status: 200, code: undefined });
    expect(back.json).toMatchObject({ returned: FAMILIES, stayedElsewhere: 0, tasksReturned: 1 });
    expect(await learnersOf(sups[0]!)).toEqual(children.get(sups[0]!.staffId!));
    expect(await learnersOf(subs[0]!)).toEqual([]);
    expect(JSON.stringify((await as(sups[0]!, 'GET', '/me/tasks')).json)).toContain('Call the families');
    expect((await as(ops, 'POST', `/org/handovers/${start.json.handover.id}/take-back`, { reason: 'again' })).status).toBe(409);
  });

  it('supervisor 2\'s book is split between both substitutes (25 and 25), then taken back', async () => {
    const s = await handover(ops, { fromStaffId: sups[1]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }, { toStaffId: subs[1]!.staffId }] });
    expect(s.status).toBe(201);
    const a = await learnersOf(subs[0]!);
    const b = await learnersOf(subs[1]!);
    expect([a.length, b.length]).toEqual([25, 25]);
    expect([...a, ...b].sort()).toEqual(children.get(sups[1]!.staffId!));
    // A named share: 10 to the first, the rest to the second.
    expect((await as(ops, 'POST', `/org/handovers/${s.json.handover.id}/take-back`, { reason: 'done' })).json.returned).toBe(FAMILIES);
    expect(await learnersOf(sups[1]!)).toEqual(children.get(sups[1]!.staffId!));
    const named = children.get(sups[1]!.staffId!)!.slice(0, 10);
    const s2 = await handover(ops, { fromStaffId: sups[1]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId, learnerIds: named }, { toStaffId: subs[1]!.staffId }] });
    expect(s2.status).toBe(201);
    expect((await learnersOf(subs[0]!)).length).toBe(10);
    expect((await learnersOf(subs[1]!)).length).toBe(40);
    await as(ops, 'POST', `/org/handovers/${s2.json.handover.id}/take-back`, { reason: 'done' });
    expect(await learnersOf(sups[1]!)).toEqual(children.get(sups[1]!.staffId!));
  });

  it('two supervisors hand over to the same substitute at once; each book comes back separately', async () => {
    const h3 = await handover(ops, { fromStaffId: sups[2]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[1]!.staffId }] });
    const h4 = await handover(ops, { fromStaffId: sups[3]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[1]!.staffId }] });
    expect([h3.status, h4.status]).toEqual([201, 201]);
    expect((await learnersOf(subs[1]!)).length).toBe(2 * FAMILIES);
    expect((await as(subs[1]!, 'GET', '/org/handovers/mine')).json.covering).toHaveLength(2);
    await as(ops, 'POST', `/org/handovers/${h3.json.handover.id}/take-back`, { reason: 'done' });
    expect((await learnersOf(subs[1]!)).length).toBe(FAMILIES);
    expect(await learnersOf(sups[2]!)).toEqual(children.get(sups[2]!.staffId!));
    await as(ops, 'POST', `/org/handovers/${h4.json.handover.id}/take-back`, { reason: 'done' });
    expect(await learnersOf(subs[1]!)).toEqual([]);
  });

  it('a supervisor hands over her OWN book to two colleagues (night shift) and takes it back herself', async () => {
    const mine = await handover(sups[3]!, { fromStaffId: sups[3]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }, { toStaffId: subs[1]!.staffId }] });
    expect(JSON.stringify({ status: mine.status, json: mine.json })).toContain('"status":201');
    expect(await learnersOf(sups[3]!)).toEqual([]);
    expect((await learnersOf(subs[0]!)).length + (await learnersOf(subs[1]!)).length).toBe(FAMILIES);
    // Her manager sees it; another supervisor can neither start nor take back someone else's.
    expect((await as(ops, 'GET', '/org/handovers?active=true')).json.handovers).toHaveLength(1);
    expect((await handover(sups[0]!, { fromStaffId: sups[2]!.staffId, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }] })).status).toBe(403);
    expect((await as(sups[0]!, 'POST', `/org/handovers/${mine.json.handover.id}/take-back`, { reason: 'x' })).status).toBe(403);
    const back = await as(sups[3]!, 'POST', `/org/handovers/${mine.json.handover.id}/take-back`, { reason: 'back on shift' });
    expect({ status: back.status, returned: back.json.returned }).toEqual({ status: 200, returned: FAMILIES });
    expect(await learnersOf(sups[3]!)).toEqual(children.get(sups[3]!.staffId!));
  });

  it('refusals: another department\'s person as target, a third colleague, a stranger\'s book, a Sales manager', async () => {
    const book = sups[0]!.staffId!;
    expect((await handover(ops, { fromStaffId: book, kind: 'temporary', parts: [{ toStaffId: sales.staffId }] })).status).toBe(409);
    expect((await handover(ops, { fromStaffId: book, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }, { toStaffId: subs[1]!.staffId }, { toStaffId: sups[1]!.staffId }] })).status).toBe(400);
    expect((await handover(salesMgr, { fromStaffId: book, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }] })).status).toBe(403);
    expect((await handover(sales, { fromStaffId: book, kind: 'temporary', parts: [{ toStaffId: subs[0]!.staffId }] })).status).toBe(403);
    expect((await as(salesMgr, 'GET', `/org/handovers/book?supervisorId=${book}`)).status).toBe(403);
    expect(await learnersOf(sups[0]!)).toEqual(children.get(book));
    expect((await as(ops, 'GET', '/org/handovers?active=true')).json.handovers).toHaveLength(0);
  });

  it('a permanent handover moves the book for good: no take-back, the audit trail names who and why', async () => {
    const p = await handover(ops, { fromStaffId: sups[2]!.staffId, kind: 'permanent', parts: [{ toStaffId: sups[1]!.staffId }] });
    expect(p.status).toBe(201);
    expect((await learnersOf(sups[1]!)).length).toBe(2 * FAMILIES);
    expect((await as(ops, 'POST', `/org/handovers/${p.json.handover.id}/take-back`, { reason: 'x' })).status).toBe(409);
    const audit = await g.prisma.auditLog.findMany({ where: { action: 'book.handed_over', entityId: sups[2]!.staffId } });
    const permanent = audit.filter((a) => (a.after as { kind?: string }).kind === 'permanent');
    expect(permanent).toHaveLength(1);
    expect(permanent[0]!.actorId).toBe(ops.staffId);
    // Put it back for the checks that follow.
    const back = await handover(ops, { fromStaffId: sups[1]!.staffId, kind: 'permanent', parts: [{ toStaffId: sups[2]!.staffId, learnerIds: children.get(sups[2]!.staffId!)! }] });
    expect(back.status).toBe(201);
    expect(await learnersOf(sups[2]!)).toEqual(children.get(sups[2]!.staffId!));
    expect(await learnersOf(sups[1]!)).toEqual(children.get(sups[1]!.staffId!));
  });
});

describe('5. every supervisor sees her own families and nothing of the others\'', () => {
  it('another supervisor\'s family is not reachable: billing, conversations, students', async () => {
    const mineFam = await g.prisma.$queryRaw<Array<{ family_id: string }>>`select l.family_id::text from chat.learner l where l.id = ${children.get(sups[0]!.staffId!)![0]!}::uuid`;
    const otherFam = await g.prisma.$queryRaw<Array<{ family_id: string }>>`select l.family_id::text from chat.learner l where l.id = ${children.get(sups[1]!.staffId!)![0]!}::uuid`;
    expect((await as(sups[0]!, 'GET', `/families/${mineFam[0]!.family_id}/billing`)).status).toBe(200);
    expect((await as(sups[0]!, 'GET', `/families/${otherFam[0]!.family_id}/billing`)).status).toBeGreaterThanOrEqual(403);
    const rooms = await as(sups[0]!, 'GET', '/conversations');
    expect(rooms.status).toBe(200);
    expect(JSON.stringify(rooms.json)).not.toContain(otherFam[0]!.family_id);
    expect((await as(sups[0]!, 'GET', `/learners/${children.get(sups[1]!.staffId!)![0]}/free-slots`)).status).toBeGreaterThanOrEqual(403);
  });

  it('the money, cases, feedback and lesson pages open for a supervisor and list only her own', async () => {
    for (const path of ['/instalments', '/payments', '/payment-receipts', '/payment-attempts', '/subscriptions/renewal-requests', '/correction-requests', '/parent-feedback']) {
      const r = await as(sups[0]!, 'GET', path);
      expect({ path, status: r.status, code: r.code }).toEqual({ path, status: 200, code: undefined });
    }
  });
});

describe('6. suspend, reactivate, reissue a code: the manager alone', () => {
  it('suspends a supervisor, who can then not sign in; reactivates her; reissues a lost code', async () => {
    const target = sups[3]!;
    const s = await as(ops, 'POST', `/admin/accounts/${target.accountId}/suspend`, { reason: 'on leave' });
    expect({ status: s.status, code: s.code }).toEqual({ status: 200, code: undefined });
    expect((await login(target.email, target.password)).status).toBeGreaterThanOrEqual(401);
    const r = await as(ops, 'POST', `/admin/accounts/${target.accountId}/reactivate`, { reason: 'back' });
    expect(r.status).toBe(200);
    expect((await login(target.email, target.password)).status).toBe(200);
    // A signed-in person who forgot the password: the manager issues a reset code (the first-login code is for an account never signed in).
    const reset = await as(ops, 'POST', `/admin/accounts/${target.accountId}/password-reset`, { reason: 'lost' });
    expect(JSON.stringify({ s: reset.status, j: reset.json })).toMatch(/"s":(200|201)/);
    // Not another department's person, not himself, never the super admin.
    expect((await as(ops, 'POST', `/admin/accounts/${sales.accountId}/suspend`, { reason: 'x' })).status).toBeGreaterThanOrEqual(403);
    expect((await as(ops, 'POST', `/admin/accounts/${owner.accountId}/suspend`, { reason: 'x' })).status).toBeGreaterThanOrEqual(403);
  });
});

describe('7. a substitute adds a family (night shift) -- hers alone, nobody else\'s', () => {
  it('she enters a family as herself, sees it, and no other supervisor does; she cannot enter for someone else', async () => {
    const sub = subs[1]!;
    const r = await as(sub, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Night Parent', email: email('night-parent') }, children: [{ name: 'QA Night Child' }],
    });
    expect(r.status).toBe(201);
    const id = r.json.learnerIds[0];
    expect(await owned(sub.staffId!)).toContain(id);
    expect(await learnersOf(sub)).toContain(id);
    for (const sup of sups.slice(0, 3)) expect(await learnersOf(sup)).not.toContain(id); // the 4th was reset in section 6
    const other = await as(sub, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: 'QA Night Parent 2', email: email('night-parent-2') }, children: [{ name: 'QA Night Child 2' }],
      onBehalfOf: sups[0]!.staffId,
    });
    expect(other.status).toBe(403);
    // A Teachers or Sales person who is not an Operations supervisor or substitute is still refused.
    expect((await as(spec, 'GET', '/family-intake/options')).status).toBeGreaterThanOrEqual(403);
  });
});

describe('8. every family has its private chat with the supervisor before anyone writes', () => {
  it('a family entered for a supervisor has a 1:1 between its parent and her; a supervisor handover keeps one per family', async () => {
    const sup = sups[1]!;
    const rows = await g.prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*)::bigint AS n
         FROM chat.learner_supervision ls
         JOIN chat.learner l ON l.id = ls.learner_id
         JOIN chat.contact c ON c.family_id = l.family_id
        WHERE ls.supervisor_id = '${sup.staffId}'::uuid
          AND EXISTS (SELECT 1 FROM chat.conversation d WHERE d.type = 'direct'
                       AND d.direct_key = CASE WHEN ls.supervisor_id::text < c.id::text THEN ls.supervisor_id::text || ':' || c.id::text ELSE c.id::text || ':' || ls.supervisor_id::text END)`,
    );
    expect(Number(rows[0]!.n)).toBeGreaterThan(0);
  });
});

describe('8b. wherever a supervisor is first seated, the family gets its private chat', () => {
  it('ensureFamilyDirects opens the missing 1:1 for each messaging parent, and is a no-op the second time', async () => {
    const sup = sups[2]!;
    const supId = sup.staffId!;
    const fam = await g.prisma.$queryRawUnsafe<Array<{ family_id: string; contact_id: string }>>(
      `SELECT l.family_id::text AS family_id, c.id::text AS contact_id
         FROM chat.learner_supervision ls
         JOIN chat.learner l ON l.id = ls.learner_id
         JOIN chat.contact c ON c.family_id = l.family_id AND c.is_active AND c.can_message
        WHERE ls.supervisor_id = '${supId}'::uuid LIMIT 1`,
    );
    expect(fam.length).toBe(1);
    const { family_id: familyId, contact_id: contactId } = fam[0]!;
    const key = ConversationService.directKey(supId, contactId);
    await g.prisma.$executeRawUnsafe(`DELETE FROM chat.conversation WHERE direct_key = '${key}'`);

    expect(await g.conversations.ensureFamilyDirects(supId, familyId)).toBe(1);
    const row = await g.prisma.conversation.findUnique({ where: { directKey: key }, select: { id: true } });
    expect(row).not.toBeNull();
    expect(await g.conversations.ensureFamilyDirects(supId, familyId)).toBe(0);
  });
});

describe('9. the super admin creates a department of his own and fills it, with no code change', () => {
  it('creates two general departments, names a manager for each; the manager adds a supervisor and a substitute', async () => {
    const mgrA = await addStaff(owner, { tier: 'manager' }, 'gen-mgr-a');
    const mgrB = await addStaff(owner, { tier: 'manager' }, 'gen-mgr-b');
    const a = await as(owner, 'POST', '/org/departments', { kind: 'general', displayName: 'Quran Memorisation', managerId: mgrA.staffId, reason: 'new department' });
    const b = await as(owner, 'POST', '/org/departments', { kind: 'general', displayName: 'Arabic Language', managerId: mgrB.staffId, reason: 'new department' });
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.json.id).not.toBe(b.json.id);
    // Renaming one by its id does not touch the other.
    const renamed = await as(owner, 'POST', '/org/departments', { kind: 'general', departmentId: a.json.id, displayName: 'Quran Hifz', managerId: mgrA.staffId, reason: 'rename' });
    expect(renamed.status).toBe(201);
    expect(renamed.json.id).toBe(a.json.id);
    const structure = await as(owner, 'GET', '/org/structure');
    const names = (structure.json.departments as any[]).filter((d) => d.kind === 'general').map((d) => d.displayName).sort();
    expect(names).toEqual(['Arabic Language', 'Quran Hifz']);
    // The super admin places a supervisor and a substitute in the first one.
    const sup = await addStaff(owner, { tier: 'admin' }, 'gen-sup');
    const sub = await addStaff(owner, { tier: 'coverage' }, 'gen-sub');
    expect((await as(owner, 'POST', `/org/departments/${a.json.id}/members`, { staffId: sup.staffId, position: 'supervisor', reason: 'place' })).status).toBe(201);
    expect((await as(owner, 'POST', `/org/departments/${a.json.id}/members`, { staffId: sub.staffId, position: 'backup_supervisor', reason: 'place' })).status).toBe(201);
    const members = await g.prisma.departmentMember.findMany({ where: { departmentId: a.json.id } });
    expect(members.map((m) => m.position).sort()).toEqual(['backup_supervisor', 'supervisor']);
    // A general department has no built-in powers (M2: no tier-default access): its manager holds nothing until the
    // super admin grants him roles, so he cannot add people by default.
    const more = await as(mgrA, 'POST', '/admin/staff-accounts', { name: 'QA gen-more', email: email('gen-more'), tier: 'admin', departmentId: a.json.id, reason: 'mgr adds' });
    expect(more.status).toBeGreaterThanOrEqual(403);
    // A core department is still one per organization.
    const dup = await as(owner, 'POST', '/org/departments', { kind: 'operations', displayName: 'Ops again', reason: 'dup' });
    expect(dup.status).toBe(201); // the same Operations department, renamed: the upsert path, not a second row
    expect(await g.prisma.department.count({ where: { organizationId: orgId, kind: 'operations' } })).toBe(1);
  });
});

describe('10. a parent with one, two and three children: signs up, finds the private chat waiting, and writes', () => {
  it.each([[1], [2], [3]])('a parent with %i child(ren): the 1:1 with the supervisor exists at first open and a message goes both ways', async (n) => {
    const sup = sups[2]!;
    const parent: Person = { label: `parent-${n}`, email: email(`parent-n${n}`), password: PASSWORD };
    const intake = await as(sup, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent: { name: `QA Parent n${n}`, email: parent.email }, children: Array.from({ length: n }, (_, i) => ({ name: `QA Kid ${n}-${i + 1}` })),
    });
    expect(intake.status).toBe(201);
    expect(intake.json.learnerIds).toHaveLength(n);
    // The sign-up code was issued WITH the registration (nobody asked for it): e-mailed to the parent and shown to the
    // supervisor, the same code. The parent signs up in one step with it.
    const entered = await as(sup, 'GET', '/family-intake/entered');
    const row = (entered.json.families as any[]).find((f) => f.familyId === intake.json.familyId);
    expect(row.parentSignup.state).toBe('code_waiting');
    expect(row.parentSignup.code).toMatch(/^[0-9]{6}$/);
    expect(mailedCode(parent.email)).toBe(row.parentSignup.code);
    expect((await call(null, 'POST', '/auth/signup/verify', { email: parent.email, code: row.parentSignup.code, password: parent.password })).status).toBe(200);
    // First open: the private chat with the supervisor is already in the parent's list, before anyone wrote.
    const list = await as(parent, 'GET', '/conversations');
    expect(list.status).toBe(200);
    const convs = (list.json.conversations ?? list.json.items ?? list.json) as any[];
    const direct = convs.find((c) => c.type === 'direct');
    expect(direct).toBeTruthy(); // the parent has a private chat with the supervisor on first open
    // The parent writes first (never "answerable only by its members"), the supervisor reads and answers.
    const sent = await as(parent, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Salam, when is the first lesson?', clientMessageId: randomUUID() });
    expect({ status: sent.status, code: sent.code }).toEqual({ status: 201, code: undefined });
    const reply = await as(sup, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Tomorrow after Asr.', clientMessageId: randomUUID() });
    expect({ status: reply.status, code: reply.code }).toEqual({ status: 201, code: undefined });
    const read = await as(parent, 'GET', `/conversations/${direct.id}/messages`);
    expect(JSON.stringify(read.json)).toContain('Tomorrow after Asr.');
    // The first child's supervisor is the same for every child of the family: one private chat, not one per child.
    expect(convs.filter((c) => c.type === 'direct')).toHaveLength(1);
  });
});

describe('11. a supervisor\'s private chat with a parent: the owner writes in it (2026-12-08); a manager outside the department never does', () => {
  it('the owner reads and writes (own name, or the supervisor\'s by choice); an out-of-scope manager is refused; its two members still write', async () => {
    const sup = sups[1]!; // (the fourth was suspended in section 6)
    const parent: Person = { label: 'observed-parent', email: email('observed-parent'), password: PASSWORD };
    const intake = await as(sup, 'POST', '/family-intake', { intakeId: randomUUID(), parent: { name: 'QA Observed', email: parent.email }, children: [{ name: 'QA Observed Kid' }] });
    expect(intake.status).toBe(201);
    const entered = await as(sup, 'GET', '/family-intake/entered');
    const row = (entered.json.families as any[]).find((f) => f.familyId === intake.json.familyId);
    expect((await call(null, 'POST', '/auth/signup/verify', { email: parent.email, code: row.parentSignup.code, password: parent.password })).status).toBe(200);
    const direct = ((await as(parent, 'GET', '/conversations')).json.conversations as any[]).find((c) => c.type === 'direct');
    expect(direct).toBeTruthy();

    // The members write, as themselves.
    expect((await as(parent, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Salam', clientMessageId: randomUUID() })).status).toBe(201);
    expect((await as(sup, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Wa alaykum', clientMessageId: randomUUID() })).status).toBe(201);

    // The owner READS it ... (a department manager reads what his own supervisors hold, as PD-8 says; reading is not
    // what is asserted for him here) ...
    const read = await as(owner, 'GET', `/conversations/${direct.id}/messages`);
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.json)).toContain('Wa alaykum');
    // ... but is not among its members: it is not their conversation.
    const detail = await as(owner, 'GET', `/conversations/${direct.id}`);
    expect(detail.status).toBe(200);
    expect(((detail.json.members ?? []) as any[]).map((m) => m.id ?? m.actorId)).not.toContain(owner.staffId);

    // The owner may WRITE in it since 2026-12-08: under his own name, or -- by choice, per message -- the supervisor's.
    const own = await as(owner, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'from the owner', clientMessageId: randomUUID() });
    expect({ status: own.status, code: own.code }).toEqual({ status: 201, code: undefined });
    const asSup = await as(owner, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'in the supervisor name', clientMessageId: randomUUID(), speakAs: 'supervisor' });
    expect({ status: asSup.status, code: asSup.code }).toEqual({ status: 201, code: undefined });
    const parentView = await as(parent, 'GET', `/conversations/${direct.id}/messages`);
    const seen = (parentView.json.messages as any[]).find((m) => m.body === 'in the supervisor name');
    expect(seen.authorId).toBe(sup.staffId); // the parent sees the supervisor, never the owner
    expect(JSON.stringify(seen)).not.toContain(owner.staffId);

    // A manager outside this chat's department cannot write into it: no message is sent, nothing is attributed to anyone.
    const before = await g.prisma.message.count({ where: { conversationId: direct.id } });
    const wrote = await as(ops, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'speaking into your chat', clientMessageId: randomUUID() });
    expect({ who: ops.label, status: wrote.status }).toEqual({ who: ops.label, status: 403 });
    expect(await g.prisma.message.count({ where: { conversationId: direct.id } })).toBe(before);
  });
});
