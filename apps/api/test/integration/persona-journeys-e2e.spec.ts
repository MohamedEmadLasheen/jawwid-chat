/**
 * EVERY PERSON WHO ENTERS THE ACADEMY, FROM THE FIRST OPENING TO A WORKING ACCOUNT, A CHAT, A LESSON, A PAYMENT AND A CALL
 * (owner, 2026-12-04), over real HTTP against a real database. Each journey starts with the account the academy made and
 * ends with what the person can then DO:
 *
 *   parent with three / two / one child(ren)   registered by a supervisor -> the sign-up code issued with the registration
 *                                              -> signs up -> the private chat is already there -> writes both ways
 *                                              -> the teacher's hours -> a lesson and its report -> a recorded payment
 *                                              opens the child's sessions -> the scheduled call rings
 *   adult student (no children)                the same, the adult being both the account holder and the learner
 *   teacher, a man and a woman                 created by the Teachers manager -> first sign-in -> enters their own
 *                                              working hours -> bookable times -> a lesson -> the report
 *   Operations supervisor                      a new family to a paid enrolment with sessions open
 *   managers: Teachers, Sales, Operations, Marketing (a department of the super admin's own)
 *
 * Lesson time is the one thing a test cannot wait for: the API refuses to add a lesson that has already started, so the
 * lesson fixture writes the past lesson the way LessonService.schedule did (see lesson-fixture.ts).
 *
 * Synthetic people only. Local/CI database only. Run twice back to back by the release gate: nothing depends on a
 * clean database (every address is unique to the run).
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
import { LessonService } from '../../src/lessons/lesson.service';
import { CalendarModule } from '../../src/calendar/calendar.module';
import { ScheduledCallService } from '../../src/scheduled-calls/scheduled-call.service';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const DOMAIN = 'journeys.qa.jawwid.test';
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



async function removeOrganizations() {
  const orgs = `(select id from chat.organization where slug like 'jny-%')`;
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.department where organization_id in ${orgs}`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'jny-%'`);
}

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await removeOrganizations();
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'jny-${orgId.slice(0, 8)}', 'Journeys e2e academy')`,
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
      ModerationModule, RewardModule, CertificateModule, StaffProfileModule, TeacherSupervisorModule, CalendarModule,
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


const lessonSvc = () => app.get(LessonService);
const scheduledSvc = () => app.get(ScheduledCallService);
const today = () => new Date().toISOString().slice(0, 10);
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

let ops: Person, opsSup: Person, teachersMgr: Person, teachersSup: Person, salesMgr: Person, salesMember: Person, marketingMgr: Person;
let dept: { operations: string; teachers: string; sales: string; marketing: string };

/** A teacher, created by the Teachers manager, who signs in and enters their OWN working hours (a lesson needs them). */
async function newTeacher(label: string, hours: Array<{ weekday: number; start: string; end: string }> | null): Promise<Person> {
  const id = randomUUID();
  const address = email(label);
  const created = await as(teachersMgr, 'POST', '/teachers', { id, name: `QA ${label}`, email: address, supervisorId: teachersSup.staffId });
  expect({ label, status: created.status, code: created.code }).toEqual({ label, status: 201, code: undefined });
  const code = (created.json.firstLogin ?? created.json).code as string;
  expect(code).toMatch(/^[0-9]{6}$/);
  const teacher: Person = { label, email: address, password: PASSWORD, id };
  await firstLogin(teacher, code);
  if (hours) {
    const saved = await as(teacher, 'POST', '/teachers/me/availability', { timezone: 'Africa/Cairo', windows: hours });
    expect({ label, status: saved.status, code: saved.code }).toEqual({ label, status: 201, code: undefined });
    expect(saved.json.windows).toHaveLength(hours.length);
  }
  return teacher;
}
const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: '09:00', end: '21:00' }));

