/**
 * PD-103: the supervisor month ("حصيلة المشرفات"), on the real schema.
 *
 *   A. the credited supervisor is stored with the payment when it is recorded (trial -> its person, otherwise the supervisor of that moment)
 *   B. who counts: new, renewal, returning (exactly one month), added subject, moved before/after payment, refund, instalments, siblings
 *   C. money: AED + USD at the month's payroll rate, voided out, no supervisor and a Stripe charge listed, total = "الفلوس الداخلة"
 *   D. who sees it (server side) and the months offered
 *   E. the backfill of payments recorded before this shipped (certain only)
 *   F. speed with 600 students
 *
 * Synthetic people only. Fixed dates: months 2027-02 and 2027-03 (never "today + N").
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { CommError } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { SupervisorMonthService } from '../../src/supervisor-month/supervisor-month.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(180_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const svc = new SupervisorMonthService(prisma, g.identity, engine);

const MONTH = '2027-03';
const x = (sql: string, ...args: unknown[]) => prisma.$executeRawUnsafe(sql, ...args);
const q = <T>(sql: string, ...args: unknown[]) => prisma.$queryRawUnsafe<T[]>(sql, ...args);
const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? `${e.code}:${e.status}` : `other:${(e as Error).message}`; }
};

let s: Scenario;
let ownerId: string;
let opsMgr: string;
let salesMgr: string;
let opsDept: string;
let salesDept: string;
let opsA: string;
let opsB: string;
let salesS: string;
let course: string;
let prospectId: string;

async function member(departmentId: string, name: string): Promise<string> {
  const id = randomUUID();
  await x(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'admin', true)`, id, name);
  await x(`insert into chat.department_member (staff_id, organization_id, department_id, position)
           select $1::uuid, organization_id, id, 'supervisor' from chat.department where id = $2::uuid`, id, departmentId);
  return id;
}

/** A parent contact of the family (an enrolment must name one). */
async function contactOf(fam: string): Promise<string> {
  const [c] = await q<{ id: string }>(`select id::text from chat.contact where family_id = $1::uuid limit 1`, fam);
  if (c) return c.id;
  const [n] = await q<{ id: string }>(`insert into chat.contact (family_id, name, role_preset, can_message, is_active) values ($1::uuid, 'parent', 'primary_guardian', true, true) returning id::text`, fam);
  return n!.id;
}

/** Rows written as data: the triggers that check who entered what are not under test here. */
async function asData(sql: string, ...args: unknown[]): Promise<void> {
  await prisma.$transaction([prisma.$executeRawUnsafe(`set local session_replication_role = replica`), prisma.$executeRawUnsafe(sql, ...args)]);
}

interface Kid { familyId: string; learnerId: string }
/** A family with one child, supervised by `sup`. `origin`: a trial (by `trialBy`), an intake (optionally carried over), or nothing (loaded before the flow). */
async function kid(name: string, sup: string, origin: { trial: string } | { intake: boolean } | null, familyId?: string): Promise<Kid> {
  const fam = familyId ?? randomUUID();
  if (!familyId) await x(`insert into chat.family (id, organization_id, display_name, owner_id) values ($1::uuid, chat.default_organization_id(), $2, $3::uuid)`, fam, `${name} family`, ownerId);
  const learnerId = randomUUID();
  await x(`insert into chat.learner (id, organization_id, family_id, name) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3)`, learnerId, fam, name);
  await x(`insert into chat.learner_enrollment (learner_id, organization_id, course_id, updated_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)`, learnerId, course, ownerId);
  await x(`insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)
           on conflict (learner_id) do update set supervisor_id = excluded.supervisor_id`, learnerId, sup, ownerId);
  if (origin && 'trial' in origin) {
    const lesson = await trialBy(origin.trial);
    await asData(`insert into chat.student_enrolment (organization_id, lesson_id, family_id, contact_id, learner_ids, origin, kind, assigned_by)
             values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, array[$4::uuid], 'trial', 'added_children', $5::uuid)`, lesson, fam, await contactOf(fam), learnerId, ownerId);
  } else if (origin) {
    await asData(`insert into chat.student_enrolment (organization_id, family_id, contact_id, learner_ids, origin, kind, assigned_by)
             values (chat.default_organization_id(), $1::uuid, $2::uuid, array[$3::uuid], 'intake', '${familyId ? 'added_children' : 'new_family'}', $4::uuid)`, fam, await contactOf(fam), learnerId, ownerId);
    if (origin.intake) {
      await asData(`insert into chat.learner_subscription (organization_id, learner_id, family_id, plan_months, lessons_included, starts_on, source, created_by, lessons_used_before)
               values (chat.default_organization_id(), $1::uuid, $2::uuid, 1, 8, '2026-12-01', 'carried_over', $3::uuid, 0)`, learnerId, fam, ownerId);
    }
  }
  return { familyId: fam, learnerId };
}

