/**
 * PD-63 stage 3 -- the apology allowance. Every absence stores one basis; whether the lesson counts derives from it. A child's
 * first two apologies of a calendar month (Africa/Cairo, by the lesson's SCHEDULED time) are made up; later ones consume the
 * lesson with no make-up; a supervisor's decision always wins; a teacher's absence never touches the package.
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { AuthService } from '@platform/auth/auth.service';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { CommErrorFilter } from '@communication/api/http-exception.filter';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { applyInfrastructure } from '../../src/infra/http/bootstrap';
import { TeacherFileModule } from '../../src/teacher-file/teacher-file.module';
import { LessonModule } from '../../src/lessons/lesson.module';
import { LessonService } from '../../src/lessons/lesson.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd63-allowance-spec-password-1';
const DOMAIN = 'pd63allow.qa.jawwid.test';
const SLUG = 'pd63a-';
const MIN = 60_000;

const g = buildGraph();
let m: SeedManifest;
let orgId: string;
let app: INestApplication;
let base: string;
let month: string;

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
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json };
}

const owner = () => m.superAdmin.subject;
const taught = () => {
  const ids = new Set(m.families.flatMap((f) => f.children.map((c) => c.teacherId)));
  return m.teachers.filter((t) => ids.has(t.id));
};
let teacher: SeedManifest['teachers'][number];
let learnerId: string;
let parentSubject: string;
const tsup = () => m.teacherSupervisors[0];

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-63 allowance QA academy')`,
  );
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({
      data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true },
    });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({
      data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id },
    });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD) });
  const [r] = await g.prisma.$queryRaw<Array<{ m: string }>>`SELECT to_char(chat.academy_month(now()), 'YYYY-MM') AS m`;
  month = r.m;

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;

  teacher = taught()[0];
  learnerId = m.families.flatMap((f) => f.children).find((c) => c.teacherId === teacher.id)!.id;
  parentSubject = m.families.find((f) => f.children.some((c) => c.id === learnerId))!.parent.subject;
  await g.prisma.learnerSubscription.create({
    data: { learnerId, organizationId: orgId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).familyId, lessonsIncluded: 30, planMonths: 1, startsOn: new Date(), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package' },
  });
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



/** A lesson at an exact instant (ISO), never inside another of the teacher's. */
async function at(iso: string): Promise<string> {
  const l = await addLesson(g, app.get(LessonService), tsup().id, {
    learnerId, startsAt: new Date(iso).toISOString(), endsAt: new Date(new Date(iso).getTime() + 30 * MIN).toISOString(),
  });
  return l.id;
}
const row = (id: string) => g.prisma.lesson.findUniqueOrThrow({ where: { id } });
const balance = async () => (await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } })).balance ?? 0;
const counts = async (id: string) => (await g.prisma.$queryRaw<Array<{ c: boolean }>>`SELECT chat.lesson_counts(l) AS c FROM chat.lesson l WHERE l.id = ${id}::uuid`)[0].c;
const owesMakeup = async (id: string) =>
  (await g.prisma.$queryRaw<Array<{ o: boolean }>>`SELECT chat.lesson_owes_makeup(${id}::uuid, ARRAY['teacher_apology','teacher_no_show','teacher_cancelled','student_apology']) AS o`)[0].o;
const apologise = async (id: string, code = 'illness') => {
  // PD-70: a parent's apology is a request; supervision approves it, and only then is the lesson apologised.
  const r = await http(parentSubject, 'POST', `/lessons/${id}/apology`, { reasonCategory: code });
  const request = r.json.apologyRequest as { id: string; status: string } | undefined;
  if (r.status === 201 && request?.status === 'pending') {
    const d = await http(owner(), 'POST', `/apology-requests/${request.id}/decide`, { decision: 'approved' });
    if (d.status !== 201) return d;
  }
  return r;
};
const cardBody = async (id: string, kind = 'lesson_apology') => {
  const c = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id, kind }, include: { message: true } });
  return { payload: c.payload as Record<string, unknown>, body: c.message.body as string };
};