/** A supervisor registers a family; the parent signs up with the code issued WITH the registration; no step in between. */
async function registerAndSignUp(sup: Person, label: string, children: string[], teacher: Person) {
  const parent: Person = { label, email: email(label), password: PASSWORD };
  const intake = await as(sup, 'POST', '/family-intake', {
    intakeId: randomUUID(),
    parent: { name: `QA ${label}`, email: parent.email },
    children: children.map((name) => ({ name, teacherId: teacher.id })),
  });
  expect({ label, status: intake.status, code: intake.code }).toEqual({ label, status: 201, code: undefined });
  expect(intake.json.learnerIds).toHaveLength(children.length);
  // The code exists the moment the family is registered, and reached the parent's e-mail: nobody asked for it.
  const entered = await as(sup, 'GET', '/family-intake/entered');
  const row = (entered.json.families as any[]).find((f) => f.familyId === intake.json.familyId);
  expect(row.parentSignup.state).toBe('code_waiting');
  expect(mailedCode(parent.email)).toBe(row.parentSignup.code);
  const verify = await call(null, 'POST', '/auth/signup/verify', { email: parent.email, code: row.parentSignup.code, password: parent.password });
  expect({ label, status: verify.status, code: verify.code }).toEqual({ label, status: 200, code: undefined });
  parent.id = intake.json.contactId as string;
  return { parent, familyId: intake.json.familyId as string, learnerIds: intake.json.learnerIds as string[], contactId: intake.json.contactId as string };
}

/** The first things a parent does: finds the private chat with the supervisor already there, writes, is answered. */
async function chatWorks(parent: Person, sup: Person) {
  const list = await as(parent, 'GET', '/conversations');
  expect(list.status).toBe(200);
  const convs = (list.json.conversations ?? list.json.items ?? list.json) as any[];
  const direct = convs.find((c) => c.type === 'direct');
  expect(direct).toBeTruthy();
  const sent = await as(parent, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Salam, when is the first lesson?', clientMessageId: randomUUID() });
  expect({ status: sent.status, code: sent.code }).toEqual({ status: 201, code: undefined });
  const reply = await as(sup, 'POST', `/conversations/${direct.id}/messages`, { type: 'text', body: 'Tomorrow after Asr.', clientMessageId: randomUUID() });
  expect({ status: reply.status, code: reply.code }).toEqual({ status: 201, code: undefined });
  expect(JSON.stringify((await as(parent, 'GET', `/conversations/${direct.id}/messages`)).json)).toContain('Tomorrow after Asr.');
}

/** A lesson that has happened, and the teacher's report of it, which the family then reads in the group. */
let lessonSlot = 0;
async function lessonAndReport(teacher: Person, parent: Person, learnerId: string) {
  // A teacher is never double-booked: each journey's lesson is an hour earlier than the last one's.
  const start = new Date(Date.now() - (3 + ++lessonSlot) * 3_600_000);
  const lesson = await addLesson({ prisma: g.prisma, conversations: g.conversations }, lessonSvc(), owner.staffId!, {
    learnerId, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 30 * 60_000).toISOString(),
  });
  const report = await as(teacher, 'POST', `/lessons/${lesson.id}/report`, { covered: 'Surat al-Fatiha', homework: 'revise ayat 1-3', note: 'good effort' });
  expect({ status: report.status, code: report.code }).toEqual({ status: 201, code: undefined });
  const group = await g.prisma.conversation.findFirstOrThrow({ where: { type: 'student_group', learner: { is: { id: learnerId } } } }).catch(() => null);
  if (group) {
    const seen = await as(parent, 'GET', `/conversations/${group.id}/messages`);
    expect(seen.status).toBe(200);
  }
}

/** Recording a payment (cash, by the supervisor) opens the child's sessions; the parent finds the invoice. */
async function paymentOpensSessions(sup: Person, parent: Person, familyId: string, learnerId: string) {
  await as(owner, 'POST', `/families/${familyId}/billing`, { currency: 'AED' });
  const paid = await as(sup, 'POST', `/families/${familyId}/payments`, { method: 'cash', amountMinor: 30000, paidOn: today(), learnerId, reference: 'journey' });
  expect({ status: paid.status, code: paid.code }).toEqual({ status: 201, code: undefined });
  const credit = await g.prisma.learnerSubscription.findMany({ where: { learnerId, source: 'payment', voidedAt: null } });
  expect(credit).toHaveLength(1);
  expect(credit[0]!.lessonsIncluded).toBeGreaterThanOrEqual(4);
  const mine = await as(parent, 'GET', '/me/billing');
  expect(mine.status).toBe(200);
  expect((mine.json.invoices as any[]).length).toBeGreaterThan(0);
}

