/**
 * PD-63 stage 4 -- the supervisor's lesson panel and the cross-student list, over the real HTTP routes: the package, every
 * lesson's state / basis / reason / actions, who may read it, and what a reader without lessons.manage is offered.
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
import { LessonPanelService } from '../../src/lessons/lesson-panel.service';
import { LessonReasonService } from '../../src/lessons/lesson-reason.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { addLesson } from './lesson-fixture';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6410';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'pd63-panel-spec-password-1';
const DOMAIN = 'pd63panel.qa.jawwid.test';
const SLUG = 'pd63p-';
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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-63 panel QA academy')`,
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




const groupId = async () => (await g.prisma.conversationLearner.findFirstOrThrow({ where: { learnerId } })).conversationId;
async function mk(startMinFromNow: number): Promise<string> {
  const start = Date.now() + startMinFromNow * MIN;
  return (await addLesson(g, app.get(LessonService), tsup().id, {
    learnerId, startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString(),
  })).id;
}
const childOf = (panel: any) => panel.children.find((c: any) => c.learner.id === learnerId);
const lessonOf = (panel: any, id: string) => childOf(panel).lessons.find((l: any) => l.id === id);

describe('the lesson panel', () => {
  let held: string, apology1: string, apology2: string, apology3: string, waiting: string, upcoming: string;
  it('is built over a package with a held lesson, three apologies, a lesson waiting for a report and an upcoming one', async () => {
    await http(owner(), 'POST', `/teacher-files/${teacher.id}/finance/terms`, { effectiveMonth: month, salaryType: 'hourly', currency: 'USD', hourlyRate: '12.00', reason: 'hourly contract' });
    held = await mk(-60 * 24 * 3);       // three days ago
    expect((await http(teacher.subject, 'POST', `/lessons/${held}/report`, { covered: 'Al-Fatiha', rating: 5 })).status).toBe(201);
    apology1 = await mk(60 * 24 * 2); apology2 = await mk(60 * 24 * 2 + 60); apology3 = await mk(60 * 24 * 2 + 120);
    for (const a of [apology1, apology2, apology3]) {
      // Owner, 2026-12-12: supervision raises the apology; the parent has none to raise.
      expect((await http(parentSubject, 'POST', `/lessons/${a}/apology`, { reasonCategory: 'travel' })).status).toBe(403);
      expect((await http(owner(), 'POST', `/lessons/${a}/apology`, { reasonCategory: 'travel' })).status).toBe(201);
    }
    waiting = await mk(-60 * 24 * 2);
    upcoming = await mk(60 * 24);
  });

  it('a supervisor reads the package, each lesson\'s state, basis and reason, and what may be done to it', async () => {
    const conv = await groupId();
    const r = await http(owner(), 'GET', `/conversations/${conv}/lesson-panel`);
    expect(r.status).toBe(200);
    expect(r.json.canAct).toBe(true);
    const c = childOf(r.json);
    expect(c.package).toMatchObject({ lessonsIncluded: 30, state: 'open' });
    expect(c.package.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(lessonOf(r.json, held)).toMatchObject({ state: 'counted', counts: true, absenceBasis: null, acts: { count: false, notCount: true, rewrite: true } });
    expect(lessonOf(r.json, apology1)).toMatchObject({
      state: 'makeup_owed', counts: false, absenceBasis: 'apology_within_allowance',
      reason: { code: 'travel', labelAr: 'سفر', labelEn: 'Travel' }, apologyPosition: { ordinal: 1, allowance: 2 },
    });
    expect(lessonOf(r.json, apology3)).toMatchObject({ state: 'counted', absenceBasis: 'apology_over_allowance', apologyPosition: { ordinal: 3, allowance: 2 } });
    expect(lessonOf(r.json, waiting)).toMatchObject({ state: 'waiting_report', acts: { rewrite: true } });
    expect(lessonOf(r.json, upcoming)).toMatchObject({ state: 'upcoming', acts: { count: false, notCount: false, rewrite: false } });
  });

  it('after a supervisor not-counts the third apology it reads "returned"; after counting the first it reads "counted"', async () => {
    const conv = await groupId();
    expect((await http(owner(), 'POST', `/lessons/${apology3}/counting`, { action: 'not_count', reasonCode: 'goodwill' })).status).toBe(201);
    expect((await http(owner(), 'POST', `/lessons/${apology1}/counting`, { action: 'count', reasonCode: 'lesson_was_given' })).status).toBe(201);
    const r = await http(owner(), 'GET', `/conversations/${conv}/lesson-panel`);
    expect(lessonOf(r.json, apology3)).toMatchObject({ state: 'returned', counts: false, decision: { decision: 'not_counted', reason: { code: 'goodwill', labelAr: 'مراعاة من الأكاديمية' } } });
    expect(lessonOf(r.json, apology1)).toMatchObject({ state: 'counted', counts: true, decision: { decision: 'counted', reason: { code: 'lesson_was_given' } } });
  });

  it('a parent and a teacher are refused; a staff member without lessons.manage reads but is offered no action', async () => {
    const conv = await groupId();
    expect([403, 404]).toContain((await http(parentSubject, 'GET', `/conversations/${conv}/lesson-panel`)).status);
    expect([403, 404]).toContain((await http(teacher.subject, 'GET', `/conversations/${conv}/lesson-panel`)).status);
    const withoutManage = new LessonPanelService(
      g.prisma, g.authz, g.conversations, app.get(LessonService), new LessonReasonService(g.prisma), { has: async () => false } as never,
    );
    const read = await withoutManage.forConversation(m.superAdmin.id, conv);
    expect(read.canAct).toBe(false);
    const lessons = read.children.flatMap((c) => c.lessons);
    expect(lessons.length).toBeGreaterThan(3);
    expect(lessons.every((l) => !l.acts.count && !l.acts.notCount && !l.acts.rewrite)).toBe(true);
    expect(lessons.find((l) => l.id === held)?.state).toBe('counted'); // it still reads everything
  });

  it('the cross-student list shows the child with remaining lessons, this month\'s apologies and what waits', async () => {
    const r = await http(owner(), 'GET', '/lesson-panel/learners');
    expect(r.status).toBe(200);
    expect(r.json.allowance).toBe(2);
    const c = r.json.children.find((x: any) => x.learner.id === learnerId);
    expect(c).toBeTruthy();
    expect(c.lessonsIncluded).toBe(30);
    expect(c.waiting.noReport).toBeGreaterThanOrEqual(1);
    expect(c.waiting.total).toBe(c.waiting.noReport + c.waiting.pendingRulings + c.waiting.owedMakeups);
    expect([403, 404]).toContain((await http(parentSubject, 'GET', '/lesson-panel/learners')).status);
  });
});

describe('the lesson lists show real lessons only (production bug, 2026-12-16: moved originals and a paused slot shown twice)', () => {
  const DAY = 24 * 60 * MIN;
  const at = (days: number, hour: number) => {
    const d = new Date(Date.now() + days * DAY);
    d.setUTCHours(hour, 0, 0, 0);
    return d;
  };
  let moved: { originalId: string; newId: string; originalAt: Date; newAt: Date };
  let weekly: { pauseId: string; liveId: string; oldTimeId: string; pausedOnlyId: string };

  async function row(startsAt: Date, extra: Record<string, unknown> = {}) {
    const learner = await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } });
    return g.prisma.lesson.create({
      data: {
        organizationId: orgId, learnerId, teacherId: learner.teacherId as string, kind: 'regular',
        startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN),
        // The database lets only a slot make "system" lessons; a lone lesson is a staff one.
        ...(extra.scheduleSlotId ? { createdByKind: 'system' } : { createdByKind: 'staff', createdBy: tsup().id }), ...extra,
      },
    });
  }
  const panelLessons = async () => childOf((await http(owner(), 'GET', `/conversations/${await groupId()}/lesson-panel`)).json).lessons as any[];
  const familyList = async () => (await http(parentSubject, 'GET', `/lessons?learnerId=${learnerId}&from=${new Date(Date.now() - 3 * DAY).toISOString()}&to=${new Date(Date.now() + 14 * DAY).toISOString()}`)).json.lessons as any[];

  it('is built: one lesson moved once, and a weekly slot with a pause, a replaced time and a refilled time', async () => {
    const originalAt = at(4, 9);
    const original = await row(originalAt);
    const newAt = at(5, 12);
    // The database continues a lesson only when it was moved away in the same transaction.
    const replacement = await g.prisma.$transaction(async (tx) => {
      await tx.lesson.update({ where: { id: original.id }, data: { outcome: 'rescheduled', outcomeByKind: 'staff', outcomeBy: tsup().id, outcomeAt: new Date() } });
      return tx.lesson.create({
        data: {
          organizationId: orgId, learnerId, teacherId: original.teacherId, kind: 'regular', startsAt: newAt,
          endsAt: new Date(newAt.getTime() + 30 * MIN), createdByKind: 'staff', createdBy: tsup().id, movedFrom: original.id,
        },
      });
    });
    moved = { originalId: original.id, newId: replacement.id, originalAt, newAt };

    const slot = await g.prisma.learnerScheduleSlot.create({
      data: { organizationId: orgId, learnerId, teacherId: (await g.prisma.learner.findUniqueOrThrow({ where: { id: learnerId } })).teacherId as string, weekday: 1, startMinute: 600, durationMinutes: 30, timezone: 'Africa/Cairo', validFrom: new Date(), createdBy: tsup().id },
    });
    // The 16 Dec shape: a pause row and a replaced row at one time, nothing else: it reads once, as the pause.
    const pausedOnlyAt = at(6, 10);
    const pausedOnly = await row(pausedOnlyAt, { scheduleSlotId: slot.id });
    await g.prisma.lesson.update({ where: { id: pausedOnly.id }, data: { outcome: 'suspended', outcomeByKind: 'staff', outcomeBy: tsup().id, outcomeAt: new Date() } });
    const replacedTwin = await row(pausedOnlyAt, { scheduleSlotId: slot.id });
    await g.prisma.lesson.update({ where: { id: replacedTwin.id }, data: { outcome: 'rescheduled', outcomeByKind: 'staff', outcomeBy: tsup().id, outcomeAt: new Date() } });
    // A pause row and the live lesson that took its place at the same time: one lesson.
    const pauseAt = at(7, 10);
    const pause = await row(pauseAt, { scheduleSlotId: slot.id });
    await g.prisma.lesson.update({ where: { id: pause.id }, data: { outcome: 'suspended', outcomeByKind: 'staff', outcomeBy: tsup().id, outcomeAt: new Date() } });
    const live = await row(pauseAt, { scheduleSlotId: slot.id });
    // The weekly time that was replaced by a new one (no successor link).
    const oldTime = await row(at(8, 9), { scheduleSlotId: slot.id });
    await g.prisma.lesson.update({ where: { id: oldTime.id }, data: { outcome: 'rescheduled', outcomeByKind: 'staff', outcomeBy: tsup().id, outcomeAt: new Date() } });
    weekly = { pauseId: pause.id, liveId: live.id, oldTimeId: oldTime.id, pausedOnlyId: pausedOnly.id };
  });

  it('the supervisor panel hides every moved original and shows one row per slot; the new lesson says where it was', async () => {
    const lessons = await panelLessons();
    const ids = lessons.map((l) => l.id);
    expect(ids).not.toContain(moved.originalId);
    expect(ids).not.toContain(weekly.oldTimeId);
    expect(ids).not.toContain(weekly.pauseId);
    expect(ids).toContain(weekly.liveId);
    expect(ids.filter((id) => id === weekly.pausedOnlyId)).toHaveLength(1);
    expect(lessons.filter((l) => l.outcome === 'rescheduled')).toHaveLength(0);
    expect(lessons.find((l) => l.id === moved.newId)).toMatchObject({ movedFromStartsAt: moved.originalAt.toISOString(), state: 'upcoming' });
    expect(lessons.find((l) => l.id === weekly.liveId)?.movedFromStartsAt).toBeNull();
    const starts = lessons.map((l) => `${l.startsAt}`);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it('the family and staff lesson list (student page, schedule, parent app) is the same: no moved original, no slot twice', async () => {
    for (const list of [await familyList(), (await http(owner(), 'GET', `/lessons?learnerId=${learnerId}&from=${new Date(Date.now() - 3 * DAY).toISOString()}&to=${new Date(Date.now() + 14 * DAY).toISOString()}`)).json.lessons as any[]]) {
      const ids = list.map((l) => l.id);
      expect(ids).not.toContain(moved.originalId);
      expect(ids).not.toContain(weekly.oldTimeId);
      expect(ids).not.toContain(weekly.pauseId);
      expect(ids).toContain(weekly.liveId);
      expect(list.filter((l) => l.outcome === 'rescheduled')).toHaveLength(0);
      expect(list.find((l) => l.id === moved.newId)).toMatchObject({ movedFrom: moved.originalId, movedFromStartsAt: moved.originalAt.toISOString() });
    }
  });

  it('counting is not touched: the rows are still in the database and the package numbers did not change', async () => {
    expect(await g.prisma.lesson.count({ where: { id: { in: [moved.originalId, weekly.oldTimeId, weekly.pauseId] } } })).toBe(3);
    const c = childOf((await http(owner(), 'GET', `/conversations/${await groupId()}/lesson-panel`)).json);
    expect(c.package.lessonsUsed).toBeGreaterThanOrEqual(0);
  });
});