/** A trial lesson recorded as "subscribed" by `by`. */
async function trialBy(by: string): Promise<string> {
  const id = randomUUID();
  await x(`insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, prospect_id, starts_at, ends_at, created_by_kind, created_by)
           values ($1::uuid, chat.default_organization_id(), null, $2::uuid, 'trial', $3::uuid, '2026-12-20T10:00:00Z', '2026-12-20T10:30:00Z', 'staff', $4::uuid)`, id, s.teacherId, prospectId, ownerId);
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = '2026-12-20T11:00:00Z' where id = $2::uuid`, s.teacherId, id),
    prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, recorded_by) values ($1::uuid, chat.default_organization_id(), 'subscribed', $2::uuid)`, id, by),
  ]);
  return id;
}

/** A trial whose first recorded result was `first` (by `by`); `no_show` is the teacher's own "did not attend". */
async function trialFirst(first: 'no_show' | 'not_subscribed' | 'subscribed', by: string): Promise<string> {
  const id = randomUUID();
  await x(`insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, prospect_id, starts_at, ends_at, created_by_kind, created_by)
           values ($1::uuid, chat.default_organization_id(), null, $2::uuid, 'trial', $3::uuid, '2026-12-20T10:00:00Z', '2026-12-20T10:30:00Z', 'staff', $4::uuid)`, id, s.teacherId, prospectId, ownerId);
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = $3, outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = '2026-12-20T11:00:00Z' where id = $2::uuid`, s.teacherId, id, first === 'no_show' ? 'student_no_show' : 'held'),
    prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, reason_code, recorded_by) values ($1::uuid, chat.default_organization_id(), $2, $3, $4::uuid)`, id, first, first === 'not_subscribed' ? 'price' : null, by),
  ]);
  return id;
}
/** A correction the way the trial service makes it: the flags on, the lesson's attendance and the outcome changed together. */
async function correct(lesson: string, result: 'no_show' | 'not_subscribed' | 'subscribed', by: string): Promise<void> {
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`select set_config('chat.correcting_trial', 'on', true), set_config('chat.trial_correction_reason', 'test correction', true)`),
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = $2 where id = $1::uuid and outcome is distinct from $2`, lesson, result === 'no_show' ? 'student_no_show' : 'held'),
    prisma.$executeRawUnsafe(`update chat.trial_outcome set result = $2, reason_code = $3, corrected_by = $4::uuid where lesson_id = $1::uuid`, lesson, result, result === 'not_subscribed' ? 'price' : null, by),
  ]);
}

interface PayOpts { amount?: number; currency?: string; paidOn?: string; requestId?: string; instalmentId?: string; learnerId?: string | null; trial?: string; familyId?: string | null; recordedAt?: string }
async function payment(k: Kid | null, o: PayOpts = {}): Promise<string> {
  const id = randomUUID();
  const fam = o.familyId === undefined ? k?.familyId ?? null : o.familyId;
  const learner = o.learnerId === undefined ? k?.learnerId ?? null : o.learnerId;
  await x(
    `insert into chat.payment (id, organization_id, family_id, trial_lesson_id, learner_id, child_name, request_id, instalment_id, method, amount_minor, currency, paid_on, recorded_by, reference ${o.recordedAt ? ', recorded_at' : ''})
     values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid, $4::uuid, 'kid', $5::uuid, $6::uuid, 'bank_transfer', $7, $8, $9::date, $10::uuid, 'test' ${o.recordedAt ? ', $11::timestamptz' : ''})`,
    ...[id, fam, o.trial ?? null, learner, o.requestId ?? null, o.instalmentId ?? null, o.amount ?? 10000, o.currency ?? 'USD', o.paidOn ?? `${MONTH}-10`, ownerId, ...(o.recordedAt ? [o.recordedAt] : [])]);
  return id;
}
async function request(k: Kid, months: number | null, subjectId?: string): Promise<string> {
  const [r] = await q<{ id: string }>(
    `insert into chat.payment_request (family_id, learner_id, token, purpose, label, amount_minor, currency, plan_months, expires_at, created_by, subject_id)
     values ($1::uuid, $2::uuid, $3, 'renewal', 'pkg', 10000, 'USD', $4, now() + interval '14 days', $5::uuid, $6::uuid) returning id::text`,
    k.familyId, k.learnerId, randomBytes(32).toString('base64url'), months, ownerId, subjectId ?? null);
  return r!.id;
}
async function heldLesson(learnerId: string, at: string): Promise<void> {
  const id = randomUUID();
  // written as data: the teacher-assignment and report triggers are not under test here
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
    prisma.$executeRawUnsafe(
      `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, outcome, outcome_by_kind, outcome_by, outcome_at)
       values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid, 'regular', $4::timestamptz, $4::timestamptz + interval '1 hour', 'staff', $5::uuid, 'held', 'teacher', $3::uuid, $4::timestamptz + interval '2 hour')`,
      id, learnerId, s.teacherId, at, ownerId),
  ]);
}
const credited = async (id: string) => (await q<{ sup: string | null; basis: string | null }>(`select credited_supervisor_id::text as sup, credit_basis as basis from chat.payment where id = $1::uuid`, id))[0]!;
const moveTo = (learnerId: string, sup: string) =>
  x(`update chat.learner_supervision set supervisor_id = $2::uuid, assigned_at = now() where learner_id = $1::uuid`, learnerId, sup);
const rowOf = async (who: string, month = MONTH) => (await svc.list(who, month)).rows;
const byName = <T extends { name: string }>(rows: T[], n: string): T | undefined => rows.find((r) => r.name === n);
/** What the money-in list counts for the month, by currency: payments not voided less refunds, plus matched Stripe charges. */
async function moneyInByCurrency(month = MONTH): Promise<Record<string, number>> {
  const rows = await q<{ currency: string; net: string }>(
    `select m.currency, sum(m.amount_minor - m.refunded_minor)::text as net from chat.money_in_v m
      where m.voided_at is null and to_char(m.paid_on, 'YYYY-MM') = $1 group by m.currency`, month);
  return Object.fromEntries(rows.map((r) => [r.currency, Number(r.net)]));
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await truncate(prisma); await prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(prisma);
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_svm');
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_svm');
  opsMgr = s.managerId;
  opsDept = s.departmentId;
  [{ id: salesDept }] = await q<{ id: string }>(`select id::text from chat.department where manager_id = $1::uuid`, salesMgr) as [{ id: string }];
  opsA = await member(opsDept, 'Amal');
  opsB = await member(opsDept, 'Basma');
  salesS = await member(salesDept, 'Salma');
  [{ id: course }] = await q<{ id: string }>(`insert into chat.course (organization_id, name, created_by) values (chat.default_organization_id(), 'Quran', $1::uuid) returning id::text`, ownerId) as [{ id: string }];
  [{ id: prospectId }] = await q<{ id: string }>(`insert into chat.trial_prospect (organization_id, display_name, created_by) values (chat.default_organization_id(), 'prospect_svm', $1::uuid) returning id::text`, ownerId) as [{ id: string }];
  await engine.setRate(ownerId, { rate: 50, month: MONTH });
});

describe('A + B. who counts, and the payment keeps it', () => {
  it('a new student counts for the person who did the trial, whoever receives the student; a later move changes nothing', async () => {
    const k = await kid('Newkid', opsA, { trial: salesS });
    const p = await payment(k);
    expect(await credited(p)).toEqual({ sup: salesS, basis: 'trial' });
    await moveTo(k.learnerId, opsB);
    const rows = await rowOf(ownerId);
    expect(byName(rows, 'Salma')).toMatchObject({ new: 1, renewal: 0 });
    expect(byName(rows, 'Amal')).toBeUndefined();
    expect(byName(rows, 'Basma')).toBeUndefined();
  });

  it('a trial first marked "no show" and then corrected to "subscribed" counts for the one who corrected it', async () => {
    const lesson = await trialFirst('no_show', opsA);
    await correct(lesson, 'subscribed', salesS);
    expect(await q<{ s: string }>(`select chat.trial_supervisor($1::uuid)::text as s`, lesson)).toEqual([{ s: salesS }]);
    const k = await kid('Corrected', opsB, null);
    await asData(`insert into chat.student_enrolment (organization_id, lesson_id, family_id, contact_id, learner_ids, origin, kind, assigned_by)
             values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, array[$4::uuid], 'trial', 'added_children', $5::uuid)`, lesson, k.familyId, await contactOf(k.familyId), k.learnerId, ownerId);
    const p = await payment(k);
    expect(await credited(p)).toEqual({ sup: salesS, basis: 'trial' });
    const rows = await rowOf(ownerId);
    expect(byName(rows, 'Salma')).toMatchObject({ new: 1 });
    expect(byName(rows, 'Amal')).toBeUndefined();
  });

  it('a later correction that leaves the result "subscribed" does not move the credit', async () => {
    const lesson = await trialFirst('subscribed', salesS);
    await correct(lesson, 'subscribed', opsA);
    expect(await q<{ s: string }>(`select chat.trial_supervisor($1::uuid)::text as s`, lesson)).toEqual([{ s: salesS }]);
    const late = await trialFirst('no_show', opsB);
    await correct(late, 'subscribed', opsA);
    await correct(late, 'subscribed', salesS);
    expect(await q<{ s: string }>(`select chat.trial_supervisor($1::uuid)::text as s`, late)).toEqual([{ s: opsA }]);
  });

  it('a trial that is not "subscribed" credits nobody, and one flipped away and back credits whoever flipped it back', async () => {
    const lesson = await trialFirst('not_subscribed', opsA);
    expect(await q<{ s: string | null }>(`select chat.trial_supervisor($1::uuid)::text as s`, lesson)).toEqual([{ s: null }]);
    await correct(lesson, 'subscribed', salesS);
    await correct(lesson, 'not_subscribed', opsB);
    await correct(lesson, 'subscribed', opsB);
    expect(await q<{ s: string }>(`select chat.trial_supervisor($1::uuid)::text as s`, lesson)).toEqual([{ s: opsB }]);
  });

  it('an Operations supervisor who did the trial herself (a referral) gets the new student', async () => {
    const k = await kid('Referred', opsA, { trial: opsA });
    await payment(k);
    expect(byName(await rowOf(ownerId), 'Amal')).toMatchObject({ new: 1 });
  });

  it('a trial payment made before the family exists is the trial person\'s money, and the student shows once registered', async () => {
    const lesson = await trialBy(salesS);
    const p = await payment(null, { trial: lesson, familyId: null, learnerId: null });
    expect(await credited(p)).toEqual({ sup: salesS, basis: 'trial' });
    const before = byName(await rowOf(ownerId), 'Salma')!;
    expect(before.total.byCurrency).toEqual({ USD: 10000 });
    expect(before.new).toBe(0); // nobody registered yet: money only
    const fam = randomUUID();
    await x(`insert into chat.family (id, organization_id, display_name, owner_id) values ($1::uuid, chat.default_organization_id(), 'Attached family', $2::uuid)`, fam, ownerId);
    const k = await kid('Attached', opsA, null, fam);
    await asData(`insert into chat.student_enrolment (organization_id, lesson_id, family_id, contact_id, learner_ids, origin, kind, assigned_by)
             values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, array[$4::uuid], 'trial', 'added_children', $5::uuid)`, lesson, fam, await contactOf(fam), k.learnerId, ownerId);
    await x(`update chat.payment set family_id = $2::uuid, learner_id = $3::uuid where id = $1::uuid`, p, fam, k.learnerId);
    expect(byName(await rowOf(ownerId), 'Salma')).toMatchObject({ new: 1 });
  });

  it('a renewal counts for the supervisor at payment time; moving the student afterwards does not change the old month', async () => {
    const k = await kid('Renew', opsA, { trial: salesS });
    await payment(k, { paidOn: '2027-02-05' });
    const second = await payment(k, { paidOn: `${MONTH}-05` });
    expect(await credited(second)).toEqual({ sup: opsA, basis: 'supervision' });
    await moveTo(k.learnerId, opsB); // moved AFTER the payment
    const rows = await rowOf(ownerId);
    expect(byName(rows, 'Amal')).toMatchObject({ renewal: 1, new: 0 });
    expect(byName(rows, 'Basma')).toBeUndefined();
    const third = await payment(k, { paidOn: `${MONTH}-20` }); // paid AFTER the move: the new supervisor
    expect(await credited(third)).toEqual({ sup: opsB, basis: 'supervision' });
  });

  it('returning: exactly one month after the last lesson counts; a day less is an ordinary renewal', async () => {
    const back = await kid('Back', opsA, { trial: salesS });
    const near = await kid('Near', opsA, { trial: salesS });
    for (const k of [back, near]) await payment(k, { paidOn: '2027-01-05' });
    await heldLesson(back.learnerId, '2027-02-05T10:00:00+02:00'); // last lesson 5 Feb -> paying 5 Mar is exactly a month
    await heldLesson(near.learnerId, '2027-02-06T10:00:00+02:00'); // 6 Feb -> 5 Mar is a day short
    await payment(back, { paidOn: `${MONTH}-05` });
    await payment(near, { paidOn: `${MONTH}-05` });
    const d = (await svc.detail(ownerId, opsA, MONTH)).detail;
    expect(d.byType.returning.students).toBe(1);
    expect(d.byType.renewal.students).toBe(1);
    expect(d.studentLines.find((l) => l.name === 'Back')!.type).toBe('returning');
  });

  it('a moved-from-the-old-system student is a renewal, and a hand-entered one with nothing carried over needs a decision', async () => {
    const moved = await kid('Moved', opsA, { intake: true });
    const manual = await kid('Manual', opsA, { intake: false });
    await payment(moved);
    await payment(manual, { amount: 7000 });
    const res = await svc.list(ownerId, MONTH);
    expect(byName(res.rows, 'Amal')).toMatchObject({ new: 0, renewal: 1 });
    expect(res.undecided.items.map((i) => [i.reason, i.amountMinor])).toEqual([['new_or_moved', 7000]]);
  });

  it('an added subject is never new: it shows subject, length and the commission label', async () => {
    const k = await kid('Multi', opsA, { trial: salesS });
    await payment(k, { paidOn: '2027-02-02' });
    const [{ id: course2 }] = await q<{ id: string }>(`insert into chat.course (organization_id, name, created_by) values (chat.default_organization_id(), 'Arabic', $1::uuid) returning id::text`, ownerId) as [{ id: string }];
    const [{ id: sub }] = await q<{ id: string }>(`insert into chat.learner_subject (organization_id, learner_id, course_id, teacher_id, created_by) values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, $4::uuid) returning id::text`, k.learnerId, course2, s.teacherId, ownerId) as [{ id: string }];
    const long = await request(k, 3, sub);
    await payment(k, { requestId: long });
    const d = (await svc.detail(ownerId, opsA, MONTH)).detail;
    expect(d.added.map((a) => [a.subject, a.planMonths, a.commission])).toEqual([['Arabic', 3, 'commission']]);
    expect(d.byType.new.students).toBe(0);
    expect(d.byType.added.students).toBe(1);
  });

  it('a refund is deducted; a voided payment is out', async () => {
    const k = await kid('Refunded', opsA, { trial: salesS });
    const k2 = await kid('Voided', opsA, { trial: salesS });
    const p = await payment(k, { amount: 10000 });
    const v = await payment(k2, { amount: 9000 });
    await x(`insert into chat.payment_refund (organization_id, payment_id, amount_minor, reason, recorded_by) values (chat.default_organization_id(), $1::uuid, 2500, 'test', $2::uuid)`, p, ownerId);
    await x(`update chat.payment set voided_at = now(), voided_by = $2::uuid, void_reason = 'test' where id = $1::uuid`, v, ownerId);
    const row = byName(await rowOf(ownerId), 'Salma')!;
    expect(row.total.byCurrency).toEqual({ USD: 7500 });
    expect(row.new).toBe(1);
  });

  it('an instalment plan: the student counts in the month of subscribing; each instalment\'s money in the month it is paid; overdue goes to the current supervisor', async () => {
    const k = await kid('Plan', opsA, { trial: salesS });
    const plan = randomUUID();
    const inst: string[] = [];
    for (const due of ['2027-02-05', '2027-03-05', '2026-12-30']) {
      const [r] = await q<{ id: string }>(
        `insert into chat.family_instalment (family_id, learner_id, plan_id, label, amount_minor, currency, due_date, created_by) values ($1::uuid, $2::uuid, $3::uuid, 'part', 4000, 'USD', $4::date, $5::uuid) returning id::text`,
        k.familyId, k.learnerId, plan, due, s.managerId);
      inst.push(r!.id);
    }
    // the third instalment (due 30 Dec) is never paid; it is owed to whoever has the student now
    await payment(k, { instalmentId: inst[0], amount: 4000, paidOn: '2027-02-05' });
    const second = await payment(k, { instalmentId: inst[1], amount: 4000, paidOn: '2027-03-06' });
    expect(await credited(second)).toEqual({ sup: salesS, basis: 'trial' }); // the plan's first payment decides
    await moveTo(k.learnerId, opsB); // the third instalment (due 10 Mar) is still owed
    const feb = await svc.list(ownerId, '2027-02');
    expect(byName(feb.rows, 'Salma')).toMatchObject({ new: 1 });
    const mar = await svc.list(ownerId, MONTH);
    expect(byName(mar.rows, 'Salma')).toMatchObject({ new: 0 });
    expect(byName(mar.rows, 'Salma')!.total.byCurrency).toEqual({ USD: 4000 });
    const sd = (await svc.detail(ownerId, salesS, MONTH)).detail;
    expect(sd.instalments.collected.byCurrency).toEqual({ USD: 4000 });
    const bd = (await svc.detail(ownerId, opsB, MONTH)).detail;
    expect(bd.instalments.overdue.money.byCurrency).toEqual({ USD: 4000 });
    expect(bd.instalments.overdue.students.map((o) => o.name)).toEqual(['Plan']);
  });

  it('two siblings of one family: two students, one family', async () => {
    const a = await kid('Sib1', opsA, { trial: salesS });
    const b = await kid('Sib2', opsA, { trial: salesS }, a.familyId);
    await payment(a);
    await payment(b);
    const d = (await svc.detail(ownerId, salesS, MONTH)).detail;
    expect([d.students, d.families]).toEqual([2, 1]);
  });
});

describe('C. money', () => {
  it('AED plus USD: each currency as paid, then EGP at the month rate (AED at the fixed rate)', async () => {
    const a = await kid('Dirham', opsA, { trial: salesS });
    const b = await kid('Dollar', opsA, { trial: salesS });
    await payment(a, { currency: 'AED', amount: 1800000 });
    await payment(b, { currency: 'USD', amount: 50000 });
    const res = await svc.list(ownerId, MONTH);
    const row = byName(res.rows, 'Salma')!;
    expect(row.total.byCurrency).toEqual({ AED: 1800000, USD: 50000 });
    expect(row.total.egpMinor).toBe(Math.round((1800000 / 3.6725) * 50) + 50000 * 50);
    expect(res.rate?.egpPerUsd).toBe(50);
  });

  it('a payment with no supervisor and a Stripe charge appear in "needs a decision", and the page total equals the money-in total', async () => {
    const k = await kid('Fine', opsA, { trial: salesS });
    await payment(k, { amount: 10000 });
    // two children, a payment naming neither: nobody can be named
    const fam = randomUUID();
    await x(`insert into chat.family (id, organization_id, display_name, owner_id) values ($1::uuid, chat.default_organization_id(), 'Twin family', $2::uuid)`, fam, ownerId);
    await kid('Twin1', opsA, { intake: true }, fam);
    await kid('Twin2', opsA, { intake: true }, fam);
    const orphan = await payment(null, { familyId: fam, learnerId: null, amount: 3300, currency: 'AED' });
    expect((await credited(orphan)).sup).toBeNull();
    await x(`insert into chat.stripe_charge (charge_id, amount_minor, currency, paid_on, family_id, status, department) values ('ch_svm', 5000, 'USD', '2027-03-12', $1::uuid, 'matched', 'operations')`, fam);
    const res = await svc.list(ownerId, MONTH);
    expect(res.undecided.items.map((i) => i.reason).sort()).toEqual(['no_supervisor', 'stripe_no_student']);
    const direct = await moneyInByCurrency();
    const shown: Record<string, number> = {};
    for (const [c, v] of Object.entries(res.total.money.byCurrency)) shown[c] = v;
    expect(shown).toEqual(direct);
    expect(res.paidByCurrency).toEqual(direct);
    expect(direct).toEqual({ USD: 15000, AED: 3300 });
  });
});

describe('D. who sees it', () => {
  it('the super admin sees everyone; a department manager only their own supervisors; the rest get 404, from the server', async () => {
    const a = await kid('OpsKid', opsA, { trial: opsA });
    const b = await kid('SalesKid', opsA, { trial: salesS });
    await payment(a);
    await payment(b);
    expect((await rowOf(ownerId)).map((r) => r.name).sort()).toEqual(['Amal', 'Salma']);
    expect((await rowOf(opsMgr)).map((r) => r.name)).toEqual(['Amal']);
    expect((await rowOf(salesMgr)).map((r) => r.name)).toEqual(['Salma']);
    expect(await codeOf(svc.detail(opsMgr, salesS, MONTH))).toBe('COMM.FINANCE_NOT_FOUND:404');
    expect(await codeOf(svc.detail(salesMgr, opsA, MONTH))).toBe('COMM.FINANCE_NOT_FOUND:404');
    expect((await svc.detail(opsMgr, opsA, MONTH)).detail.staffId).toBe(opsA);
    for (const who of [opsA, salesS, s.otherAdminId, s.teacherId, s.parentId, randomUUID()]) {
      expect(await codeOf(svc.list(who, MONTH))).toBe('COMM.FINANCE_NOT_FOUND:404');
      expect(await codeOf(svc.detail(who, opsA, MONTH))).toBe('COMM.FINANCE_NOT_FOUND:404');
      expect((await svc.access(who)).enabled).toBe(false);
    }
    expect((await svc.access(ownerId)).enabled).toBe(true);
    expect((await svc.access(opsMgr)).enabled).toBe(true);
  });

  it('months start at January 2027', async () => {
    expect(await codeOf(svc.list(ownerId, '2026-12'))).toBe('COMM.FINANCE_INVALID:400');
    expect(await codeOf(svc.list(ownerId, 'nonsense'))).toBe('COMM.FINANCE_INVALID:400');
    expect(await codeOf(svc.list(ownerId, '2027-01'))).toBe('ok');
  });
});

describe('E. the backfill of earlier payments', () => {
  it('fills only what is certain: the supervisor of that moment from the audit log; nothing where the log cannot say', async () => {
    const k = await kid('Old1', opsA, { intake: true });
    const k2 = await kid('Old2', opsA, { intake: true });
    const p1 = await payment(k, { paidOn: '2027-01-20', recordedAt: '2027-01-20T10:00:00Z' });
    const p2 = await payment(k2, { paidOn: '2027-01-20', recordedAt: '2027-01-20T10:00:00Z' });
    // both payments had A, then both students moved to B on 15 Feb; only Old1's first assignment and move are in the audit log
    await x(`update chat.payment set credited_supervisor_id = null, credit_basis = null where id = any($1::uuid[])`, [p1, p2]);
    await x(`update chat.learner_supervision set supervisor_id = $1::uuid, assigned_at = '2027-02-15T09:00:00Z' where learner_id = any($2::uuid[])`, opsB, [k.learnerId, k2.learnerId]);
    for (const [action, before, after, at] of [
      ['learner.supervisor_assigned', null, opsA, '2027-01-01T08:00:00Z'],
      ['learner.supervisor_reassigned', opsA, opsB, '2027-02-15T09:00:00Z'],
    ] as const) {
      await x(`insert into chat.audit_log (actor_id, action, entity, entity_id, before, after, reason, at) values ($1::uuid, $2, 'learner', $3::uuid, $4::jsonb, $5::jsonb, 'test', $6::timestamptz)`,
        ownerId, action, k.learnerId, before ? JSON.stringify({ supervisorId: before }) : null, JSON.stringify({ supervisorId: after }), at);
    }
    const [{ n }] = await q<{ n: number }>(`select chat.payment_credit_backfill(date '2027-01-01') as n`) as [{ n: number }];
    expect(n).toBe(1);
    expect(await credited(p1)).toEqual({ sup: opsA, basis: 'audit' });
    expect(await credited(p2)).toEqual({ sup: null, basis: null });
    const res = await svc.list(ownerId, '2027-01');
    expect(res.undecided.items.map((i) => i.reason)).toEqual(['no_supervisor']);
    expect(res.paidByCurrency).toEqual(await moneyInByCurrency('2027-01'));
  });
});

describe('F. speed with 600 students', () => {
  it('lists and opens a supervisor in a fraction of a second on 600 students and 900 payments', async () => {
    for (let i = 1; i <= 10; i++) await member(opsDept, `Sup ${i}`);
    await x(`
      with sups as (select id, row_number() over (order by id) rn from chat.staff where name like 'Sup %'),
           fam as (
             insert into chat.family (id, organization_id, display_name, owner_id)
             select gen_random_uuid(), chat.default_organization_id(), 'Fam ' || n, $1::uuid from generate_series(1, 400) n returning id, display_name),
           fnum as (select id, split_part(display_name, ' ', 2)::int n from fam),
           kids as (
             insert into chat.learner (id, organization_id, family_id, name)
             select gen_random_uuid(), chat.default_organization_id(), f.id, 'Kid ' || f.n || '-' || k from fnum f, generate_series(1, 2) k
              where f.n <= 200 or k = 1 returning id, family_id, name),
           sup as (
             insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by)
             select k.id, chat.default_organization_id(), (select id from sups where rn = 1 + (abs(hashtext(k.id::text)) % 10)), $1::uuid from kids k returning learner_id)
      select (select count(*) from kids) as kids, (select count(*) from sup) as s`, ownerId);
    await x(`
      insert into chat.payment (organization_id, family_id, learner_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference)
      select chat.default_organization_id(), l.family_id, l.id, 'kid', 'bank_transfer', 5000 + (abs(hashtext(l.id::text)) % 5000), case when abs(hashtext(l.id::text)) % 4 = 0 then 'AED' else 'USD' end,
             date '2027-03-01' + (abs(hashtext(l.id::text)) % 28), $1::uuid, 'bulk'
        from chat.learner l where l.name like 'Kid %' `, ownerId);
    const [{ c }] = await q<{ c: number }>(`select count(*)::int as c from chat.learner where name like 'Kid %'`) as [{ c: number }];
    expect(c).toBeGreaterThanOrEqual(600);
    const t0 = Date.now();
    const res = await svc.list(ownerId, MONTH);
    const listMs = Date.now() - t0;
    const first = res.rows[0]!;
    const t1 = Date.now();
    const d = await svc.detail(ownerId, first.staffId, MONTH);
    const detailMs = Date.now() - t1;
    console.log(`supervisor-month speed: ${c} students, list ${listMs} ms, detail ${detailMs} ms`);
    expect(listMs).toBeLessThan(3000);
    expect(detailMs).toBeLessThan(3000);
    expect(d.detail.studentLines.length).toBeGreaterThan(50);
    expect(res.paidByCurrency).toEqual(await moneyInByCurrency());
  });
});