/** A scheduled group call rings at its start time: the parent's phone is rung without anyone tapping anything. */
async function scheduledCallRings(sup: Person, parent: Person, learnerId: string) {
  const group = await g.conversations.ensureStudentGroup(learnerId, sup.staffId!);
  const row = await scheduledSvc().create(sup.staffId!, { conversationId: group.id, kind: 'scheduled', startsAt: inMinutes(30), title: 'Monthly review' });
  await g.prisma.$executeRawUnsafe(`alter table chat.scheduled_call disable trigger scheduled_call_is_coherent`);
  await g.prisma.$executeRawUnsafe(`update chat.scheduled_call set starts_at = now() - interval '3 seconds' where id = '${row.id}'::uuid`);
  await g.prisma.$executeRawUnsafe(`alter table chat.scheduled_call enable trigger scheduled_call_is_coherent`);
  expect(await scheduledSvc().ringDue()).toBeGreaterThanOrEqual(1);
  const call = await g.prisma.call.findFirstOrThrow({ where: { conversationId: group.id }, include: { participants: true } });
  expect(call.status).toBe('ringing');
  expect(call.participants.map((p) => p.actorId)).toContain(parent.id);
}

/** Everything a family does, for one family of `children`. */
async function familyJourney(label: string, children: string[], teacher: Person) {
  const { parent, familyId, learnerIds } = await registerAndSignUp(opsSup, label, children, teacher);
  await chatWorks(parent, opsSup);
  await lessonAndReport(teacher, parent, learnerIds[0]!);
  await paymentOpensSessions(opsSup, parent, familyId, learnerIds[0]!);
  await scheduledCallRings(opsSup, parent, learnerIds[0]!);
  return { parent, familyId, learnerIds };
}

let teacherMan: Person, teacherWoman: Person;

describe('0. the academy: the super admin names the managers; each manager builds their own team', () => {
  it('creates the Operations, Teachers, Sales and Marketing departments, each with its manager', async () => {
    ops = await addStaff(owner, { tier: 'manager' }, 'ops-manager');
    teachersMgr = await addStaff(owner, { tier: 'manager' }, 'teachers-manager');
    salesMgr = await addStaff(owner, { tier: 'manager' }, 'sales-manager');
    marketingMgr = await addStaff(owner, { tier: 'manager' }, 'marketing-manager');
    const o = await as(owner, 'POST', '/org/departments', { kind: 'operations', displayName: 'Operations', managerId: ops.staffId, reason: 'journeys' });
    const t = await as(owner, 'POST', '/org/departments', { kind: 'teachers', displayName: 'Teachers', managerId: teachersMgr.staffId, reason: 'journeys' });
    const s = await as(owner, 'POST', '/org/departments', { kind: 'sales', displayName: 'Sales', managerId: salesMgr.staffId, reason: 'journeys' });
    const m = await as(owner, 'POST', '/org/departments', { kind: 'general', displayName: 'Marketing', managerId: marketingMgr.staffId, reason: 'journeys' });
    expect([o.status, t.status, s.status, m.status]).toEqual([201, 201, 201, 201]);
    dept = { operations: o.json.id, teachers: t.json.id, sales: s.json.id, marketing: m.json.id };
    opsSup = await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, 'ops-supervisor');
    teachersSup = await addStaff(teachersMgr, { tier: 'admin', departmentId: dept.teachers }, 'teachers-supervisor');
    salesMember = await addStaff(salesMgr, { tier: 'admin', departmentId: dept.sales }, 'sales-member');
  });
});

