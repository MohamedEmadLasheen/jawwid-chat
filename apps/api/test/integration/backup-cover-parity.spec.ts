/**
 * PD-33 / PD-70 -- A COLLEAGUE BACKUP GETS THE PRIMARY'S LESSON CARDS FOR AS LONG AS THE BACKUP LIVES.
 *
 * Next to handover-substitute-parity.spec.ts, same shape, real HTTP, logged in as the backup herself:
 *   BEFORE the backup   she has no cards in the primary's family chat,
 *   DURING it           she gets exactly the cards the primary gets (the apology, teacher-apology, late-excuse and make-up cards), sees a
 *                       parent's and a teacher's apology request with canDecide, and decides them -- while a colleague's child, who is not
 *                       the primary's, stays closed to her,
 *   AFTER it ends       she has no cards and decides nothing, with nothing to switch off.
 * The parent mask and the staff-only attribution are not touched: what a parent reads names no backup and carries no covering field.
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
import { CalendarModule } from '../../src/calendar/calendar.module';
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
const PASSWORD = 'pd33-backup-spec-password-1';
const DOMAIN = 'pd33backup.qa.jawwid.test';
const SLUG = 'pd33b-';
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const g = buildGraph();

/** A request filed before the rule (2026-12-12: a parent and a teacher no longer raise an apology). Inserted directly: the API no longer files one. */
async function legacyRequest(lessonId: string, side: 'student' | 'teacher'): Promise<string> {
  const [{ id: org }] = await g.prisma.$queryRawUnsafe<Array<{ id: string }>>(`select chat.default_organization_id()::text as id`);
  const r = await g.prisma.apologyRequest.create({
    data: {
      organizationId: org, lessonId, side,
      requestedByKind: side === 'student' ? 'contact' : 'teacher', requestedBy: randomUUID(),
      reasonCode: side === 'student' ? 'travel' : 'illness',
      ...(side === 'teacher' ? { reasonNote: 'a hospital visit' } : {}),
    },
  });
  return r.id;
}
let m: SeedManifest;
let orgId: string;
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
  const json = (text ? JSON.parse(text) : {}) as { error?: { code?: string } } & Record<string, any>;
  return { status: r.status, code: json.error?.code, json };
}
const refused = (status: number) => status === 403 || status === 404;
const ok = (status: number) => status >= 200 && status < 300;

let primary: SeedManifest['supervisors'][number];
let backup: SeedManifest['backups'][number];
let colleague: SeedManifest['supervisors'][number];
let family: SeedManifest['families'][number];
let child: { id: string; name: string; supervisorId: string; teacherId: string };
let colleagueChild: { id: string; name: string; supervisorId: string; teacherId: string };
let teacher: SeedManifest['teachers'][number];

const future = (days: number) => {
  const start = Date.now() + days * DAY;
  return { startsAt: new Date(start).toISOString(), endsAt: new Date(start + 30 * MIN).toISOString() };
};
async function lessonFor(learnerId: string, when: { startsAt: string; endsAt: string }) {
  return (await addLesson(g, app.get(LessonService), m.teacherSupervisors[0].id, { learnerId, ...when })).id as string;
}
const send = (who: string, conversationId: string, body: string) =>
  http(who, 'POST', `/conversations/${conversationId}/messages`, { type: 'text', body, clientMessageId: randomUUID() });

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like '${SLUG}%'`);

  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-33 backup QA academy')`,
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

  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, TeacherFileModule, LessonModule, CalendarModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/live', 'health/ready'] });
  app.useGlobalFilters(new CommErrorFilter());
  applyInfrastructure(app);
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;

  // The primary, her PD-33 backup (the seeded colleague whose cover list names her), and a colleague whose children are not the primary's.
  primary = m.supervisors[0]!;
  backup = m.backups.find((b) => b.covers.includes(primary.id))!;
  family = m.families.find((f) => f.children.some((c) => c.supervisorId === primary.id) && f.groups.some((x) => x.supervisorId === primary.id))!;
  child = family.children.find((c) => c.supervisorId === primary.id)!;
  teacher = m.teachers.find((t) => t.id === child.teacherId)!;
  colleague = m.supervisors.find((s) => s.id !== primary.id && m.families.some((f) => f.children.some((c) => c.supervisorId === s.id)))!;
  colleagueChild = m.families.flatMap((f) => f.children).find((c) => c.supervisorId === colleague.id)!;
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

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

