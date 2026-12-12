/**
 * PD-63 stage 2 -- reasons are data (chat.lesson_reason), and an absence records why. Over the real HTTP routes on the
 * synthetic PD-8 organization: each student-side and teacher-side code files, "other" needs words, an inactive reason cannot
 * be used, the database refuses an unknown code, and the card shows the reason's label in the family's language.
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
import { LessonReasonService } from '../../src/lessons/lesson-reason.service';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd63-reasons-spec-password-1';
const DOMAIN = 'pd63reason.qa.jawwid.test';
const SLUG = 'pd63r-';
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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-63 reasons QA academy')`,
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


/** A new lesson that starts `offsetMin` minutes from now (negative: already started). */
let slot = 0;
async function mk(offsetMin: number): Promise<string> {
  // Every lesson gets its own 40-minute slot (the teacher is never double-booked), past ones going back, future ones forward.
  slot += 1;
  const start = Date.now() + (offsetMin < 0 ? -40 - 40 * slot : 60 + 40 * slot) * MIN;
  const l = await addLesson(g, app.get(LessonService), tsup().id, {
    learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
  });
  return l.id;
}
const cardOf = async (lessonId: string, kind: string) => {
  const c = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId, kind }, include: { message: true } });
  return { payload: c.payload as Record<string, unknown>, body: c.message.body as string };
};
const outcomeRow = (id: string) => g.prisma.lesson.findUniqueOrThrow({ where: { id } });

const STUDENT = ['illness', 'travel', 'exams', 'family', 'internet', 'other'];
const TEACHER = ['illness', 'emergency', 'travel', 'other'];

describe('the table is the list', () => {
  it('is seeded: the student side, the teacher side, and the counting reasons the code used to hold', async () => {
    const reasons = app.get(LessonReasonService);
    expect((await reasons.list('absence', 'student')).map((r) => r.code)).toEqual(STUDENT);
    expect((await reasons.list('absence', 'teacher')).map((r) => r.code)).toEqual(TEACHER);
    expect((await reasons.list('counting', 'supervisor', 'not_count')).map((r) => r.code)).toEqual(
      ['technical_problem', 'lesson_not_given', 'lesson_too_short', 'teacher_issue', 'goodwill', 'recorded_in_error', 'other'],
    );
    expect((await reasons.list('absence', 'student')).every((r) => r.labelAr && r.labelEn)).toBe(true);
  });

  it('is never deleted from, and a reason keeps its code', async () => {
    await expect(g.prisma.$executeRawUnsafe(`delete from chat.lesson_reason where code = 'travel'`)).rejects.toThrow(/retired/);
    await expect(g.prisma.$executeRawUnsafe(`update chat.lesson_reason set code = 'trip' where code = 'travel'`)).rejects.toThrow(/keeps its kind/);
  });
});

describe('the student side: each code files an absence, and other needs words', () => {
  for (const code of STUDENT) {
    it(`an absence under "${code}"`, async () => {
      const id = await mk(-40);
      const r = await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: code, ...(code === 'other' ? { note: 'a wedding' } : {}) });
      expect(r.status).toBe(201);
      expect((await outcomeRow(id))).toMatchObject({ outcome: 'student_no_show', excuseCategory: code });
      expect((await cardOf(id, 'lesson_absence')).payload).toMatchObject({ reasonCategory: code });
    });
  }

  it('"other" with no words is refused, and an unknown code is refused', async () => {
    const id = await mk(-40);
    const none = await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: 'other' });
    expect(none.status).toBe(400);
    expect((await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: 'holiday' })).status).toBe(400);
    expect((await outcomeRow(id)).outcome).toBeNull();
  });

  it('a student reason is not a teacher reason: "emergency" is refused for a student, "family" for a teacher', async () => {
    const id = await mk(-40);
    expect((await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: 'emergency' })).status).toBe(400);
    const later = await mk(120);
    expect((await http(teacher.subject, 'POST', `/lessons/${later}/teacher-apology`, { reason: 'x', reasonCategory: 'family' })).status).toBe(400);
  });

  it('a family\'s apology before the start names a student reason too', async () => {
    const id = await mk(180);
    expect((await askAndApprove(parentSubject, `/lessons/${id}/apology`, { reasonCategory: 'internet' })).status).toBe(201);
    expect((await outcomeRow(id)).excuseCategory).toBe('internet');
    const own = await mk(240);
    expect((await http(parentSubject, 'POST', `/lessons/${own}/apology`, { reasonCategory: 'other' })).status).toBe(400);
    expect((await askAndApprove(parentSubject, `/lessons/${own}/apology`, { reasonCategory: 'other', reason: 'a visit' })).status).toBe(201);
  });
});