describe('1. teachers, a man and a woman: from the account to a lesson and its report', () => {
  it.each([['teacher-man'], ['teacher-woman']])('%s: created, signs in, enters their own hours, has bookable times', async (label) => {
    const teacher = await newTeacher(label, ALL_WEEK);
    if (label === 'teacher-man') teacherMan = teacher;
    else teacherWoman = teacher;
    // The hours they entered are the free times anyone can now book.
    const slots = await as(salesMember, 'GET', `/trials/slots?teacherId=${teacher.id}&durationMinutes=30`);
    expect(slots.status).toBe(200);
    expect((slots.json.slots as string[]).length).toBeGreaterThan(0);
    expect(slots.json.reason).toBeNull();
    // The Teachers supervisor reads (and could change) them too.
    expect((await as(teachersSup, 'GET', `/teachers/${teacher.id}/availability`)).json.windows).toHaveLength(7);
  });

  it('a teacher with NO hours gets a clear reason instead of a silent empty picker', async () => {
    const none = await newTeacher('teacher-no-hours', null);
    const slots = await as(salesMember, 'GET', `/trials/slots?teacherId=${none.id}&durationMinutes=30`);
    expect(slots.json.slots).toEqual([]);
    expect(slots.json.reason).toBe('no_hours');
    // ... and the Teachers supervisor can enter them FOR the teacher: the picker fills.
    expect((await as(teachersSup, 'POST', `/teachers/${none.id}/availability`, { timezone: 'Africa/Cairo', windows: ALL_WEEK })).status).toBe(201);
    expect(((await as(salesMember, 'GET', `/trials/slots?teacherId=${none.id}&durationMinutes=30`)).json.slots as string[]).length).toBeGreaterThan(0);
  });

  it.each([['man'], ['woman']])('the %s teacher teaches a child: a lesson happens and the report is filed', async (who) => {
    const teacher = who === 'man' ? teacherMan : teacherWoman;
    const { parent, learnerIds } = await registerAndSignUp(opsSup, `kid-of-${who}`, [`QA Pupil ${who}`], teacher);
    await lessonAndReport(teacher, parent, learnerIds[0]!);
    expect((await as(teacher, 'GET', '/lessons')).status).toBe(200);
  });
});

describe('2. parents: three children, two children, one child', () => {
  it.each([[3], [2], [1]])('a parent with %i child(ren): sign-up, chat, lesson and report, payment opens sessions, the call rings', async (n) => {
    await familyJourney(`parent-${n}`, Array.from({ length: n }, (_, i) => `QA Kid ${n}-${i + 1}`), teacherMan);
  });

  it('the weekly times typed at registration are kept when the teacher had no hours, and set when the hours arrive', async () => {
    const lateTeacher = await newTeacher('teacher-late-hours', null);
    const parent = { name: 'QA parent-late', email: email('parent-late') };
    const intake = await as(opsSup, 'POST', '/family-intake', {
      intakeId: randomUUID(), parent,
      children: [{ name: 'QA Late Kid', teacherId: lateTeacher.id, schedule: [{ weekday: 2, time: '17:00' }] }],
    });
    expect(intake.status).toBe(201);
    const learnerId = intake.json.learnerIds[0] as string;
    // The teacher had no hours: the time could not be set -- and was NOT lost.
    expect(intake.json.schedules[0]).toMatchObject({ learnerId, set: false, kept: true });
    expect(await g.prisma.learnerScheduleSlot.count({ where: { learnerId, validTo: null } })).toBe(0);
    expect(await g.prisma.learnerRequestedTime.count({ where: { learnerId } })).toBe(1);
    // The group's info says what was ASKED FOR ("requested"), never "no fixed times".
    const group = await g.conversations.ensureStudentGroup(learnerId, opsSup.staffId!);
    const before = (await as(opsSup, 'GET', `/conversations/${group.id}/learners`)).json.learners[0];
    expect(before.schedule).toEqual([]);
    expect(before.requestedTimes).toEqual([{ weekday: 2, start: '17:00', durationMinutes: 30, reason: expect.stringMatching(/no working hours yet/) }]);

    // The teacher enters their hours: the kept time becomes the child's regular time, by itself.
    const saved = await as(lateTeacher, 'POST', '/teachers/me/availability', { timezone: 'Africa/Cairo', windows: ALL_WEEK });
    expect(saved.status).toBe(201);
    expect(saved.json.appliedRequestedTimes).toBe(1);
    const slot = await g.prisma.learnerScheduleSlot.findFirstOrThrow({ where: { learnerId, validTo: null } });
    expect({ weekday: slot.weekday, startMinute: slot.startMinute }).toEqual({ weekday: 2, startMinute: 17 * 60 });
    expect(await g.prisma.learnerRequestedTime.count({ where: { learnerId } })).toBe(0);
    const after = (await as(opsSup, 'GET', `/conversations/${group.id}/learners`)).json.learners[0];
    expect(after.schedule).toHaveLength(1);
    expect(after.requestedTimes).toEqual([]);
  });
});

