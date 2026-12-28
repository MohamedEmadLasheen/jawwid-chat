/**
 * PD-93 ACCEPTANCE over real HTTP (real logins, the global bearer guard, the real routes), on the PD-8 organization seed, synthetic people.
 * Who sees what: super admin, Teachers manager, Operations manager, Operations member, Teachers-supervision member, Sales manager,
 * a teacher and a parent. The parent and the teacher never get a tier, an Arab mark, a count or a rate; the parent's own schedule still works.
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
import { LessonModule } from '../../src/lessons/lesson.module';
import { PayrollEngineModule } from '../../src/payroll-engine/payroll-engine.module';
import { StudentArabMarkModule } from '../../src/student-arab-mark/student-arab-mark.module';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd93-acceptance-password-1';
const DOMAIN = 'pd93acc.qa.jawwid.test';
const MONTH = '2026-12';

const g = buildGraph();
const prisma = g.prisma;
let app: INestApplication;
let base: string;
let m: SeedManifest;
let orgId: string;
let ownerSubject: string;
let teacherId: string;
let teacherSubject: string;
let parentSubject: string;
let learnerId: string;
let who: Record<string, string>;

const tokens = new Map<string, string>();
async function tokenFor(subject: string): Promise<string> {
  if (!tokens.has(subject)) tokens.set(subject, (await app.get(AuthService).login(subject, PASSWORD)).accessToken);
  return tokens.get(subject)!;
}
async function http(subject: string, method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${await tokenFor(subject)}` };
  if (body) headers['content-type'] = 'application/json';
  const r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* not json */ }
  return { status: r.status, text, json };
}

