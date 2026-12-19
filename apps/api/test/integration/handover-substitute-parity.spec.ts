/**
 * PD-70 / DEC-26 -- A SHIFT-HANDOVER SUBSTITUTE WORKS AS THE PRIMARY SUPERVISOR, FOR THE PRIMARY'S CLASSES, WHILE THE HANDOVER LIVES.
 *
 * Real HTTP routes on the synthetic PD-8 organization, logged in as the substitute herself. Three moments for every action:
 *   BEFORE the handover   she is refused (the negative control: each "success" below is a real change, not a default),
 *   DURING it             she does it, for the primary's children only (a colleague's child stays closed to her),
 *   AFTER it ends         she is refused again, with no job and no cache in between.
 *
 * The primary's list of what a supervisor does is the one the code gives her (LESSON_ACTS and the chat/call/directory/calendar checks):
 *   messaging parents (her family group and her private chat with the parent), messaging her teachers, a call, the student directory,
 *   the calendar, and the lesson acts: the student apology, the teacher apology and the late excuse.
 * What is deliberately NOT given to a handover substitute (owner, 2026-12-08: "read + write, never moderation, membership or approvals")
 * is asserted closed here too, so the change cannot widen it by accident.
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
const PASSWORD = 'pd70-parity-spec-password-1';
const DOMAIN = 'pd70parity.qa.jawwid.test';
const SLUG = 'pd70-';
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
let sub: SeedManifest['supervisors'][number];
let colleague: SeedManifest['supervisors'][number];
let family: SeedManifest['families'][number];
let child: { id: string; name: string; supervisorId: string; teacherId: string };
let colleagueChild: { id: string; name: string; supervisorId: string; teacherId: string };
let teacher: SeedManifest['teachers'][number];
let handoverId: string;
let primaryTeacherChat: string;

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
    `insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, '${SLUG}${orgId.slice(0, 8)}', 'PD-70 QA academy')`,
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

  // Three supervisors with children of their own: the one who hands over, the substitute, and a colleague she does NOT cover.
  const withChildren = m.supervisors.filter((s) => m.families.some((f) => f.children.some((c) => c.supervisorId === s.id)));
  [primary, sub, colleague] = withChildren as [typeof primary, typeof sub, typeof colleague];
  family = m.families.find((f) => f.children.some((c) => c.supervisorId === primary.id) && f.groups.some((x) => x.supervisorId === primary.id))!;
  child = family.children.find((c) => c.supervisorId === primary.id)!;
  teacher = m.teachers.find((t) => t.id === child.teacherId)!;
  // The primary's own private chat with her child's teacher (DEC-25): the seed only has the Teachers department's, so open hers.
  primaryTeacherChat = (await g.conversations.getOrCreateDirect(teacher.id, primary.id)).id;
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

describe('the three moments, for every supervisor action', () => {
  let apologyLesson: string;
  let teacherApologyLesson: string;
  let lateLesson: string;
  let colleagueLesson: string;
  let groupId: string;
  let directId: string;
  let teacherChatId: string;

  beforeAll(async () => {
    apologyLesson = await lessonFor(child.id, future(2));
    teacherApologyLesson = await lessonFor(child.id, future(3));
    // A lesson that has started 10 minutes ago, for the late excuse.
    const started = Date.now() - 10 * MIN;
    lateLesson = await lessonFor(child.id, { startsAt: new Date(started).toISOString(), endsAt: new Date(started + 30 * MIN).toISOString() });
    colleagueLesson = await lessonFor(colleagueChild.id, future(2));
    groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
    directId = family.directs.find((x) => x.supervisorId === primary.id)!.conversationId;
    teacherChatId = primaryTeacherChat;
  });

  it('BEFORE the handover she is refused every one of them', async () => {
    expect(refused((await http(sub.subject, 'POST', `/lessons/${apologyLesson}/apology`, { reason: 'travel' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'POST', `/lessons/${teacherApologyLesson}/teacher-apology`, { reason: 'illness' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'POST', `/lessons/${lateLesson}/late-excuse`, { reason: 'travel' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'GET', `/lessons/${apologyLesson}`)).status)).toBe(true);
    const directory = await http(sub.subject, 'GET', '/learners');
    expect(JSON.stringify(directory.json)).not.toContain(child.id);
    expect(refused((await send(sub.subject, groupId, 'before')).status)).toBe(true);
    expect(refused((await send(sub.subject, directId, 'before')).status)).toBe(true);
    expect(refused((await send(sub.subject, teacherChatId, 'before')).status)).toBe(true);
    expect(refused((await http(sub.subject, 'POST', '/calls', { conversationId: groupId })).status)).toBe(true);
  });

  it('DURING the handover she does each one, for the primary\'s child', async () => {
    const start = await http(m.operationsManager.subject, 'POST', '/org/shift-handovers', {
      primaryStaffId: primary.id, substituteStaffId: sub.id, reason: 'PD-70 parity',
    });
    expect(start.status).toBe(201);
    handoverId = start.json.handover?.id ?? start.json.id;
    expect(handoverId).toBeTruthy();

    // Owner, 2026-12-12: the apology is raised by supervision only -- and the substitute sees EXACTLY what the principal sees on
    // the same lesson: the same acts (the apology, the teacher's apology, the late excuse) and the same apology outlook.
    const open = await lessonFor(child.id, future(4));
    const asPrimary = (await http(primary.subject, 'GET', `/lessons/${open}`)).json;
    const asSub = (await http(sub.subject, 'GET', `/lessons/${open}`)).json;
    expect(asSub.acts).toEqual(asPrimary.acts);
    expect(asSub.acts).toEqual(expect.arrayContaining(['apology', 'teacher_apology']));
    expect(asSub.apologyOutlook).toEqual(asPrimary.apologyOutlook);
    expect(asSub.apologyOutlook).toBeDefined();

    // The lesson acts: the apology is the one the owner named.
    expect(ok((await http(sub.subject, 'GET', `/lessons/${apologyLesson}`)).status)).toBe(true);
    const apology = await http(sub.subject, 'POST', `/lessons/${apologyLesson}/apology`, { reason: 'travel' });
    expect(apology.status).toBeLessThan(300);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: apologyLesson } })).outcome).toBe('student_apology');
    const teacherApology = await http(sub.subject, 'POST', `/lessons/${teacherApologyLesson}/teacher-apology`, { reason: 'illness' });
    expect(teacherApology.status).toBeLessThan(300);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: teacherApologyLesson } })).outcome).toBe('teacher_apology');
    // The excuse after the start is gone for everyone (2026-12-17): the substitute is told the lesson is not open to it, and nothing is written.
    const late = await http(sub.subject, 'POST', `/lessons/${lateLesson}/late-excuse`, { reason: 'travel' });
    expect(late.status).toBe(409);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: lateLesson } })).outcome).toBeNull();

    // The student directory carries the primary's child, and the calendar answers.
    expect(JSON.stringify((await http(sub.subject, 'GET', '/learners')).json)).toContain(child.id);
    const day = (d: number) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
    const calendar = await http(sub.subject, 'GET', `/calendar?from=${day(-1)}&to=${day(8)}`);
    expect(ok(calendar.status)).toBe(true);
    expect(JSON.stringify(calendar.json)).toContain(child.id);

    // Messaging: the parent's group, the parent's private chat, her teacher's private chat, and a call.
    expect(ok((await send(sub.subject, groupId, 'from the substitute, group')).status)).toBe(true);
    expect(ok((await send(sub.subject, directId, 'from the substitute, private')).status)).toBe(true);
    expect(ok((await send(sub.subject, teacherChatId, 'from the substitute, teacher')).status)).toBe(true);
    expect(ok((await http(sub.subject, 'POST', '/calls', { conversationId: groupId })).status)).toBe(true);
  });

  it('DURING it she is still closed out of a colleague\'s child (only the classes she covers)', async () => {
    expect(refused((await http(sub.subject, 'POST', `/lessons/${colleagueLesson}/apology`, { reason: 'travel' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'GET', `/lessons/${colleagueLesson}`)).status)).toBe(true);
    expect(JSON.stringify((await http(sub.subject, 'GET', '/learners')).json)).not.toContain(colleagueChild.id);
  });

  it('DURING it what a handover never gave stays closed (moderation, approvals, membership: the 2026-12-08 rule)', async () => {
    const own = await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId, authorId: primary.id }, orderBy: { createdAt: 'desc' } }).catch(() => null);
    if (own) {
      expect(refused((await http(sub.subject, 'DELETE', `/conversations/${groupId}/messages/${own.id}`)).status)).toBe(true);
    }
    expect(refused((await http(sub.subject, 'POST', `/conversations/${groupId}/members`, {
      action: 'add', actorId: colleague.id, actorKind: 'staff', memberRole: 'admin', reason: 'parity spec',
    })).status)).toBe(true);
  });

  it('AFTER it ends every one of them drops back by itself', async () => {
    const end = await http(primary.subject, 'POST', `/org/shift-handovers/${handoverId}/end`);
    expect(end.status).toBeLessThan(300);
    const later = await lessonFor(child.id, future(5));
    expect(refused((await http(sub.subject, 'POST', `/lessons/${later}/apology`, { reason: 'travel' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'GET', `/lessons/${later}`)).status)).toBe(true);
    expect(JSON.stringify((await http(sub.subject, 'GET', '/learners')).json)).not.toContain(child.id);
    expect(refused((await send(sub.subject, groupId, 'after')).status)).toBe(true);
    expect(refused((await send(sub.subject, directId, 'after')).status)).toBe(true);
    expect(refused((await send(sub.subject, teacherChatId, 'after')).status)).toBe(true);
    expect(refused((await http(sub.subject, 'POST', '/calls', { conversationId: groupId })).status)).toBe(true);
    // The primary herself never lost any of it.
    expect(ok((await http(primary.subject, 'GET', `/lessons/${later}`)).status)).toBe(true);
  });
});

/**
 * PD-70 parity, second pass -- THE CARDS AND THE DECISIONS. The first describe proves the acts one by one; this one proves what the owner
 * opened on production: the substitute's own chat shows the SAME lesson cards (apology, teacher apology, late excuse, make-up, report) the
 * primary's does, she sees and DECIDES the apology requests a parent or a teacher raised, books the make-up, reads the same lesson panel,
 * and everything closes again the moment the handover ends. The primary and the substitute are compared on the same conversation, item by item.
 */