describe('the teacher side: each code, on an apology and on a recorded absence', () => {
  for (const code of TEACHER) {
    it(`a teacher apology under "${code}"`, async () => {
      const id = await mk(200);
      const r = await askAndApprove(teacher.subject, `/lessons/${id}/teacher-apology`, { reason: 'cannot teach', reasonCategory: code });
      expect(r.status).toBe(201);
      expect(await outcomeRow(id)).toMatchObject({ outcome: 'teacher_apology', excuseCategory: code });
    });
    it(`a teacher no-show under "${code}"`, async () => {
      const id = await mk(-90);
      const r = await http(tsup().subject, 'POST', `/lessons/${id}/teacher-no-show`, { note: 'did not join', reasonCategory: code });
      expect(r.status).toBe(201);
      expect(await outcomeRow(id)).toMatchObject({ outcome: 'teacher_no_show', excuseCategory: code });
      // A teacher's reason is staff data: the family's card never carries it (PD-50).
      const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId: id } });
      expect(JSON.stringify(card.payload)).not.toContain('reasonCategory');
    });
  }
  it('"other" needs words on the teacher side as well', async () => {
    const id = await mk(-90);
    expect((await http(tsup().subject, 'POST', `/lessons/${id}/teacher-no-show`, { note: '', reasonCategory: 'other' })).status).toBe(400);
  });
});

describe('a retired reason cannot be used, but what carries it still reads', () => {
  it('goes inactive, is refused for a new record, and the old card keeps its words', async () => {
    const before = await mk(-40);
    expect((await http(teacher.subject, 'POST', `/lessons/${before}/absence`, { reasonCategory: 'internet' })).status).toBe(201);

    await g.prisma.$executeRawUnsafe(`update chat.lesson_reason set is_active = false where kind = 'absence' and side = 'student' and code = 'internet'`);
    try {
      const after = await mk(-40);
      const refused = await http(teacher.subject, 'POST', `/lessons/${after}/absence`, { reasonCategory: 'internet' });
      expect(refused.status).toBe(400);
      expect((await outcomeRow(after)).outcome).toBeNull();
      // The old record and its card are unchanged.
      expect((await outcomeRow(before)).excuseCategory).toBe('internet');
      expect((await cardOf(before, 'lesson_absence')).body).toContain('مشكلة في الإنترنت');
      expect((await new LessonReasonService(g.prisma).list('absence', 'student')).map((r) => r.code)).not.toContain('internet');
    } finally {
      await g.prisma.$executeRawUnsafe(`update chat.lesson_reason set is_active = true where kind = 'absence' and side = 'student' and code = 'internet'`);
    }
  });

  it('the database refuses a code the table does not know, even written directly', async () => {
    const id = await mk(-40);
    await expect(
      g.prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'student_no_show', excuse_category = 'bogus' where id = '${id}'::uuid`),
    ).rejects.toThrow(/unknown student reason/);
  });
});

describe('the card shows the label in the family\'s language, never the code', () => {
  it('an absence card is read in Arabic with the Arabic label, and an English card with the English one', async () => {
    const id = await mk(-40);
    await http(teacher.subject, 'POST', `/lessons/${id}/absence`, { reasonCategory: 'family' });
    const { payload, body } = await cardOf(id, 'lesson_absence');
    expect(payload).toMatchObject({ reasonCategory: 'family', reasonLabelAr: 'ظرف عائلي', reasonLabelEn: 'A family matter' });
    expect(body).toContain('السبب: ظرف عائلي');
    expect(body).not.toContain('family');
    const { renderCardBody } = await import('../../src/lessons/lesson-card');
    expect(renderCardBody('lesson_absence', { ...payload, learnerName: 'Omar' }, 'en')).toContain('Reason: A family matter');
  });

  it('a counting decision\'s card carries the table\'s label too, and a reason for another action is refused', async () => {
    const id = await mk(-40);
    expect((await http(teacher.subject, 'POST', `/lessons/${id}/report`, { covered: 'Al-Fatiha', rating: 5 })).status).toBe(201);
    expect((await http(m.superAdmin.subject, 'POST', `/lessons/${id}/counting`, { action: 'not_count', reasonCode: 'report_completed' })).status).toBe(400);
    expect((await http(m.superAdmin.subject, 'POST', `/lessons/${id}/counting`, { action: 'not_count', reasonCode: 'goodwill' })).status).toBe(201);
    const { payload, body } = await cardOf(id, 'lesson_count_changed');
    expect(payload).toMatchObject({ reasonCode: 'goodwill', reasonLabelAr: 'مراعاة من الأكاديمية' });
    expect(body).toContain('مراعاة من الأكاديمية');
    expect(body).not.toMatch(/goodwill/);
  });
});
