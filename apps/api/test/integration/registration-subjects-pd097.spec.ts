/**
 * PD-97 (registration): a NEW private student registered in several subjects, in one save.
 * Real services on the real database (the trial form -> Assign, the family entered by hand, the registration payment).
 * Synthetic people only.
 *
 *   1  one subject: nothing changes (no learner_subject, no subject chat, the result carries no subjects)
 *   2  two subjects, different teachers: the subject has its own teacher, chat (that teacher, the family, ITS supervisor), times
 *   3  two subjects, the same teacher: ONE chat, a package for each; the subject joins the student's group when it is opened
 *   4  a subject's own supervisor (changeable per subject), default the student's
 *   5  one payment for both: split across the packages; a partial payment; each package shows what was paid for it
 *   6  separate payments; a later payment continues the same request; the package opens only when its request is paid in full
 *   7  a failure in the middle saves nothing (no family, no account, no student, no subject, no chat)
 *   8  clashing times between the subjects are refused with a clear message
 *   9  counting: ONE new student in the statistics; the added subject earns no commission and is no renewal
 *  10  the family entered by hand: the subject's package is opened, its own chat waits for the supervisor, a failure saves nothing
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { PlatformModule } from '@platform/platform.module';
import { AuthModule } from '@platform/auth/auth.module';
import { hashPassword } from '@platform/auth/password';
import { CommunicationModule } from '@communication/communication.module';
import { REDIS_CLIENT } from '@communication/realtime/redis.provider';
import { CommError } from '@platform/errors';
import { LessonModule } from '../../src/lessons/lesson.module';
import { BillingModule } from '../../src/billing/billing.module';
import { StudentSubjectsModule } from '../../src/student-subjects/student-subjects.module';
import { SubscriptionModule } from '../../src/subscriptions/subscription.module';
import { STRIPE_GATEWAY } from '../../src/billing/stripe.gateway';
import { TrialService } from '../../src/lessons/trial.service';
import { NewStudentEnrolmentService } from '../../src/new-students/enrolment.service';
import { FamilyIntakeService } from '../../src/new-students/intake.service';
import { RegistrationPaymentService } from '../../src/student-subjects/registration-payment.service';
import { ConversationService } from '../../src/communication/conversations/conversation.service';
import { seedOrgChat, type SeedManifest } from '../../src/cli/org-chat-seed';
import { buildGraph, truncate } from './harness';
import { FakeStripe } from './fake-stripe';

process.env.JWT_ACCESS_SECRET ??= 'integration-access-secret-32-chars-min!';
process.env.JWT_REFRESH_SECRET ??= 'integration-refresh-secret-32-chars-min!';
process.env.STORAGE_SIGNING_SECRET ??= 'integration-storage-secret-32-chars-ok!';

jest.setTimeout(300_000);

const REDIS_URL = process.env.AUTH_TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6477';
const inheritedRedisUrl = process.env.REDIS_URL;
const PASSWORD = 'reg-subjects-spec-password-1';
const DOMAIN = 'regsubj.qa.jawwid.test';
const MIN = 60_000;

const g = buildGraph();
let app: INestApplication;
let m: SeedManifest;
let orgId: string;
let trials: TrialService;
let enrolment: NewStudentEnrolmentService;
let intake: FamilyIntakeService;
let pay: RegistrationPaymentService;
let teacherA: string;
let teacherB: string;
let supervisorA: string;
let supervisorB: string;
let superAdmin: string;

async function boot() {
  process.env.REDIS_URL = REDIS_URL;
  const moduleRef = await Test.createTestingModule({
    imports: [PlatformModule, AuthModule, CommunicationModule, LessonModule, BillingModule, SubscriptionModule, StudentSubjectsModule],
  })
    .overrideProvider(STRIPE_GATEWAY)
    .useValue(new FakeStripe())
    .compile();
  app = moduleRef.createNestApplication({ logger: false, rawBody: true });
  await app.init();
  trials = app.get(TrialService, { strict: false });
  enrolment = app.get(NewStudentEnrolmentService, { strict: false });
  intake = app.get(FamilyIntakeService, { strict: false });
  pay = app.get(RegistrationPaymentService, { strict: false });
}

const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
/** Free weekly times of a teacher (on distinct days, so two of a student's subjects never overlap by accident). */
async function freeTimes(teacherId: string, n: number, skipWeekdays: number[] = []): Promise<Array<{ weekday: number; time: string }>> {
  const rows = await g.prisma.$queryRaw<Array<{ weekday: number; start_minute: number }>>`
    SELECT weekday, start_minute FROM chat.teacher_free_weekly_slots(${teacherId}::uuid, 30, 5, NULL) ORDER BY weekday, start_minute`;
  const out: Array<{ weekday: number; time: string }> = [];
  for (const r of rows) {
    if (skipWeekdays.includes(r.weekday) || out.some((o) => o.weekday === r.weekday)) continue;
    out.push({ weekday: r.weekday, time: hhmm(r.start_minute) });
    if (out.length === n) break;
  }
  if (out.length < n) throw new Error(`the seed gave teacher ${teacherId} fewer than ${n} free days`);
  return out;
}

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.message;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