beforeAll(async () => {
  await prisma.$connect();
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd93acc-%'`);
  orgId = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'pd93acc-${orgId.slice(0, 8)}', 'PD-93 acceptance academy')`);
  ownerSubject = `owner@${DOMAIN}`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: ownerSubject, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD) });

  const fam = m.families[0];
  const child = fam.children[0];
  learnerId = child.id;
  teacherId = child.teacherId;
  teacherSubject = m.teachers.find((t) => t.id === teacherId)!.subject;
  parentSubject = fam.parent.subject;
  who = {
    owner: ownerSubject,
    teachersManager: m.teachersManager.subject,
    operationsManager: m.operationsManager.subject,
    operationsMember: m.supervisors[0].subject,
    teachersSupervision: m.teacherSupervisors[0].subject,
    salesManager: m.salesManager.subject,
  };
  // pay terms, a course typed Quran, the scope, tiers from 2026-12, one held reported lesson, the payroll feature for owner + Teachers manager
  const ownerStaff = (await prisma.staff.findFirstOrThrow({ where: { accountId: { not: null }, role: 'super_admin', organizationId: orgId } })).id;
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-12-01', 50, 'manual', $1::uuid)`, ownerStaff);
  await prisma.$executeRawUnsafe(`insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by) values ($1::uuid, $2::uuid, '2026-01-01', 'hourly', 'EGP', 70, 'terms', $3::uuid)`, orgId, teacherId, ownerStaff);
  await prisma.$executeRawUnsafe(`insert into chat.teacher_file (teacher_id, organization_id, student_scope) values ($1::uuid, $2::uuid, 'arab') on conflict (teacher_id) do update set student_scope = 'arab'`, teacherId, orgId);
  const courseId = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.course (organization_id, name, category, created_by) values ($1::uuid, 'Quran', 'quran', $2::uuid) returning id::text`, orgId, ownerStaff))[0].id;
  await prisma.$executeRawUnsafe(`insert into chat.learner_enrollment (learner_id, organization_id, course_id, updated_by) values ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`, learnerId, orgId, courseId, ownerStaff);
  await prisma.$executeRawUnsafe(`update chat.learner set created_at = '2026-11-01'::timestamptz where id = $1::uuid`, learnerId);
  await prisma.$executeRawUnsafe(`update chat.config set value = jsonb_set(value, '{start_month}', '"2026-12-01"') where key = 'payroll.student_tiers'`);
  await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff: [ownerStaff, m.teachersManager.id] }));
  await prisma.$executeRawUnsafe(`insert into chat.learner_arab_mark (learner_id, is_arab, set_by) values ($1::uuid, true, $2::uuid)`, learnerId, ownerStaff);
  const l = await prisma.lesson.create({ data: { organizationId: orgId, kind: 'regular', teacherId, learnerId, startsAt: new Date('2026-12-11T08:00:00Z'), endsAt: new Date('2026-12-11T09:00:00Z'), createdByKind: 'staff', createdBy: ownerStaff } });
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = '2026-12-11T09:05:00Z' where id = $2::uuid`, teacherId, l.id),
    prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, l.id),
  ]);

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({ imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, PayrollEngineModule, StudentArabMarkModule, TeacherFileModule] }).compile();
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
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`truncate chat.learner_arab_mark, chat.learner_enrollment, chat.course cascade`);
  await prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'pd93acc-%'`);
  await prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = inheritedRedisUrl;
});

const TIER_ROUTES: [string, string, unknown?][] = [
  ['GET', '/payroll-engine/student-tiers'],
  ['PUT', '/payroll-engine/student-tiers', { minDays: 10 }],
  ['GET', '/payroll-engine/student-count?teacherId=T&month=2026-12'],
  ['PUT', '/payroll-engine/student-count', { teacherId: 'T', learnerId: 'L', month: '2026-12', action: 'remove', reason: 'x' }],
  ['GET', '/payroll-engine/slips/teacher/T?month=2026-12'],
  ['GET', '/teachers/T/finance?month=2026-12'],
];
const fill = (s: string) => s.replace('T', teacherId).replace('L', learnerId);

describe('over HTTP, by role', () => {
  it('super admin and Teachers manager: tiers, count, the slip with the tier line and the reason', async () => {
    for (const who_ of [who.owner, who.teachersManager]) {
      const t = await http(who_, 'GET', '/payroll-engine/student-tiers');
      expect(t.status).toBe(200);
      expect(t.json.canEdit).toBe(true);
      const c = await http(who_, 'GET', `/payroll-engine/student-count?teacherId=${teacherId}&month=${MONTH}`);
      expect(c.status).toBe(200);
      expect(c.json.count).toBe(1);
      const slip = await http(who_, 'GET', `/payroll-engine/slips/teacher/${teacherId}?month=${MONTH}`);
      expect(slip.status).toBe(200);
      // 1 student -> 80.00 for the 1 reported Quran hour
      expect(slip.text).toContain('tier_hours');
      expect(JSON.stringify(slip.json)).toMatch(/8000/);
    }
    const put = await http(who.teachersManager, 'PUT', '/payroll-engine/student-tiers', { minDays: 15 });
    expect(put.status).toBe(200);
  });

  it.each(['operationsManager', 'operationsMember', 'teachersSupervision', 'salesManager'])('%s: cannot edit the tiers or a count and sees no teacher pay', async (role) => {
    for (const [method, path, body] of TIER_ROUTES.filter(([mt]) => mt === 'PUT')) {
      const r = await http(who[role], method, fill(path), body ? JSON.parse(fill(JSON.stringify(body))) : undefined);
      expect([403, 404]).toContain(r.status);
    }
    const pay = await http(who[role], 'GET', fill('/teachers/T/finance?month=2026-12'));
    expect([403, 404]).toContain(pay.status);
    expect(pay.text).not.toMatch(/tier_hours|hourly/);
  });

  it('the Arab mark: operations manager and member and teachers-supervision may set it (and the answer carries no pay); the sales manager may not', async () => {
    for (const role of ['operationsManager', 'operationsMember', 'teachersSupervision']) {
      expect((await http(who[role], 'GET', '/student-arab-marks/access')).json).toMatchObject({ canSet: true });
      const put = await http(who[role], 'PUT', '/student-arab-marks', { learnerId, isArab: true });
      expect(put.status).toBe(200);
      const list = await http(who[role], 'GET', `/student-arab-marks/teachers/${teacherId}`);
      expect(list.status).toBe(200);
      expect(list.text).not.toMatch(/rate|amount|price|salary|tier|net/i);
    }
    expect((await http(who.salesManager, 'GET', '/student-arab-marks/access')).json).toMatchObject({ canSet: false });
    expect((await http(who.salesManager, 'PUT', '/student-arab-marks', { learnerId, isArab: false })).status).toBe(403);
  });

  it.each([['teacher', () => teacherSubject], ['parent', () => parentSubject]])('the %s: every tier, count, mark and pay route is refused and nothing leaks', async (_n, subj) => {
    const subject = subj();
    for (const [method, path, body] of TIER_ROUTES) {
      const r = await http(subject, method, fill(path), body ? JSON.parse(fill(JSON.stringify(body))) : undefined);
      expect([401, 403, 404]).toContain(r.status);
      expect(r.text).not.toMatch(/tier_hours|rate_minor|net_minor|hourly|studentScope|student_scope/);
    }
    expect((await http(subject, 'GET', '/student-arab-marks/access')).json).toMatchObject({ canSet: false });
    expect((await http(subject, 'PUT', '/student-arab-marks', { learnerId, isArab: true })).status).toBe(403);
    expect((await http(subject, 'GET', `/student-arab-marks/teachers/${teacherId}`)).status).toBe(403);
    expect((await http(subject, 'GET', `/student-arab-marks/learners/${learnerId}`)).status).toBe(403);
  });

  it('the parent\'s own schedule and lesson still work, and carry no pay, tier or mark', async () => {
    const list = await http(parentSubject, 'GET', '/lessons');
    expect(list.status).toBe(200);
    expect(list.text).not.toMatch(/tier|arab|rate_minor|hourly|salary|studentScope|student_scope/i);
    const rows = (list.json.items ?? list.json.lessons ?? list.json.data ?? []) as { id: string }[];
    if (rows.length > 0) {
      const one = await http(parentSubject, 'GET', `/lessons/${rows[0].id}`);
      expect(one.status).toBe(200);
      expect(one.text).not.toMatch(/tier|arab|rate_minor|hourly|salary|studentScope|student_scope/i);
    }
  });

  it('the teacher still reads his own lessons, without pay or tier fields', async () => {
    const list = await http(teacherSubject, 'GET', '/lessons');
    expect(list.status).toBe(200);
    expect(list.text).not.toMatch(/tier_hours|rate_minor|hourly|salary|studentScope|student_scope/i);
  });
});