/** PD-70: the family's or the teacher's apology is a request; supervision (the owner here) approves it, and only then is it recorded. */
async function askAndApprove(subject: string, path: string, body: Record<string, unknown>) {
  const r = await http(subject, 'POST', path, body);
  const request = r.json.apologyRequest as { id: string; status: string } | undefined;
  if (r.status === 201 && request?.status === 'pending') {
    const d = await http(owner(), 'POST', `/apology-requests/${request.id}/decide`, { decision: 'approved' });
    if (d.status !== 201) return d;
  }
  return r;
}
const MADE_UP_AR = 'يمكن ترتيب حصة تعويضية';
const CONSUMED_AR = 'احتُسبت هذه الحصة من الباقة ولن تُعوَّض';

// Cairo is UTC+3 in May and June 2027, so these instants are unambiguous.
const MAY = (day: number, hourUtc = 10) => `2027-05-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:00:00Z`;

describe('the reasons route', () => {
  it('serves the active reasons of a side, and refuses any other side', async () => {
    const student = await http(parentSubject, 'GET', '/lesson-reasons?side=student');
    expect(student.status).toBe(200);
    expect(student.json.reasons.map((r: any) => r.code)).toEqual(['illness', 'travel', 'exams', 'family', 'internet', 'other']);
    expect(student.json.reasons.find((r: any) => r.code === 'other')).toMatchObject({ requiresText: true, labelAr: 'أخرى', labelEn: 'Other' });
    const teacherSide = await http(teacher.subject, 'GET', '/lesson-reasons?side=teacher');
    expect(teacherSide.json.reasons.map((r: any) => r.code)).toEqual(['illness', 'emergency', 'travel', 'other']);
    expect((await http(parentSubject, 'GET', '/lesson-reasons?side=supervisor')).status).toBe(400);
    expect((await http(parentSubject, 'GET', '/lesson-reasons')).status).toBe(400);
  });

  it('serves the supervisor\'s counting reasons, by action, for the Admin Web panel', async () => {
    for (const action of ['count', 'not_count', 'rewrite']) {
      const r = await http(parentSubject, 'GET', `/lesson-reasons?kind=counting&action=${action}`);
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ kind: 'counting', action });
      expect(r.json.reasons.length).toBeGreaterThan(0);
      for (const x of r.json.reasons) expect(x).toEqual({ code: expect.any(String), labelAr: expect.any(String), labelEn: expect.any(String), requiresText: expect.any(Boolean) });
    }
    expect((await http(parentSubject, 'GET', '/lesson-reasons?kind=counting&action=bogus')).status).toBe(400);
  });
});