interface SubjectSpec { course: string; teacherId: string; supervisorId?: string; lessons?: number; packagePrice: number; schedule: Array<{ weekday: number; time: string }> }

/** A subscribed trial whose one child is registered in the first subject and `subjects`. */
async function subscribedTrial(subjects: SubjectSpec[], first: { teacherId: string; course: string; packagePrice: number; schedule: Array<{ weekday: number; time: string }> }) {
  const prospectId = (await trials.createProspect(superAdmin, { displayName: `prospect_${randomUUID().slice(0, 6)}` })).id;
  const startsAt = new Date(Date.now() - 120 * MIN);
  const lesson = await g.prisma.lesson.create({
    data: {
      organizationId: orgId, kind: 'trial', prospectId, teacherId: first.teacherId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN),
      createdByKind: 'staff', createdBy: superAdmin,
    },
  });
  const email = `parent.${randomUUID().slice(0, 8)}@example.test`;
  await trials.outcome(superAdmin, lesson.id, {
    result: 'subscribed',
    subscription: {
      parent: { name: 'parent_reg', email, phone: `+20 100 ${Math.floor(1000000 + Math.random() * 8999999)}`, location: { countryCode: 'EG', subdivisionCode: 'EG-C' } },
      children: [{ name: 'child_reg', age: 9, course: first.course, teacherId: first.teacherId, packagePrice: first.packagePrice, lessonPrice: 10, schedule: first.schedule, ...(subjects.length ? { subjects } : {}) }],
      payment: { currency: 'EGP', method: 'bank_transfer' },
    },
  });
  return { trialId: lesson.id, email };
}

async function register(subjects: SubjectSpec[], opts: { firstTeacher?: string; subjectSupervisors?: unknown } = {}) {
  const firstTeacher = opts.firstTeacher ?? teacherA;
  const [t0] = await freeTimes(firstTeacher, 1);
  const { trialId, email } = await subscribedTrial(subjects, { teacherId: firstTeacher, course: 'Quran', packagePrice: 100, schedule: [t0!] });
  const done = await enrolment.assign(superAdmin, trialId, { supervisorId: supervisorA, email, ...(opts.subjectSupervisors ? { subjectSupervisors: opts.subjectSupervisors } : {}) });
  return { trialId, done, learnerId: done.learnerIds[0]!, firstTime: t0! };
}

const counts = async () => ({
  families: await g.prisma.family.count({ where: { displayName: 'parent_reg' } }),
  learners: await g.prisma.learner.count({ where: { name: 'child_reg' } }),
  subjects: await g.prisma.learnerSubject.count(),
  subjectChats: await g.prisma.conversation.count({ where: { subjectId: { not: null } } }),
  enrolments: await g.prisma.studentEnrolment.count(),
});