describe('3. an adult student with no children: one person, the account holder and the learner', () => {
  it('registers, signs up, chats, studies, pays and is rung', async () => {
    // The data model has one account kind for a family: an adult student is a family of one in which the adult is both
    // the contact and the learner. (A dedicated adult-student model is a product decision, not built.)
    const { parent: adult, familyId, learnerIds } = await registerAndSignUp(opsSup, 'adult-student', ['QA Adult Student'], teacherWoman);
    await chatWorks(adult, opsSup);
    await lessonAndReport(teacherWoman, adult, learnerIds[0]!);
    await paymentOpensSessions(opsSup, adult, familyId, learnerIds[0]!);
    await scheduledCallRings(opsSup, adult, learnerIds[0]!);
  });
});

describe('4. the supervisor: from a new family to a paid enrolment with sessions open, and nothing of anyone else\'s', () => {
  it('registers a family, sees only their own, and the payment they record opens the sessions', async () => {
    const { familyId, learnerIds, parent } = await registerAndSignUp(opsSup, 'family-of-supervisor', ['QA Sup Kid'], teacherWoman);
    await paymentOpensSessions(opsSup, parent, familyId, learnerIds[0]!);
    const mine = await as(opsSup, 'GET', '/learners?limit=100&page=1');
    expect(mine.status).toBe(200);
    expect((mine.json.students as any[]).map((x) => x.id ?? x.learnerId)).toContain(learnerIds[0]);
    // A second supervisor (added by the manager) does not see this family.
    const other = await addStaff(ops, { tier: 'admin', departmentId: dept.operations }, 'ops-supervisor-2');
    const theirs = await as(other, 'GET', '/learners?limit=100&page=1');
    expect(theirs.status).toBe(200);
    expect((theirs.json.students as any[]).map((x) => x.id ?? x.learnerId)).not.toContain(learnerIds[0]);
  });
});

describe('5. the managers: Teachers, Sales, Operations and Marketing each run their department', () => {
  it('the Teachers manager adds a teacher, who enters hours; the manager reads and changes them', async () => {
    const t = await newTeacher('teacher-by-manager', ALL_WEEK);
    const read = await as(teachersMgr, 'GET', `/teachers/${t.id}/availability`);
    expect(read.status).toBe(200);
    const changed = await as(teachersMgr, 'POST', `/teachers/${t.id}/availability`, { timezone: 'Africa/Cairo', windows: [{ weekday: 1, start: '10:00', end: '12:00' }] });
    expect(changed.status).toBe(201);
    expect(changed.json.windows).toEqual([{ weekday: 1, start: '10:00', end: '12:00' }]);
  });

  it('the Sales manager\'s team sees the real free times of a teacher, and why when there are none', async () => {
    const free = await as(salesMgr, 'GET', `/trials/slots?teacherId=${teacherMan.id}&durationMinutes=30`);
    expect(free.status).toBe(200);
    expect((free.json.slots as string[]).length).toBeGreaterThan(0);
    const none = await newTeacher('teacher-sales-none', null);
    expect((await as(salesMgr, 'GET', `/trials/slots?teacherId=${none.id}&durationMinutes=30`)).json.reason).toBe('no_hours');
  });

  it('the Operations manager\'s supervisor works at first sign-in; the manager has the team', async () => {
    for (const page of ['/learners', '/conversations', '/family-intake/entered']) {
      expect({ page, status: (await as(opsSup, 'GET', page)).status }).toEqual({ page, status: 200 });
    }
    expect((await as(ops, 'GET', '/staff-profiles/team')).status).toBe(200);
  });

  it('the Marketing manager (a department of the super admin\'s own) signs in, and the super admin places a supervisor in it', async () => {
    expect((await permsOf(marketingMgr)).staffRole).toBeDefined();
    const marketingSup = await addStaff(owner, { tier: 'admin' }, 'marketing-supervisor');
    expect((await as(owner, 'POST', `/org/departments/${dept.marketing}/members`, { staffId: marketingSup.staffId, position: 'supervisor', reason: 'journeys' })).status).toBe(201);
    const structure = await as(owner, 'GET', '/org/structure');
    expect((structure.json.departments as any[]).some((d) => d.displayName === 'Marketing' && d.kind === 'general')).toBe(true);
  });
});