describe('the allowance: the first two apologies of a month are made up, the third consumes', () => {
  let a1: string, a2: string, a3: string;
  it('the first apology is made up: not counted, the balance does not move, a make-up is owed', async () => {
    a1 = await at(MAY(10)); a2 = await at(MAY(11)); a3 = await at(MAY(12));
    const before = await balance();
    expect((await apologise(a1)).status).toBe(201);
    expect(await row(a1)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_within_allowance' });
    expect(await counts(a1)).toBe(false);
    expect(await balance()).toBe(before);
    expect(await owesMakeup(a1)).toBe(true);
    const card = await cardBody(a1);
    expect(card.payload).toMatchObject({ madeUp: true, makeupOwed: true });
    expect(card.body).toContain(MADE_UP_AR);
    expect(card.body).not.toContain(CONSUMED_AR);
  });

  it('the second is made up too, and the supervisor\'s panel says "2 of 2"', async () => {
    const before = await balance();
    expect((await apologise(a2)).status).toBe(201);
    expect(await row(a2)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
    expect(await counts(a2)).toBe(false);
    expect(await balance()).toBe(before);
    const panel = await http(owner(), 'GET', `/lessons/${a2}`);
    expect(panel.json.absenceBasis).toBe('apology_within_allowance');
    expect(panel.json.apologyAllowance).toEqual({ ordinal: 2, allowance: 2, month: '2027-05' });
    const first = await http(owner(), 'GET', `/lessons/${a1}`);
    expect(first.json.apologyAllowance).toMatchObject({ ordinal: 1, allowance: 2 });
    // The family never reads the allowance.
    const asParent = await http(parentSubject, 'GET', `/lessons/${a2}`);
    expect(asParent.json.apologyAllowance).toBeUndefined();
    expect(asParent.json.absenceBasis).toBeUndefined();
  });

  it('the third consumes the lesson: counted, the balance falls by one, no make-up is owed, and the card says so', async () => {
    const before = await balance();
    expect((await apologise(a3)).status).toBe(201);
    expect(await row(a3)).toMatchObject({ outcome: 'student_apology', absenceBasis: 'apology_over_allowance' });
    expect(await counts(a3)).toBe(true);
    expect(await balance()).toBe(before - 1);
    expect(await owesMakeup(a3)).toBe(false);
    const card = await cardBody(a3);
    expect(card.payload).toMatchObject({ madeUp: false, makeupOwed: false });
    expect(card.body).toContain(CONSUMED_AR);
    expect(card.body).not.toContain(MADE_UP_AR);
    const { renderCardBody } = await import('../../src/lessons/lesson-card');
    expect(renderCardBody('lesson_apology', { ...card.payload, learnerName: 'Omar' }, 'en')).toContain('will not be made up');
    expect((await http(owner(), 'GET', `/lessons/${a3}`)).json.apologyAllowance).toEqual({ ordinal: 3, allowance: 2, month: '2027-05' });
    // The owed-make-up read (what a family may book) does not offer it.
    const owed = await g.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT l.id::text AS id FROM chat.lesson l WHERE l.learner_id = ${learnerId}::uuid AND chat.lesson_owes_makeup(l.id, ARRAY['student_apology']::text[])`;
    expect(owed.map((r) => r.id).sort()).toEqual([a1, a2].sort());
  });

  it('a supervisor wins: not counting the third returns the lesson; counting the first consumes it', async () => {
    const start = await balance();
    const back = await http(owner(), 'POST', `/lessons/${a3}/counting`, { action: 'not_count', reasonCode: 'goodwill' });
    expect(back.status).toBe(201);
    expect(await counts(a3)).toBe(false);
    expect(await balance()).toBe(start + 1);
    expect((await row(a3)).absenceBasis).toBe('apology_over_allowance'); // what happened is unchanged

    const took = await http(owner(), 'POST', `/lessons/${a1}/counting`, { action: 'count', reasonCode: 'lesson_was_given' });
    expect(took.status).toBe(201);
    expect(await counts(a1)).toBe(true);
    expect(await balance()).toBe(start);
    expect(await owesMakeup(a1)).toBe(false); // consumed: nothing else is owed for it
    // ...and the allowance never overrides a decision: the same two lessons, the same answers, after any later write.
    await g.prisma.$executeRawUnsafe(`select chat.refresh_learner_access('${learnerId}'::uuid)`);
    expect(await counts(a3)).toBe(false);
    expect(await counts(a1)).toBe(true);
  });
});

describe('the month resets, and the boundary belongs to the scheduled month', () => {
  it('a new month starts again from the first apology', async () => {
    const june = await at('2027-06-02T10:00:00Z');
    expect((await apologise(june)).status).toBe(201);
    expect(await row(june)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
    expect((await http(owner(), 'GET', `/lessons/${june}`)).json.apologyAllowance).toEqual({ ordinal: 1, allowance: 2, month: '2027-06' });
  });

  it('23:30 on 31 May (Cairo) is May\'s fourth apology; 00:30 on 1 June (Cairo) is June\'s second', async () => {
    const lastMay = await at('2027-05-31T20:30:00Z'); // 23:30 in Cairo
    const firstJune = await at('2027-05-31T21:30:00Z'); // 00:30 in Cairo, 1 June
    expect((await apologise(lastMay)).status).toBe(201);
    expect((await apologise(firstJune)).status).toBe(201);
    expect(await row(lastMay)).toMatchObject({ absenceBasis: 'apology_over_allowance' });
    expect(await row(firstJune)).toMatchObject({ absenceBasis: 'apology_within_allowance' });
    expect((await http(owner(), 'GET', `/lessons/${lastMay}`)).json.apologyAllowance).toMatchObject({ ordinal: 4, month: '2027-05' });
    expect((await http(owner(), 'GET', `/lessons/${firstJune}`)).json.apologyAllowance).toMatchObject({ ordinal: 2, month: '2027-06' });
  });
});

describe('the allowance is configuration, not code', () => {
  it('changing chat.config changes the next apology with no deploy', async () => {
    const jul = [await at('2027-07-05T10:00:00Z'), await at('2027-07-06T10:00:00Z')];
    await g.prisma.$executeRawUnsafe(`update chat.config set value = '1'::jsonb where key = 'lessons.apology_allowance_per_month'`);
    try {
      expect((await apologise(jul[0])).status).toBe(201);
      expect((await apologise(jul[1])).status).toBe(201);
      expect((await row(jul[0])).absenceBasis).toBe('apology_within_allowance');
      expect((await row(jul[1])).absenceBasis).toBe('apology_over_allowance');
      expect((await http(owner(), 'GET', `/lessons/${jul[1]}`)).json.apologyAllowance).toMatchObject({ ordinal: 2, allowance: 1 });
    } finally {
      await g.prisma.$executeRawUnsafe(`update chat.config set value = '2'::jsonb where key = 'lessons.apology_allowance_per_month'`);
    }
  });
});

describe('the other absences', () => {
  it('a teacher apology never touches the package, and still owes a make-up', async () => {
    const id = await at('2027-08-03T10:00:00Z');
    const before = await balance();
    expect((await askAndApprove(teacher.subject, `/lessons/${id}/teacher-apology`, { reason: 'unwell', reasonCategory: 'illness' })).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_apology', absenceBasis: 'teacher_apology' });
    expect(await counts(id)).toBe(false);
    expect(await balance()).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
    // Whatever the count of the month, and whatever a supervisor tries: a teacher's absence never counts.
    expect((await http(owner(), 'POST', `/lessons/${id}/counting`, { action: 'count', reasonCode: 'lesson_was_given' })).status).toBe(409);
    await expect(
      g.prisma.$executeRawUnsafe(`insert into chat.lesson_count_decision (organization_id, lesson_id, decision, reason_code, lesson_outcome, decided_by)
        values ('${orgId}'::uuid, '${id}'::uuid, 'counted', 'lesson_was_given', 'teacher_apology', '${m.superAdmin.id}'::uuid)`),
    ).rejects.toThrow(/never counts/);
    expect(await counts(id)).toBe(false);
  });

  it('a teacher no-show uses the same basis, never counts, and owes a make-up', async () => {
    const start = Date.now() - 90 * MIN - 40 * MIN * 50;
    const id = (await addLesson(g, app.get(LessonService), tsup().id, {
      learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
    })).id;
    const before = await balance();
    expect((await http(tsup().subject, 'POST', `/lessons/${id}/teacher-no-show`, { note: 'did not join' })).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'teacher_no_show', absenceBasis: 'teacher_apology' });
    expect(await counts(id)).toBe(false);
    expect(await balance()).toBe(before);
    expect(await owesMakeup(id)).toBe(true);
  });

  it('an unapologised no-show consumes the lesson, with no make-up', async () => {
    const start = Date.now() - 35 * MIN; // inside the package's period, which began today
    const id = (await addLesson(g, app.get(LessonService), tsup().id, {
      learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
    })).id;
    const before = await balance();
    expect((await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: 'family' })).status).toBe(201);
    expect(await row(id)).toMatchObject({ outcome: 'student_no_show', absenceBasis: 'unapologised' });
    expect(await counts(id)).toBe(true);
    expect(await balance()).toBe(before - 1);
    expect(await owesMakeup(id)).toBe(false);
  });

  it('the database keeps one basis per absence and none otherwise', async () => {
    await expect(g.prisma.$executeRawUnsafe(`update chat.lesson set absence_basis = 'paused' where outcome = 'student_apology'`)).rejects.toThrow();
    const held = await g.prisma.lesson.count({ where: { outcome: 'held', absenceBasis: { not: null } } });
    expect(held).toBe(0);
  });
});