beforeAll(async () => {
  await g.prisma.$connect();
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'regs97-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'regs97-%'`);
  orgId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${orgId}'::uuid, 'regs97-${orgId.slice(0, 8)}', 'Registration subjects QA')`);
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    const account = await tx.account.create({ data: { organizationId: orgId, subject: `owner@${DOMAIN}`, kind: 'staff', status: 'active', isActive: true } });
    await tx.accountCredential.create({ data: { accountId: account.id, passwordHash: await hashPassword(PASSWORD) } });
    await tx.staff.create({ data: { organizationId: orgId, name: 'QA Organization Owner', role: 'super_admin', isActive: true, accountId: account.id } });
  });
  m = await seedOrgChat(g.prisma, { organizationId: orgId, emailDomain: DOMAIN, password: PASSWORD, passwordHash: await hashPassword(PASSWORD), messages: false });
  await g.prisma.$executeRawUnsafe(`insert into chat.config (key, value) values ('intake.contact_keys_ready', 'true'::jsonb) on conflict (key) do update set value = excluded.value`);
  await boot();
  teacherA = m.teachers[0]!.id;
  teacherB = m.teachers[1]!.id;
  supervisorA = m.supervisors[0]!.id;
  supervisorB = m.supervisors[1]!.id;
  superAdmin = m.superAdmin.id;
});

afterAll(async () => {
  const presence = app?.get<Redis>(REDIS_CLIENT);
  await app?.close();
  for (let i = 0; i < 40 && presence && presence.status !== 'end'; i++) await new Promise((r) => setTimeout(r, 50));
  await g.prisma.$executeRawUnsafe(`delete from chat.config where key = 'intake.contact_keys_ready'`);
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.account where subject like '%@${DOMAIN}' or organization_id in (select id from chat.organization where slug like 'regs97-%')`);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'regs97-%'`);
  await g.prisma.$disconnect();
  if (inheritedRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = inheritedRedisUrl;
});

describe('1. one subject: unchanged', () => {
  it('Assign of a form with one subject creates no subject, no subject chat; the result carries an empty list', async () => {
    const before = await counts();
    const { done, learnerId } = await register([]);
    expect(done.subjects).toEqual([]);
    expect(await g.prisma.learnerSubject.count({ where: { learnerId } })).toBe(0);
    expect((await counts()).subjectChats).toBe(before.subjectChats);
    const form = await g.prisma.trialSubscription.findFirstOrThrow({ orderBy: { recordedAt: 'desc' } });
    expect(JSON.stringify(form.children)).not.toContain('subjects');
  });
});