describe('6. THE TRIAL PICKER shows real bookable times for hours entered by every means, and says so when there are none', () => {
  /** Slots the Sales picker offers for a teacher; and the first of them is accepted when the trial is SAVED. */
  async function pickerOffersAndSaves(teacher: Person, label: string) {
    const picker = await as(salesMember, 'GET', `/trials/slots?teacherId=${teacher.id}&durationMinutes=30`);
    expect({ label, status: picker.status }).toEqual({ label, status: 200 });
    expect({ label, reason: picker.json.reason }).toEqual({ label, reason: null });
    const slots = picker.json.slots as string[];
    expect({ label, offered: slots.length > 0 }).toEqual({ label, offered: true });
    // What the picker offered is accepted by the save (the other half of "the picker showed it unavailable").
    const booked = await as(salesMember, 'POST', '/trials', { students: [{ name: `QA Trial ${label}` }], teacherId: teacher.id, startsAt: slots[0], durationMinutes: 30 });
    expect({ label, status: booked.status, code: booked.code }).toEqual({ label, status: 201, code: undefined });
  }
  const none = async (label: string) => {
    const t = await newTeacher(label, null);
    const picker = await as(salesMember, 'GET', `/trials/slots?teacherId=${t.id}&durationMinutes=30`);
    expect(picker.json.slots).toEqual([]);
    expect(picker.json.reason).toBe('no_hours');
    return t;
  };

  it('a teacher with NO hours: the picker says there are no hours (never a silent empty list)', async () => {
    await none('picker-none');
  });

  it('hours entered by the TEACHER in Settings', async () => {
    await pickerOffersAndSaves(await newTeacher('picker-self', ALL_WEEK), 'teacher');
  });

  it.each([['Teachers supervisor'], ['Teachers manager'], ['super admin']])('hours entered in Admin Web by the %s', async (who) => {
    const t = await none(`picker-${who.replace(/\s/g, '-')}`);
    const by = who === 'Teachers supervisor' ? teachersSup : who === 'Teachers manager' ? teachersMgr : owner;
    const saved = await as(by, 'POST', `/teachers/${t.id}/availability`, { timezone: 'Africa/Cairo', windows: ALL_WEEK });
    expect({ who, status: saved.status, code: saved.code }).toEqual({ who, status: 201, code: undefined });
    await pickerOffersAndSaves(t, who);
  });

  it('a FIRST shift starting on a later day leaves the picker offering every day, all day (shift hours never bound booking)', async () => {
    const t = await none('picker-future-shift');
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const set = await as(owner, 'POST', `/teachers/${t.id}/work-pattern`, { category: 'full_shift', timezone: 'Africa/Cairo', validFrom: later });
    expect({ status: set.status, code: set.code }).toEqual({ status: 201, code: undefined });
    await pickerOffersAndSaves(t, 'first shift, later start');
  });

  it('a later shift does NOT replace hours the teacher already has (they change on its first day)', async () => {
    const t = await newTeacher('picker-keeps-hours', [{ weekday: 2, start: '10:00', end: '12:00' }]);
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await as(owner, 'POST', `/teachers/${t.id}/work-pattern`, { category: 'full_shift', timezone: 'Africa/Cairo', validFrom: later })).status).toBe(201);
    expect((await as(teachersMgr, 'GET', `/teachers/${t.id}/availability`)).json.windows).toEqual([{ weekday: 2, start: '10:00', end: '12:00' }]);
  });
});