describe('the substitute sees the primary\'s cards and decides the requests', () => {
  let groupId: string;
  let hid: string;
  let parentLesson: string;
  let teacherLesson: string;
  let makeupLesson: string;
  let reportLesson: string;
  const cards = async (who: string, conv: string) =>
    ((await http(who, 'GET', `/conversations/${conv}/lesson-tickets`)).json.tickets as Array<{ ticket: string; lessonId: string | null; learner: { id: string } }>)
      .map((t) => `${t.ticket}|${t.lessonId ?? t.learner.id}`).sort();

  beforeAll(async () => {
    groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
    parentLesson = await lessonFor(child.id, future(10));
    teacherLesson = await lessonFor(child.id, future(11));
    makeupLesson = await lessonFor(child.id, future(12));
    const ended = Date.now() - 90 * MIN;
    reportLesson = await lessonFor(child.id, { startsAt: new Date(ended).toISOString(), endsAt: new Date(ended + 30 * MIN).toISOString() });
    // A make-up the primary herself made owed (a teacher apology), before anything is handed over.
    expect(ok((await http(primary.subject, 'POST', `/lessons/${makeupLesson}/teacher-apology`, { reason: 'illness' })).status)).toBe(true);
    // The two requests the owner named: the parent's (student side) and the teacher's. They only ask; nothing counts until a decision.
    await legacyRequest(parentLesson, 'student');
    await legacyRequest(teacherLesson, 'teacher');
  });

  it('BEFORE the handover her chat list of cards is empty and she decides nothing', async () => {
    expect(refused((await http(sub.subject, 'GET', `/conversations/${groupId}/lesson-tickets`)).status) || (await cards(sub.subject, groupId)).length === 0).toBe(true);
  });

  it('DURING it she gets exactly the cards the primary gets in the same chat', async () => {
    const start = await http(m.operationsManager.subject, 'POST', '/org/shift-handovers', { primaryStaffId: primary.id, substituteStaffId: sub.id, reason: 'PD-70 cards' });
    expect(start.status).toBe(201);
    hid = start.json.handover?.id ?? start.json.id;
    const mine = await cards(primary.subject, groupId);
    expect(mine.some((c) => c.startsWith('book_makeup|'))).toBe(true);
    expect(mine.some((c) => c.startsWith('apology|'))).toBe(true);
    expect(mine.some((c) => c.startsWith('teacher_apology|'))).toBe(true);
    expect(await cards(sub.subject, groupId)).toEqual(mine);
  });

  it('she reads the same lesson panel as the primary', async () => {
    const a = await http(primary.subject, 'GET', `/conversations/${groupId}/lesson-panel`);
    const b = await http(sub.subject, 'GET', `/conversations/${groupId}/lesson-panel`);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.json).toEqual(a.json);
  });

  it('she sees the parent\'s and the teacher\'s requests on the lessons, with canDecide, as the primary does', async () => {
    for (const id of [parentLesson, teacherLesson]) {
      const a = (await http(primary.subject, 'GET', `/lessons/${id}`)).json;
      const b = (await http(sub.subject, 'GET', `/lessons/${id}`)).json;
      expect(a.apologyRequest).toMatchObject({ status: 'pending', canDecide: true });
      expect(b.apologyRequest).toMatchObject({ status: 'pending', canDecide: true });
      expect([...b.acts].sort()).toEqual([...a.acts].sort());
    }
  });

  it('she approves the parent\'s request and rejects the teacher\'s: the lesson changes only on approval', async () => {
    const pr = (await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: parentLesson, status: 'pending' } })).id;
    const tr = (await g.prisma.apologyRequest.findFirstOrThrow({ where: { lessonId: teacherLesson, status: 'pending' } })).id;
    expect(ok((await http(sub.subject, 'POST', `/apology-requests/${pr}/decide`, { decision: 'approved', note: 'seen' })).status)).toBe(true);
    expect(ok((await http(sub.subject, 'POST', `/apology-requests/${tr}/decide`, { decision: 'rejected', note: 'seen' })).status)).toBe(true);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: parentLesson } })).outcome).toBe('student_apology');
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: teacherLesson } })).outcome).toBeNull();
    const decided = await g.prisma.apologyRequest.findMany({ where: { id: { in: [pr, tr] } } });
    expect(decided.every((r) => r.decidedBy === sub.id)).toBe(true);
  });

  it('she books the make-up that is owed, reports the lesson that ended, and a colleague\'s child stays closed', async () => {
    const slots = await http(sub.subject, 'GET', `/lessons/${makeupLesson}/makeup-slots`);
    expect(ok(slots.status)).toBe(true);
    const startsAt = new Date(Date.now() + 13 * DAY).toISOString();
    const booked = await http(sub.subject, 'POST', `/lessons/${makeupLesson}/makeup`, { startsAt });
    if (booked.status !== 201) throw new Error(`make-up refused: ${booked.status} ${JSON.stringify(booked.json)}`);
    expect((await g.prisma.lesson.findFirst({ where: { makeupFor: makeupLesson } }))?.startsAt.toISOString()).toBe(startsAt);
    // A report is the teacher's own words: the primary may not write one and neither may the substitute (the same answer, not a gap).
    const body = { covered: 'Al-Fatiha', rating: 5 };
    const primaryReport = await http(primary.subject, 'POST', `/lessons/${reportLesson}/report`, body);
    expect(refused(primaryReport.status)).toBe(true);
    expect((await http(sub.subject, 'POST', `/lessons/${reportLesson}/report`, body)).status).toBe(primaryReport.status);
    // The mask holds: what the parent reads in the group names no substitute, and carries no covering field.
    const parentView = JSON.stringify((await http(family.parent.subject, 'GET', `/conversations/${groupId}/messages?limit=100`)).json);
    expect(parentView).not.toContain(sub.id);
    expect(parentView).not.toContain(sub.name);
    expect(parentView).not.toMatch(/"attribution"|"viaCover"|"underMyName"|"mine"/);
    const other = family.groups.find((x) => x.supervisorId === colleague.id)?.conversationId;
    if (other) expect(await cards(sub.subject, other)).toEqual([]);
  });

  it('AFTER it ends she has no cards and decides nothing, with nothing to switch off', async () => {
    expect(ok((await http(primary.subject, 'POST', `/org/shift-handovers/${hid}/end`)).status)).toBe(true);
    const r = await http(sub.subject, 'GET', `/conversations/${groupId}/lesson-tickets`);
    expect(refused(r.status) || (r.json.tickets ?? []).length === 0).toBe(true);
    const lesson = await lessonFor(child.id, future(14));
    const rq = { id: await legacyRequest(lesson, 'student') };
    expect(refused((await http(family.parent.subject, 'POST', `/lessons/${lesson}/apology`, { reasonCategory: 'travel' })).status)).toBe(true);
    expect(refused((await http(sub.subject, 'POST', `/apology-requests/${rq.id}/decide`, { decision: 'approved' })).status)).toBe(true);
  });
});