describe('a colleague backup, for the primary\'s cards', () => {
  let groupId: string;
  let coverId: string;
  let parentLesson: string;
  let teacherLesson: string;
  let makeupLesson: string;
  let lateLesson: string;
  const cards = async (who: string, conv: string) => {
    const r = await http(who, 'GET', `/conversations/${conv}/lesson-tickets`);
    return ((r.json.tickets ?? []) as Array<{ ticket: string; lessonId: string | null; learner: { id: string } }>)
      .map((t) => `${t.ticket}|${t.lessonId ?? t.learner.id}`).sort();
  };

  beforeAll(async () => {
    groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
    parentLesson = await lessonFor(child.id, future(10));
    teacherLesson = await lessonFor(child.id, future(11));
    makeupLesson = await lessonFor(child.id, future(12));
    const started = Date.now() - 10 * MIN;
    lateLesson = await lessonFor(child.id, { startsAt: new Date(started).toISOString(), endsAt: new Date(started + 30 * MIN).toISOString() });
    // A make-up the primary herself made owed, and the two requests the owner named, raised before any cover exists.
    expect(ok((await http(primary.subject, 'POST', `/lessons/${makeupLesson}/teacher-apology`, { reason: 'illness' })).status)).toBe(true);
    await legacyRequest(parentLesson, 'student');
    await legacyRequest(teacherLesson, 'teacher');
  });

  it('BEFORE the backup she has no cards and cannot read or decide the primary\'s requests', async () => {
    expect(await cards(backup.subject, groupId)).toEqual([]);
    const rq = await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: parentLesson, status: 'pending' } });
    expect(refused((await http(backup.subject, 'POST', `/apology-requests/${rq.id}/decide`, { decision: 'approved' })).status)).toBe(true);
    expect(refused((await http(backup.subject, 'GET', `/lessons/${parentLesson}`)).status)).toBe(true);
  });

  it('DURING it she gets exactly the cards the primary gets, the apology and teacher-apology and make-up cards among them', async () => {
    const start = await http(primary.subject, 'POST', '/org/covers', { supervisorId: primary.id, until: inHours(30), note: 'PD-33 cards' });
    expect(start.status).toBe(201);
    expect(start.json.backup.id).toBe(backup.id);
    coverId = start.json.id;
    const mine = await cards(primary.subject, groupId);
    for (const kind of ['apology', 'teacher_apology', 'book_makeup']) expect(mine.some((c) => c.startsWith(`${kind}|`))).toBe(true);
    expect(await cards(backup.subject, groupId)).toEqual(mine);
  });

  it('she reads the same lesson panel and the same requests (with canDecide) as the primary', async () => {
    const a = await http(primary.subject, 'GET', `/conversations/${groupId}/lesson-panel`);
    const b = await http(backup.subject, 'GET', `/conversations/${groupId}/lesson-panel`);
    expect(a.status).toBe(200);
    expect(b.json).toEqual(a.json);
    for (const id of [parentLesson, teacherLesson]) {
      const x = (await http(primary.subject, 'GET', `/lessons/${id}`)).json;
      const y = (await http(backup.subject, 'GET', `/lessons/${id}`)).json;
      expect(y.apologyRequest).toMatchObject({ status: 'pending', canDecide: true });
      expect([...y.acts].sort()).toEqual([...x.acts].sort());
    }
  });

  it('she approves the parent\'s request, rejects the teacher\'s and books the owed make-up', async () => {
    const pr = (await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: parentLesson, status: 'pending' } })).id;
    const tr = (await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: teacherLesson, status: 'pending' } })).id;
    expect(ok((await http(backup.subject, 'POST', `/apology-requests/${pr}/decide`, { decision: 'approved', note: 'seen' })).status)).toBe(true);
    expect(ok((await http(backup.subject, 'POST', `/apology-requests/${tr}/decide`, { decision: 'rejected', note: 'seen' })).status)).toBe(true);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: parentLesson } })).outcome).toBe('student_apology');
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: teacherLesson } })).outcome).toBeNull();
    const startsAt = new Date(Date.now() + 13 * DAY).toISOString();
    const booked = await http(backup.subject, 'POST', `/lessons/${makeupLesson}/makeup`, { startsAt });
    if (booked.status !== 201) throw new Error(`make-up refused: ${booked.status} ${JSON.stringify(booked.json)}`);
    // The excuse after the start is gone for everyone (2026-12-17): refused, and nothing is written.
    expect((await http(backup.subject, 'POST', `/lessons/${lateLesson}/late-excuse`, { reason: 'travel' })).status).toBe(409);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: lateLesson } })).outcome).toBeNull();
  });

  it('the colleague\'s own children stay closed to her, and the parent\'s view names no backup and carries no covering field', async () => {
    const other = m.families.find((f) => f.children.some((c) => c.supervisorId === colleague.id))!;
    const otherGroup = other.groups.find((x) => x.supervisorId === colleague.id)?.conversationId;
    if (otherGroup) expect(await cards(backup.subject, otherGroup)).toEqual([]);
    const colleagueLessonId = await lessonFor(colleagueChild.id, future(14));
    expect(refused((await http(backup.subject, 'POST', `/lessons/${colleagueLessonId}/apology`, { reason: 'travel' })).status)).toBe(true);
    expect(refused((await http(backup.subject, 'GET', `/lessons/${colleagueLessonId}`)).status)).toBe(true);
    const parentView = JSON.stringify((await http(family.parent.subject, 'GET', `/conversations/${groupId}/messages?limit=100`)).json);
    expect(parentView).not.toContain(backup.id);
    expect(parentView).not.toContain(backup.name);
    expect(parentView).not.toMatch(/"attribution"|"viaCover"|"underMyName"|"mine"/);
  });

  it('AFTER it ends she has no cards and decides nothing', async () => {
    expect(ok((await http(primary.subject, 'POST', `/org/covers/${coverId}/end`)).status)).toBe(true);
    expect(await cards(backup.subject, groupId)).toEqual([]);
    const lesson = await lessonFor(child.id, future(16));
    const rqId = await legacyRequest(lesson, 'student');
    expect(refused((await http(family.parent.subject, 'POST', `/lessons/${lesson}/apology`, { reasonCategory: 'travel' })).status)).toBe(true);
    const rq = { id: rqId };
    expect(refused((await http(backup.subject, 'POST', `/apology-requests/${rq.id}/decide`, { decision: 'approved' })).status)).toBe(true);
    expect(await cards(primary.subject, groupId)).not.toEqual([]);
  });
});