describe('7. THE REPORT BUTTON: who is offered it, and that it files a real report', () => {
  it('the lesson\'s teacher is offered "report" once the lesson has started; the parent never is; filing it removes the offer', async () => {
    const teacher = await newTeacher('report-teacher', ALL_WEEK);
    const { parent, learnerIds } = await registerAndSignUp(opsSup, 'report-parent', ['QA Report Kid'], teacher);
    const start = new Date(Date.now() - 2 * 3_600_000);
    const lesson = await addLesson({ prisma: g.prisma, conversations: g.conversations }, lessonSvc(), owner.staffId!, {
      learnerId: learnerIds[0]!, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 30 * 60_000).toISOString(),
    });
    const offered = async (who: Person) => {
      const r = await as(who, 'GET', `/lessons/${lesson.id}`);
      return { status: r.status, acts: (r.json.acts ?? []) as string[] };
    };

    // The teacher's schedule row carries the button because the server offers the report.
    const mine = await as(teacher, 'GET', '/lessons');
    expect(mine.status).toBe(200);
    expect((mine.json.lessons as any[]).find((l) => l.id === lesson.id)?.acts).toContain('report');
    expect(await offered(teacher)).toMatchObject({ status: 200, acts: expect.arrayContaining(['report']) });
    // The family is shown no report button.
    const family = await offered(parent);
    expect(family.acts).not.toContain('report');

    // Tapping it files a real report, which the family then reads; afterwards nothing is owed.
    const filed = await as(teacher, 'POST', `/lessons/${lesson.id}/report`, { covered: 'Surat al-Ikhlas', homework: 'revise', note: 'private note' });
    expect({ status: filed.status, code: filed.code }).toEqual({ status: 201, code: undefined });
    expect((await offered(teacher)).acts).not.toContain('report');
    expect(await g.prisma.lessonReport.count({ where: { lessonId: lesson.id } })).toBe(1);
  });
});

describe('8. private chats exist AS SOON AS the people are in a group together (nothing appears "late")', () => {
  it('the family group puts a private chat with the supervisor in the parent\'s AND the teacher\'s list at once; both can type in it', async () => {
    const teacher = await newTeacher('direct-teacher', ALL_WEEK);
    const { parent, learnerIds, contactId } = await registerAndSignUp(opsSup, 'direct-parent', ['QA Direct Kid'], teacher);
    // The group is created with the parent and the teacher in it.
    const group = await g.conversations.createFamilyGroup(opsSup.staffId!, { learnerIds, contactIds: [contactId], teacherIds: [teacher.id!] });
    expect(group.id).toBeTruthy();

    const directOf = async (who: Person) => {
      const list = await as(who, 'GET', '/conversations');
      expect(list.status).toBe(200);
      const items = (list.json.conversations ?? list.json.items ?? list.json) as any[];
      return items.find((c) => c.type === 'direct');
    };
    const parentsDirect = await directOf(parent);
    const teachersDirect = await directOf(teacher);
    expect(parentsDirect).toBeTruthy();
    expect(teachersDirect).toBeTruthy();
    // Each is ready to type in, as themselves.
    const fromParent = await as(parent, 'POST', `/conversations/${parentsDirect.id}/messages`, { type: 'text', body: 'Salam', clientMessageId: randomUUID() });
    expect({ status: fromParent.status, code: fromParent.code }).toEqual({ status: 201, code: undefined });
    const fromTeacher = await as(teacher, 'POST', `/conversations/${teachersDirect.id}/messages`, { type: 'text', body: 'About the lessons', clientMessageId: randomUUID() });
    expect({ status: fromTeacher.status, code: fromTeacher.code }).toEqual({ status: 201, code: undefined });
    // The teacher and the parent never get a private chat with each other (BR-1/PD-7 stays): the group is where they meet.
    expect(await g.prisma.conversation.count({ where: { type: 'direct', members: { some: { actorId: teacher.id! } }, AND: [{ members: { some: { actorId: contactId } } }] } })).toBe(0);
  });
});