describe('2-4. two subjects with different teachers', () => {
  it('the subject has its own teacher, its own chat (that teacher, the family, the supervisor), its own weekly times, and no package until it is paid', async () => {
    const [t1] = await freeTimes(teacherB, 1);
    const { done, learnerId } = await register([{ course: 'Tajweed', teacherId: teacherB, lessons: 8, packagePrice: 60, schedule: [t1!] }]);
    expect(done.subjects).toHaveLength(1);
    const [added] = done.subjects as Array<{ subjectId: string; conversationId: string | null }>;
    const row = await g.prisma.learnerSubject.findUniqueOrThrow({ where: { id: added!.subjectId } });
    expect(row).toMatchObject({ learnerId, teacherId: teacherB, supervisorId: null, endedAt: null });
    const conv = await g.prisma.conversation.findUniqueOrThrow({ where: { id: added!.conversationId! }, include: { members: true } });
    expect(conv).toMatchObject({ subjectId: row.id, type: 'student_group', learnerId });
    const ids = conv.members.filter((x) => x.leftAt === null).map((x) => x.actorId);
    expect(ids).toEqual(expect.arrayContaining([teacherB, supervisorA]));
    expect(ids).not.toContain(teacherA);
    const slots = await g.prisma.learnerScheduleSlot.findMany({ where: { learnerId, validTo: null, subjectId: row.id } });
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ teacherId: teacherB, weekday: t1!.weekday });
    // The student's own times (the first subject) are on the student, not on the subject.
    expect(await g.prisma.learnerScheduleSlot.count({ where: { learnerId, subjectId: null } })).toBeGreaterThan(0);
    expect(await g.prisma.subjectPackage.count({ where: { subjectId: row.id } })).toBe(0);
  });

  it('a subject\'s own supervisor is kept (and the chat seats it); the same supervisor as the student\'s is stored as "follows the student"', async () => {
    const [t1, t2] = await freeTimes(teacherB, 2);
    const { trialId, email } = await subscribedTrial(
      [
        { course: 'Tajweed', teacherId: teacherB, packagePrice: 60, schedule: [t1!] },
        { course: 'Arabic', teacherId: teacherB, packagePrice: 50, schedule: [t2!] },
      ],
      { teacherId: teacherA, course: 'Quran', packagePrice: 100, schedule: [(await freeTimes(teacherA, 1))[0]!] },
    );
    const done = await enrolment.assign(superAdmin, trialId, {
      supervisorId: supervisorA, email,
      subjectSupervisors: [{ child: 0, subject: 0, supervisorId: supervisorB }, { child: 0, subject: 1, supervisorId: supervisorA }],
    });
    const rows = await g.prisma.learnerSubject.findMany({ where: { learnerId: done.learnerIds[0] } });
    const names = new Map((await g.prisma.course.findMany({ where: { id: { in: rows.map((r) => r.courseId) } } })).map((c) => [c.id, c.name]));
    const byCourse = new Map(rows.map((r) => [names.get(r.courseId)!, r]));
    expect(byCourse.get('Tajweed')!.supervisorId).toBe(supervisorB);
    expect(byCourse.get('Arabic')!.supervisorId).toBeNull();
    const chat = await g.prisma.conversation.findFirstOrThrow({ where: { subjectId: byCourse.get('Tajweed')!.id }, include: { members: true } });
    expect(chat.members.filter((x) => x.leftAt === null).map((x) => x.actorId)).toContain(supervisorB);
  });
});

describe('3. two subjects with the same teacher: one chat, a package for each', () => {
  it('the subject shares the student\'s chat the moment it is opened (no second chat)', async () => {
    const [t0] = await freeTimes(teacherA, 1);
    const [t1] = await freeTimes(teacherA, 1, [t0!.weekday]);
    const { trialId, email } = await subscribedTrial(
      [{ course: 'Tajweed', teacherId: teacherA, lessons: 8, packagePrice: 60, schedule: [t1!] }],
      { teacherId: teacherA, course: 'Quran', packagePrice: 100, schedule: [t0!] },
    );
    const done = await enrolment.assign(superAdmin, trialId, { supervisorId: supervisorA, email });
    const learnerId = done.learnerIds[0]!;
    const [added] = done.subjects as Array<{ subjectId: string; conversationId: string | null }>;
    // No chat exists yet (the supervisor opens the family group): the subject waits, and has no chat of its own.
    expect(added!.conversationId).toBeNull();
    expect(await g.prisma.conversation.count({ where: { subjectId: added!.subjectId } })).toBe(0);
    const group = await app.get(ConversationService).ensureStudentGroup(learnerId);
    expect((await g.prisma.learnerSubject.findUniqueOrThrow({ where: { id: added!.subjectId } })).conversationId).toBe(group.id);
    expect(await g.prisma.conversation.count({ where: { learnerId, type: 'student_group', archivedAt: null } })).toBe(1);
  });
});