/**
 * DEC-26 -- STAFF-SIDE ATTRIBUTION. The super admin, the operations manager and every supervisor see, on each message, whether the primary
 * or a colleague covering for her wrote it, and each supervisor sees which messages are hers. Staff only: nothing a parent, a student or
 * the teacher can read carries the field, and a parent's answer carries only the primary.
 */
describe('staff-side attribution (DEC-26)', () => {
  let groupId: string;
  let directId: string;
  let covered: string; // the message the substitute wrote in the group
  let own: string; // the message the primary wrote herself
  let handover: string;

  type Row = { id: string; authorId: string; authorDisplayName: string | null; attribution?: any; sentBy?: any };
  const thread = async (who: string, conversationId: string) =>
    ((await http(who, 'GET', `/conversations/${conversationId}/messages?limit=50`)).json.messages ?? []) as Row[];
  const by = (rows: Row[], id: string) => rows.find((r) => r.id === id)!;

  beforeAll(async () => {
    groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
    directId = family.directs.find((x) => x.supervisorId === primary.id)!.conversationId;
    const start = await http(m.operationsManager.subject, 'POST', '/org/shift-handovers', { primaryStaffId: primary.id, substituteStaffId: sub.id, reason: 'DEC-26' });
    handover = start.json.handover?.id ?? start.json.id;
    covered = (await send(sub.subject, groupId, 'written by the substitute')).json.id;
    own = (await send(primary.subject, groupId, 'written by the primary herself')).json.id;
  });
  afterAll(async () => { await http(primary.subject, 'POST', `/org/shift-handovers/${handover}/end`); });

  it('the primary, the operations manager and the super admin see the substitute\'s message as covered, and the primary\'s as her own', async () => {
    for (const who of [primary.subject, m.operationsManager.subject, m.superAdmin.subject]) {
      const rows = await thread(who, groupId);
      expect(by(rows, covered).attribution).toMatchObject({ sender: { id: sub.id }, shownAs: { id: primary.id }, viaCover: true });
      expect(by(rows, own).attribution).toMatchObject({ sender: { id: primary.id }, shownAs: null, viaCover: false });
    }
  });

  it('each supervisor sees which messages are hers: the primary\'s own are "mine", the ones written under her name are "under my name"', async () => {
    const asPrimary = await thread(primary.subject, groupId);
    expect(by(asPrimary, own).attribution).toMatchObject({ mine: true, underMyName: false });
    expect(by(asPrimary, covered).attribution).toMatchObject({ mine: false, underMyName: true });
    const asSub = await thread(sub.subject, groupId);
    expect(by(asSub, covered).attribution).toMatchObject({ mine: true, viaCover: true, shownAs: { id: primary.id } });
    expect(by(asSub, own).attribution).toMatchObject({ mine: false, underMyName: false });
  });

  it('the chat list preview says the same to staff, and to nobody else', async () => {
    const latest = (await send(sub.subject, groupId, 'the substitute writes last')).json.id;
    const rowOf = async (who: string) => {
      const list = await http(who, 'GET', '/conversations');
      return (list.json.conversations ?? list.json).find((c: any) => c.id === groupId);
    };
    expect(latest).toBeTruthy();
    expect((await rowOf(primary.subject)).lastMessage.attribution).toMatchObject({ senderId: sub.id, shownAsId: primary.id, mine: false, underMyName: true });
    expect((await rowOf(sub.subject)).lastMessage.attribution).toMatchObject({ senderId: sub.id, shownAsId: primary.id, mine: true });
    expect((await rowOf(family.parent.subject)).lastMessage).not.toHaveProperty('attribution');
  });

  it('a parent never sees the field, the substitute, or any covering word: the answer names the primary only', async () => {
    const rows = await thread(family.parent.subject, groupId);
    expect(by(rows, covered).authorId).toBe(primary.id);
    for (const r of rows) {
      expect(r).not.toHaveProperty('attribution');
      expect(r.sentBy ?? null).toBeNull();
    }
    const raw = JSON.stringify([rows, (await http(family.parent.subject, 'GET', '/conversations')).json]);
    expect(raw).not.toContain(sub.id);
    expect(raw).not.toContain('"attribution"');
    expect(raw).not.toMatch(/viaCover|underMyName|shownAs/);
  });

  it('the teacher of the chat keeps sentBy (DEC-22) but gets no attribution field', async () => {
    const rows = await thread(teacher.subject, groupId);
    if (rows.length) for (const r of rows) expect(r).not.toHaveProperty('attribution');
  });
});

