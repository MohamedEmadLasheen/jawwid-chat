/**
 * PD-78 -- "تغيير مدة الحصة": merge a lesson with the student's next one, or extend its minutes; undo; permissions.
 *
 * One held lesson A (30 min, report written, 1st of a package of 8) and three upcoming lessons B, C, D of the same student.
 *   merge A+B   A weighs 2: balance 7 -> 6, the paid minutes and the statistics follow, B leaves the schedule (no absence, no
 *               excuse), A's report card says "حصة مدموجة: الحصة 1 و2 من 8", the family and Core are told once.
 *   undo        B is back, A is one lesson of 30 minutes again, the report card has no label.
 *   extend      A -> 60 min: still one lesson (balance 7), paid minutes 60, "مدة الحصة: 60 دقيقة بدل 30"; "rest" changes B..D too.
 *   refusals    a parent and a teacher get nothing; the database refuses a length change with no recorded change.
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
import { SchedulingService } from '../../src/lessons/scheduling.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd78-length-spec-password-1';
const DOMAIN = 'pd78length.qa.jawwid.test';
const SLUG = 'pd78-';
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
let lessonId: string;

const balance = async () => (await g.prisma.learnerAccess.findUniqueOrThrow({ where: { learnerId } })).balance;
const paidMinutes = async () => (await http(owner(), 'GET', `/teacher-files/${teacher.id}/finance?month=${month}`)).json.summary[0].paidMinutes as number;
async function stat() {
  const t = await http(owner(), 'GET', `/stats/teachers?month=${month}`);
  return t.json.teachers.find((x: any) => x.teacher.id === teacher.id) as { consumed: { lessons: number }; summary: { conducted: number; consumed: number } };
}
const DAY = 86_400_000;
let nextIds: string[] = [];
const lessonRow = (id: string) => g.prisma.lesson.findUniqueOrThrow({ where: { id }, include: { report: true } });
const minutesOf = (l: { startsAt: Date; endsAt: Date }) => (l.endsAt.getTime() - l.startsAt.getTime()) / MIN;
const reportCardBody = async () => {
  const card = await g.prisma.messageCard.findFirstOrThrow({ where: { lessonId, kind: 'lesson_report' }, include: { message: true } });
  return { body: card.message.body as string, payload: card.payload as Record<string, any> };
};

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-78 QA academy')`,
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

  // An hourly teacher with one held lesson inside a package of 8.
  teacher = taught()[0];
  learnerId = m.families.flatMap((f) => f.children).find((c) => c.teacherId === teacher.id)!.id;
  await http(owner(), 'POST', `/teacher-files/${teacher.id}/finance/terms`, {
    effectiveMonth: month, salaryType: 'hourly', currency: 'USD', hourlyRate: '12.00', reason: 'hourly contract',
  });
  await g.prisma.learnerSubscription.create({
    data: { learnerId, organizationId: orgId, familyId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).familyId, lessonsIncluded: 8, planMonths: 1, startsOn: new Date(), source: 'staff', createdBy: m.superAdmin.id, note: 'QA package' },
  });
  const start = Date.now() - 40 * MIN;
  const lesson = await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, {
    learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
  });
  lessonId = lesson.id;
  expect((await http(teacher.subject, 'POST', `/lessons/${lessonId}/report`, { covered: 'Al-Fatiha', rating: 5, lessonNumber: 1 })).status).toBe(201);
  // Three upcoming lessons of the same student, a week apart.
  for (const days of [2, 9, 16]) {
    const s = Date.now() + days * DAY;
    nextIds.push((await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, {
      learnerId, startsAt: new Date(s).toISOString(), endsAt: new Date(s + 30 * MIN).toISOString(),
    })).id);
  }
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

describe('who may change a lesson\'s length', () => {
  it('refuses a parent and a teacher, and the database records nothing', async () => {
    for (const who of [teacher.subject, m.families[0].parent.subject]) {
      expect([403, 404]).toContain((await http(who, 'POST', `/lessons/${lessonId}/length`, { mode: 'merge' })).status);
      expect([403, 404]).toContain((await http(who, 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 60, scope: 'this' })).status);
      expect([403, 404]).toContain((await http(who, 'POST', `/lessons/${lessonId}/length/undo`, {})).status);
      expect([403, 404]).toContain((await http(who, 'GET', `/lessons/${lessonId}/length`)).status);
    }
    expect(await g.prisma.lessonLengthChange.count()).toBe(0);
    expect(await minutesOf(await lessonRow(lessonId))).toBe(30);
  });

  it('refuses a bad request with a 400', async () => {
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'shrink' })).status).toBe(400);
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 5, scope: 'this' })).status).toBe(400);
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 60 })).status).toBe(400);
  });

  it('the database refuses a closed lesson\'s end or weight changing with no recorded change', async () => {
    await expect(g.prisma.$executeRawUnsafe(`update chat.lesson set ends_at = ends_at + interval '30 minutes' where id = '${lessonId}'`)).rejects.toThrow(/closed lesson cannot be moved/);
    await expect(g.prisma.$executeRawUnsafe(`update chat.lesson set weight = 2 where id = '${nextIds[0]}'`)).rejects.toThrow(/recorded length change/);
  });
});

describe('option 1: merge with the next lesson', () => {
  let removedBefore: number;
  it('offers it, naming the lesson that will be removed', async () => {
    const o = await http(owner(), 'GET', `/lessons/${lessonId}/length`);
    expect(o.status).toBe(200);
    expect(o.json.merge).toMatchObject({ available: true, next: { id: nextIds[0], minutes: 30 }, newMinutes: 60 });
    expect(o.json.extend.available).toBe(true);
  });

  it('merges even after the teacher wrote the report: A weighs 2, B leaves the schedule', async () => {
    removedBefore = await g.prisma.lesson.count();
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'merge', reason: 'the student asked for a double lesson' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ action: 'merge', lessonIds: [lessonId], mergedLessonId: nextIds[0] });
    const a = await lessonRow(lessonId);
    expect(a.weight).toBe(2);
    expect(minutesOf(a)).toBe(60);
    const b = await lessonRow(nextIds[0]);
    // Not an absence and not an excuse: a replaced lesson, counted for nobody.
    expect(b.outcome).toBe('rescheduled');
    expect(b.absenceBasis).toBeNull();
    expect(b.excuseCategory).toBeNull();
    expect(await g.prisma.lesson.count()).toBe(removedBefore);
  });

  it('counts 2 everywhere, once: package, teacher statistics, paid minutes', async () => {
    expect(await balance()).toBe(6);
    expect(await paidMinutes()).toBe(60);
    const s = await stat();
    expect(s.consumed.lessons).toBe(2);
    expect(s.summary.consumed).toBe(2);
    // B is not counted anywhere: not an absence, not scheduled.
    const timeliness = await g.prisma.$queryRaw<Array<{ reports: number }>>`
      SELECT reports FROM chat.teacher_report_timeliness(${orgId}::uuid, now() - interval '60 days', now() + interval '60 days', interval '24 hours') WHERE teacher_id = ${teacher.id}::uuid`;
    expect(Number(timeliness[0].reports)).toBe(2);
  });

  it('the report carries the label: saved report, lesson read, and the family card', async () => {
    const lesson = await http(owner(), 'GET', `/lessons/${lessonId}`);
    expect(lesson.json).toMatchObject({ weight: 2, durationMinutes: 60 });
    expect(lesson.json.lengthMarker).toMatchObject({ kind: 'merged', numberFrom: 1, numberTo: 2, total: 8, labelAr: 'حصة مدموجة: الحصة 1 و2 من 8' });
    expect(lesson.json.report.lengthMarker.labelAr).toBe('حصة مدموجة: الحصة 1 و2 من 8');
    const card = await reportCardBody();
    expect(card.body.split('\n')).toContain('حصة مدموجة: الحصة 1 و2 من 8');
    expect(card.payload.lengthMarker.labelEn).toBe('Merged lesson: lessons 1 and 2 of 8');
    // The teacher's file lists the report with the label too.
    const reports = await http(owner(), 'GET', `/teacher-files/${teacher.id}/lesson-reports`);
    const row = reports.json.lessons.find((l: any) => l.id === lessonId);
    expect(row.lengthMarker.kind).toBe('merged');
    expect(row.report.lengthMarker.kind).toBe('merged');
  });

  it('tells the family once, and Core once, and audits it', async () => {
    const cards = await g.prisma.messageCard.findMany({ where: { lessonId, kind: 'lesson_length_changed' }, include: { message: true } });
    expect(cards).toHaveLength(1);
    expect(cards[0].message.body).toContain('حصتين');
    expect(cards[0].message.body).not.toContain('the student asked');
    const events = await g.prisma.outboxEvent.findMany({ where: { type: 'lesson.length_changed' } });
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ lessonId, action: 'merge', weight: 2, previousWeight: 1, mergedLessonId: nextIds[0], counts: true });
    expect(await g.prisma.auditLog.count({ where: { action: 'lesson.merged', entityId: lessonId } })).toBe(1);
  });

  it('the family\'s old "lesson scheduled" card of the removed lesson says it merged, not that it was cancelled', async () => {
    const family = m.families.find((f) => f.children.some((c) => c.id === learnerId))!;
    const group = family.groups.find((x) => x.learnerIds.includes(learnerId))!;
    const read = async () => (await app.get(LessonService).lessonNow(family.parent.id, group.conversationId)).lessons.find((l) => l.lessonId === nextIds[0]);
    expect(await read()).toMatchObject({ lessonId: nextIds[0], status: 'merged' });
  });

  it('B is gone from the student\'s lesson list, and a lesson cannot be merged or changed twice', async () => {
    const list = await http(owner(), 'GET', `/lessons?learnerId=${learnerId}&from=${new Date(Date.now() - DAY).toISOString()}&to=${new Date(Date.now() + 30 * DAY).toISOString()}`);
    const ids = (list.json.lessons as Array<{ id: string }>).map((l) => l.id);
    expect(ids).not.toContain(nextIds[0]);
    expect(ids).toEqual(expect.arrayContaining([lessonId, nextIds[1], nextIds[2]]));
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'merge' })).status).toBe(409);
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 90, scope: 'this' })).status).toBe(409);
  });

  it('undo restores the removed lesson and the original length, and takes the label off the report', async () => {
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/length/undo`, {});
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ action: 'undo', mergedLessonId: nextIds[0] });
    const a = await lessonRow(lessonId);
    expect(a.weight).toBe(1);
    expect(minutesOf(a)).toBe(30);
    const b = await lessonRow(nextIds[0]);
    expect(b.outcome).toBeNull();
    expect(b.outcomeNote).toBeNull();
    expect(await balance()).toBe(7);
    expect(await paidMinutes()).toBe(30);
    expect((await stat()).consumed.lessons).toBe(1);
    const card = await reportCardBody();
    expect(card.body).not.toContain('مدموجة');
    expect(card.payload.lengthMarker).toBeUndefined();
    expect((await http(owner(), 'GET', `/lessons/${lessonId}`)).json.lengthMarker).toBeUndefined();
    // Undone once; the history is kept.
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length/undo`, {})).status).toBe(409);
    const rows = await g.prisma.lessonLengthChange.findMany({ where: { lessonId } });
    expect(rows).toHaveLength(1);
    expect(rows[0].undoneBy).toBe(m.superAdmin.id);
    expect(rows[0].undoneAt).not.toBeNull();
    await expect(g.prisma.$executeRawUnsafe(`delete from chat.lesson_length_change`)).rejects.toThrow(/never deleted/);
    const family = m.families.find((f) => f.children.some((c) => c.id === learnerId))!;
    const group = family.groups.find((x) => x.learnerIds.includes(learnerId))!;
    const now = await app.get(LessonService).lessonNow(family.parent.id, group.conversationId);
    expect(now.lessons.find((l) => l.lessonId === nextIds[0])?.status).toBe('upcoming');
  });

  it('a merged lesson can be undone by naming the lesson that was removed, too', async () => {
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'merge' })).status).toBe(201);
    expect((await http(owner(), 'POST', `/lessons/${nextIds[0]}/length/undo`, {})).status).toBe(201);
    expect((await lessonRow(nextIds[0])).outcome).toBeNull();
    expect((await lessonRow(lessonId)).weight).toBe(1);
  });
});

describe('option 2: extend the minutes', () => {
  it('this lesson only: one lesson still, the new minutes count, the label says so', async () => {
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 60, scope: 'this' });
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ action: 'extend', lessonIds: [lessonId], mergedLessonId: null });
    const a = await lessonRow(lessonId);
    expect(a.weight).toBe(1);
    expect(a.originalMinutes).toBe(30);
    expect(minutesOf(a)).toBe(60);
    expect(await balance()).toBe(7);
    expect(await paidMinutes()).toBe(60);
    const s = await stat();
    expect(s.consumed.lessons).toBe(1);
    expect((await lessonRow(nextIds[0])).endsAt.getTime() - (await lessonRow(nextIds[0])).startsAt.getTime()).toBe(30 * MIN);
    const card = await reportCardBody();
    expect(card.body.split('\n')).toContain('مدة الحصة: 60 دقيقة بدل 30');
    expect(card.payload.lengthMarker.labelEn).toBe('Lesson length: 60 min instead of 30');
    const dto = (await http(owner(), 'GET', `/lessons/${lessonId}`)).json;
    expect(dto).toMatchObject({ weight: 1, durationMinutes: 60, originalMinutes: 30 });
    expect(dto.report.lengthMarker.labelAr).toBe('مدة الحصة: 60 دقيقة بدل 30');
  });

  it('undo restores the original length', async () => {
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length/undo`, {})).status).toBe(201);
    const a = await lessonRow(lessonId);
    expect(minutesOf(a)).toBe(30);
    expect(a.originalMinutes).toBeNull();
    expect(await paidMinutes()).toBe(30);
    expect((await reportCardBody()).body).not.toContain('مدة الحصة');
  });

  it('all the remaining lessons of the package: every open lesson after it, undone together', async () => {
    const r = await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 45, scope: 'rest' });
    expect(r.status).toBe(201);
    expect(r.json.lessonIds).toEqual(expect.arrayContaining([lessonId, ...nextIds]));
    for (const id of [lessonId, ...nextIds]) expect(minutesOf(await lessonRow(id))).toBe(45);
    // One lesson each: the package does not move.
    expect(await balance()).toBe(7);
    expect(await g.prisma.lessonLengthChange.count({ where: { undoneAt: null } })).toBe(4);
    expect((await http(owner(), 'POST', `/lessons/${nextIds[1]}/length/undo`, {})).status).toBe(201);
    for (const id of [lessonId, ...nextIds]) expect(minutesOf(await lessonRow(id))).toBe(30);
    expect(await g.prisma.lessonLengthChange.count({ where: { undoneAt: null } })).toBe(0);
  });

  it('an extension that would overlap the teacher\'s next lesson is refused and changes nothing', async () => {
    const before = await lessonRow(nextIds[0]);
    // Another lesson of the same teacher starts 40 minutes after B starts.
    const other = m.families.flatMap((f) => f.children).find((c) => c.teacherId === teacher.id && c.id !== learnerId);
    if (!other) return;
    await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, {
      learnerId: other.id, startsAt: new Date(before.startsAt.getTime() + 40 * MIN).toISOString(), endsAt: new Date(before.startsAt.getTime() + 70 * MIN).toISOString(),
    });
    const r = await http(owner(), 'POST', `/lessons/${nextIds[0]}/length`, { mode: 'extend', minutes: 60, scope: 'this' });
    expect(r.status).toBe(409);
    expect(minutesOf(await lessonRow(nextIds[0]))).toBe(30);
  });
});

describe('"all remaining lessons" also covers the lessons the weekly job creates later', () => {
  it('applies the new length to them until the package ends, and one undo puts every one back', async () => {
    // 35 minutes: another lesson of this teacher starts 40 minutes into B (an earlier test).
    // A is 1st of 8: seven more lessons; B, C, D exist, so four are still to come.
    expect((await http(owner(), 'POST', `/lessons/${lessonId}/length`, { mode: 'extend', minutes: 35, scope: 'rest' })).status).toBe(201);
    const rule = await g.prisma.lessonLengthRule.findFirstOrThrow({ where: { learnerId, endedAt: null } });
    expect(rule).toMatchObject({ minutes: 35, lessonsLeft: 4 });

    const teacherId = (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).teacherId as string;
    const weekday = ((new Date(Date.now() + 3 * DAY).getUTCDay() + 6) % 7) + 1;
    const slot = await g.prisma.learnerScheduleSlot.create({
      data: { organizationId: orgId, learnerId, teacherId, weekday, startMinute: 180, durationMinutes: 30, timezone: 'Africa/Cairo', validFrom: new Date(), createdBy: m.teacherSupervisors[0].id },
    });
    const created = await app.get(SchedulingService).materialize();
    expect(created).toBeGreaterThanOrEqual(1);
    const fresh = await g.prisma.lesson.findMany({ where: { scheduleSlotId: slot.id }, orderBy: { startsAt: 'asc' } });
    expect(fresh.length).toBeGreaterThanOrEqual(1);
    const longer = fresh.filter((l) => minutesOf(l) === 35);
    // The new lessons got the longer length (or, if it would have run into another lesson, the slot's own), and were counted off the rule.
    expect(longer.length).toBeGreaterThanOrEqual(1);
    for (const l of longer) {
      expect(l.originalMinutes).toBe(30);
      expect(await g.prisma.lessonLengthChange.count({ where: { lessonId: l.id, undoneAt: null, batchId: rule.batchId } })).toBe(1);
    }
    expect((await g.prisma.lessonLengthRule.findUniqueOrThrow({ where: { id: rule.id } })).lessonsLeft).toBe(Math.max(0, 4 - longer.length));
    // Still one lesson each: the balance did not move.
    expect(await balance()).toBe(7);
    // The report label is the lesson's own.
    expect((await http(owner(), 'GET', `/lessons/${longer[0].id}`)).json.lengthMarker).toMatchObject({ kind: 'extended', minutes: 35, originalMinutes: 30 });

    // One undo: the old and the new lessons are 30 minutes again, and the rule is over.
    expect((await http(owner(), 'POST', `/lessons/${nextIds[1]}/length/undo`, {})).status).toBe(201);
    for (const l of longer) expect(minutesOf(await lessonRow(l.id))).toBe(30);
    for (const id of [lessonId, ...nextIds]) expect(minutesOf(await lessonRow(id))).toBe(30);
    expect(await g.prisma.lessonLengthRule.count({ where: { learnerId, endedAt: null } })).toBe(0);
    expect((await g.prisma.lessonLengthRule.findUniqueOrThrow({ where: { id: rule.id } })).endedReason).toBe('undone');
  });
});