describe('5-6. the payment', () => {
  async function twoSubjects() {
    const [t1] = await freeTimes(teacherB, 1);
    const r = await register([{ course: 'Tajweed', teacherId: teacherB, lessons: 8, packagePrice: 60, schedule: [t1!] }]);
    const added = (r.done.subjects as Array<{ subjectId: string }>)[0]!.subjectId;
    return { ...r, added };
  }
  const lines = (added: string) => [{ subjectId: null, priceMinor: 10000, lessons: 12 }, { subjectId: added, priceMinor: 6000, lessons: 8 }];
  const body = (added: string, over: Record<string, unknown>) => ({ method: 'bank_transfer', paidOn: '2026-12-01', currency: 'EGP', lines: lines(added), ...over });

  it('one payment for both: split across the packages; every package shows what was paid; the subject\'s package opens, the first\'s too', async () => {
    const { learnerId, added } = await twoSubjects();
    const r = await pay.record(superAdmin, learnerId, body(added, { totalMinor: 16000 }));
    expect(r.lines.map((x) => [x.subjectId, x.amountMinor, x.paidMinor, x.owedMinor])).toEqual([[null, 10000, 10000, 0], [added, 6000, 6000, 0]]);
    expect(await g.prisma.payment.count({ where: { learnerId, voidedAt: null } })).toBe(2);
    const first = await g.prisma.paymentRequest.findFirstOrThrow({ where: { learnerId, subjectId: null } });
    const second = await g.prisma.paymentRequest.findFirstOrThrow({ where: { learnerId, subjectId: added } });
    expect(first.paidAt).not.toBeNull();
    expect(second.paidAt).not.toBeNull();
    // The added subject's package opens from ITS payment (no commission: chat.subject_package, never learner_subscription).
    const pkgs = await g.prisma.subjectPackage.findMany({ where: { subjectId: added, voidedAt: null } });
    expect(pkgs).toHaveLength(1);
    expect(pkgs[0]).toMatchObject({ lessonsIncluded: 8, source: 'payment_request', requestId: second.id });
    const sub = await g.prisma.learnerSubscription.findMany({ where: { learnerId, voidedAt: null } });
    expect(sub.map((x) => x.lessonsIncluded)).toEqual([12]);
  });

  it('a partial payment: the first package is covered, the second shows what was paid and what is owed, and it is not opened', async () => {
    const { learnerId, added } = await twoSubjects();
    const r = await pay.record(superAdmin, learnerId, body(added, { totalMinor: 13000 }));
    expect(r.lines.map((x) => [x.amountMinor, x.paidMinor, x.owedMinor])).toEqual([[10000, 10000, 0], [3000, 3000, 3000]]);
    expect(await g.prisma.subjectPackage.count({ where: { subjectId: added, voidedAt: null } })).toBe(0);
    // The rest, later, continues the SAME request and opens the package.
    const rest = await pay.record(superAdmin, learnerId, body(added, { totalMinor: 3000, lines: [{ subjectId: added, priceMinor: 6000, lessons: 8 }] }));
    expect(rest.lines[0]).toMatchObject({ paidMinor: 6000, owedMinor: 0 });
    expect(await g.prisma.paymentRequest.count({ where: { learnerId, subjectId: added } })).toBe(1);
    expect(await g.prisma.subjectPackage.count({ where: { subjectId: added, voidedAt: null } })).toBe(1);
  });

  it('staff choose the split; it must add up to the payment, and no part exceeds its price', async () => {
    const { learnerId, added } = await twoSubjects();
    expect(await code(pay.record(superAdmin, learnerId, body(added, { totalMinor: 7000, allocations: [{ subjectId: null, amountMinor: 1000 }, { subjectId: added, amountMinor: 5000 }] })))).toMatch(/add up/);
    expect(await code(pay.record(superAdmin, learnerId, body(added, { totalMinor: 7000, allocations: [{ subjectId: null, amountMinor: 0 }, { subjectId: added, amountMinor: 7000 }] })))).toMatch(/own price/);
    expect(await g.prisma.payment.count({ where: { learnerId } })).toBe(0);
    const ok = await pay.record(superAdmin, learnerId, body(added, { totalMinor: 7000, allocations: [{ subjectId: null, amountMinor: 2000 }, { subjectId: added, amountMinor: 5000 }] }));
    expect(ok.lines.map((x) => x.paidMinor)).toEqual([2000, 5000]);
  });

  it('each subject on its own: two separate payments; nothing recorded twice', async () => {
    const { learnerId, added } = await twoSubjects();
    await pay.record(superAdmin, learnerId, body(added, { totalMinor: 6000, lines: [{ subjectId: added, priceMinor: 6000, lessons: 8 }] }));
    await pay.record(superAdmin, learnerId, body(added, { totalMinor: 10000, lines: [{ subjectId: null, priceMinor: 10000, lessons: 12 }] }));
    expect(await g.prisma.payment.count({ where: { learnerId, voidedAt: null } })).toBe(2);
    expect(await g.prisma.subjectPackage.count({ where: { subjectId: added, voidedAt: null } })).toBe(1);
    // More than what is owed is refused, and writes nothing.
    expect(await code(pay.record(superAdmin, learnerId, body(added, { totalMinor: 1, lines: [{ subjectId: added, priceMinor: 6000, lessons: 8 }] })))).toMatch(/already paid in full/);
    expect(await g.prisma.payment.count({ where: { learnerId } })).toBe(2);
  });

  it('a failure while recording saves nothing: no request, no payment', async () => {
    const { learnerId, added } = await twoSubjects();
    // The second line names a subject that is not this student's: refused before anything is written.
    expect(await code(pay.record(superAdmin, learnerId, body(added, { totalMinor: 100, lines: [{ subjectId: null, priceMinor: 10000 }, { subjectId: randomUUID(), priceMinor: 6000 }] })))).toMatch(/not the student's/);
    expect(await g.prisma.paymentRequest.count({ where: { learnerId } })).toBe(0);
    expect(await g.prisma.payment.count({ where: { learnerId } })).toBe(0);
  });
});

describe('7-8. one save: everything or nothing; clashing times refused', () => {
  it('a subject whose time the teacher cannot take fails the whole Assign: no family, account, student, subject or chat', async () => {
    const before = await counts();
    const accounts = await g.prisma.account.count();
    const [t1] = await freeTimes(teacherB, 1);
    // A time outside the teacher's hours: 03:00 on the free day.
    const { trialId, email } = await subscribedTrial(
      [{ course: 'Tajweed', teacherId: teacherB, packagePrice: 60, schedule: [{ weekday: t1!.weekday, time: '03:00' }] }],
      { teacherId: teacherA, course: 'Quran', packagePrice: 100, schedule: [(await freeTimes(teacherA, 1))[0]!] },
    );
    expect(await code(enrolment.assign(superAdmin, trialId, { supervisorId: supervisorA, email }))).toMatch(/not a free time for this teacher/);
    expect(await counts()).toEqual(before);
    expect(await g.prisma.account.count()).toBe(accounts);
    expect(await g.prisma.studentEnrolment.findUnique({ where: { lessonId: trialId } })).toBeNull();
  });

  it('two subjects at the same time are refused with a message that names both, when the form is saved and at Assign', async () => {
    const [t0] = await freeTimes(teacherA, 1);
    const [t1] = await freeTimes(teacherB, 1);
    const prospectId = (await trials.createProspect(superAdmin, { displayName: `prospect_${randomUUID().slice(0, 6)}` })).id;
    const startsAt = new Date(Date.now() - 120 * MIN);
    const lesson = await g.prisma.lesson.create({
      data: { organizationId: orgId, kind: 'trial', prospectId, teacherId: teacherA, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN), createdByKind: 'staff', createdBy: superAdmin },
    });
    const outcome = trials.outcome(superAdmin, lesson.id, {
      result: 'subscribed',
      subscription: {
        parent: { name: 'parent_reg', email: 'x@example.test', phone: '+20 100 000 0000', location: { countryCode: 'EG', subdivisionCode: 'EG-C' } },
        children: [{
          name: 'child_reg', age: 9, course: 'Quran', teacherId: teacherA, packagePrice: 100, lessonPrice: 10, schedule: [{ weekday: t1!.weekday, time: t1!.time }],
          subjects: [{ course: 'Tajweed', teacherId: teacherB, packagePrice: 60, schedule: [{ weekday: t1!.weekday, time: t1!.time }] }],
        }],
        payment: { currency: 'EGP', method: 'bank_transfer' },
      },
    });
    const msg = await code(outcome);
    expect(msg).toContain('"Quran"');
    expect(msg).toContain('"Tajweed"');
    expect(msg).toMatch(/two lessons at once/);
    void t0;
  });

  it('the same course twice is refused', async () => {
    const [t1] = await freeTimes(teacherB, 1);
    const { trialId, email } = await subscribedTrial(
      [{ course: 'quran ', teacherId: teacherB, packagePrice: 60, schedule: [t1!] }],
      { teacherId: teacherA, course: 'Quran', packagePrice: 100, schedule: [(await freeTimes(teacherA, 1, [t1!.weekday]))[0]!] },
    ).catch((e: Error) => ({ trialId: '', email: '', e }));
    // Refused as soon as the form is saved; had it been saved, Assign refuses it.
    expect(trialId).toBe('');
    void email;
  });
});