/**
 * DEC-26 -- ANY NEW MESSAGE LIFTS ITS CHAT TO THE TOP OF THE LIST, in groups, private chats and teacher chats, for every role, and the
 * order is the server's: it survives a refresh and a fresh login because it is stored (chat.conversation.last_activity_at), not computed
 * by the screen. The clients (Admin Web, Flutter) sort by that same time; their own tests prove the sort.
 */
describe('the chat list order (DEC-26)', () => {
  let groupId: string;
  let directId: string;
  let teacherChatId: string;

  const order = async (who: string) => {
    const list = await http(who, 'GET', '/conversations');
    return ((list.json.conversations ?? list.json) as Array<{ id: string }>).map((c) => c.id);
  };
  const firstOf = async (who: string) => (await order(who))[0];
  const tick = () => new Promise((r) => setTimeout(r, 15));

  beforeAll(async () => {
    groupId = family.groups.find((x) => x.supervisorId === primary.id)!.conversationId;
    directId = family.directs.find((x) => x.supervisorId === primary.id)!.conversationId;
    teacherChatId = primaryTeacherChat;
  });

  it('a new message in the private chat puts it first for the parent and the supervisor; the next one in the group puts the group first', async () => {
    expect((await send(family.parent.subject, directId, 'private one')).status).toBeLessThan(300);
    await tick();
    expect(await firstOf(family.parent.subject)).toBe(directId);
    expect(await firstOf(primary.subject)).toBe(directId);

    expect((await send(primary.subject, groupId, 'group one')).status).toBeLessThan(300);
    await tick();
    expect(await firstOf(family.parent.subject)).toBe(groupId);
    expect(await firstOf(primary.subject)).toBe(groupId);
    expect(await firstOf(teacher.subject)).toBe(groupId);

    expect((await send(family.parent.subject, directId, 'private two')).status).toBeLessThan(300);
    await tick();
    expect(await firstOf(family.parent.subject)).toBe(directId);
    expect(await firstOf(primary.subject)).toBe(directId);
  });

  it('a new message in the supervisor-teacher chat leads for both of them', async () => {
    expect((await send(teacher.subject, teacherChatId, 'a question for the supervisor')).status).toBeLessThan(300);
    await tick();
    expect(await firstOf(teacher.subject)).toBe(teacherChatId);
    expect(await firstOf(primary.subject)).toBe(teacherChatId);
  });

  it('the super admin and the operations manager see it too, and a re-login gives the very same order', async () => {
    for (const who of [m.superAdmin.subject, m.operationsManager.subject, primary.subject, teacher.subject, family.parent.subject]) {
      const before = await order(who);
      tokens.delete(who); // a fresh login
      const after = await order(who);
      expect(after).toEqual(before);
    }
    expect(await firstOf(primary.subject)).toBe(teacherChatId);
  });

  it('a covering substitute\'s message lifts the chat for the family as well, exactly like the primary\'s', async () => {
    const start = await http(m.operationsManager.subject, 'POST', '/org/shift-handovers', { primaryStaffId: primary.id, substituteStaffId: sub.id, reason: 'order' });
    const id = start.json.handover?.id ?? start.json.id;
    expect((await send(sub.subject, groupId, 'from the substitute')).status).toBeLessThan(300);
    await tick();
    expect(await firstOf(family.parent.subject)).toBe(groupId);
    expect(await firstOf(primary.subject)).toBe(groupId);
    await http(primary.subject, 'POST', `/org/shift-handovers/${id}/end`);
  });
});