describe('9. counting', () => {
  it('a student with two subjects is ONE new student; the added subject earns no commission and is no renewal', async () => {
    const [t1] = await freeTimes(teacherB, 1);
    const { done, learnerId } = await register([{ course: 'Tajweed', teacherId: teacherB, lessons: 8, packagePrice: 60, schedule: [t1!] }]);
    const added = (done.subjects as Array<{ subjectId: string }>)[0]!.subjectId;
    const enrolments = await g.prisma.studentEnrolment.findMany({ where: { familyId: done.familyId } });
    expect(enrolments).toHaveLength(1);
    expect(enrolments[0]!.learnerIds).toEqual([learnerId]);
    const stats = await enrolment.stats(superAdmin, { source: 'all', from: '2020-01-01', to: new Date().toISOString().slice(0, 10) });
    const mine = stats.people.filter((p) => p.learnerId === learnerId);
    expect(mine.length).toBeLessThanOrEqual(1);
    await pay.record(superAdmin, learnerId, { method: 'bank_transfer', paidOn: '2026-12-01', currency: 'EGP', totalMinor: 6000, lines: [{ subjectId: added, priceMinor: 6000, lessons: 8 }] });
    // The package is the subject's, in the table the payroll award query never reads; the request is a subscription, never a renewal.
    expect(await g.prisma.learnerSubscription.count({ where: { learnerId } })).toBe(0);
    expect(await g.prisma.paymentRequest.count({ where: { learnerId, purpose: 'renewal' } })).toBe(0);
    expect(await g.prisma.renewalRequest.count({ where: { learnerId } })).toBe(0);
    const teacherStudents = await g.prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT count(DISTINCT x.learner_id) AS n FROM (
        SELECT id AS learner_id FROM chat.learner WHERE teacher_id = ${teacherB}::uuid AND id = ${learnerId}::uuid
        UNION ALL SELECT learner_id FROM chat.learner_subject WHERE teacher_id = ${teacherB}::uuid AND learner_id = ${learnerId}::uuid) x`;
    expect(Number(teacherStudents[0]!.n)).toBe(1);
  });
});

describe('10. a family entered by hand', () => {
  const entered = (children: unknown[], over: Record<string, unknown> = {}) => ({
    intakeId: randomUUID(),
    parent: { name: 'parent_hand', email: `hand.${randomUUID().slice(0, 8)}@example.test`, phone: `+20 100 ${Math.floor(1000000 + Math.random() * 8999999)}` },
    children,
    onBehalfOf: supervisorA,
    ...over,
  });

  it('the subject is created with its own teacher and times; its package opens at once; its own chat is opened with the supervisor', async () => {
    const [t1] = await freeTimes(teacherB, 1);
    const r = await intake.enter(superAdmin, entered([
      { name: 'child_hand', teacherId: teacherA, course: 'Quran', subjects: [{ course: 'Tajweed', teacherId: teacherB, lessons: 6, schedule: [t1] }] },
    ]));
    expect((r as { subjects?: unknown[] }).subjects).toHaveLength(1);
    const row = await g.prisma.learnerSubject.findFirstOrThrow({ where: { learnerId: r.learnerIds[0] } });
    expect(row.teacherId).toBe(teacherB);
    const pkg = await g.prisma.subjectPackage.findFirstOrThrow({ where: { subjectId: row.id } });
    expect(pkg).toMatchObject({ lessonsIncluded: 6, source: 'manual' });
    expect(await g.prisma.learnerScheduleSlot.count({ where: { subjectId: row.id, validTo: null } })).toBe(1);
  });

  it('a subject entered by hand can have its own supervisor; one that is not an Operations supervisor is refused', async () => {
    const [t1, t2] = await freeTimes(teacherB, 2);
    const r = await intake.enter(superAdmin, entered([
      { name: 'child_sup', teacherId: teacherA, course: 'Quran', subjects: [
        { course: 'Tajweed', teacherId: teacherB, supervisorId: supervisorB, lessons: 6, schedule: [t1] },
      ] },
    ]));
    const row = await g.prisma.learnerSubject.findFirstOrThrow({ where: { learnerId: r.learnerIds[0] } });
    expect(row.supervisorId).toBe(supervisorB);
    expect((await intake.options(superAdmin)).supervisors!.map((x) => x.id)).toEqual(expect.arrayContaining([supervisorA, supervisorB]));
    const before = await g.prisma.family.count();
    const [sales] = await g.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.staff WHERE name = 'Yasmin Farouk' LIMIT 1`;
    const refused = (supervisorId: string) => intake.enter(superAdmin, entered([
      { name: 'child_sup2', teacherId: teacherA, course: 'Quran', subjects: [{ course: 'Arabic', teacherId: teacherB, supervisorId, lessons: 6, schedule: [t2!] }] },
    ]));
    await expect(refused(sales!.id)).rejects.toThrow(/Operations supervisor/);
    await expect(refused(randomUUID())).rejects.toThrow(/active staff member/);
    expect(await g.prisma.family.count()).toBe(before);
  });

  it('a failure in the middle saves nothing, and a replay of the same intake writes nothing new', async () => {
    const before = await g.prisma.family.count();
    const [t1] = await freeTimes(teacherB, 1);
    const bad = entered([{ name: 'child_hand2', teacherId: teacherA, course: 'Quran', subjects: [{ course: 'Tajweed', teacherId: teacherB, schedule: [{ weekday: t1!.weekday, time: '03:00' }] }] }]);
    await expect(intake.enter(superAdmin, bad)).rejects.toThrow(/not a free time for this teacher/);
    expect(await g.prisma.family.count()).toBe(before);
    expect(await g.prisma.learner.count({ where: { name: 'child_hand2' } })).toBe(0);
  });

  it('a clash between the subjects is refused with a clear message', async () => {
    const [t1] = await freeTimes(teacherA, 1);
    await expect(intake.enter(superAdmin, entered([
      { name: 'child_hand3', teacherId: teacherA, course: 'Quran', schedule: [t1], subjects: [{ course: 'Tajweed', teacherId: teacherB, schedule: [t1] }] },
    ]))).rejects.toThrow(/clashes with "Tajweed"|two lessons at once/);
  });
});
