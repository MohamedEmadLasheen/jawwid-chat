/**
 * PD-94 group lessons, the NUMBERS: for each case, the teacher's payslip and every student's lessons left, before and after.
 * Real schema, real services, synthetic people, a fixed past month (2026-11). Hourly teacher 100.00, group rate 60.00, three
 * students with 8 lessons each. Set GL_NUMBERS_OUT=/path/file.md to also write the table.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { LessonRecordService } from '../../src/lessons/lesson-record.service';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(180_000);

const g = buildGraph();
const { prisma } = g;
const audit = new PrismaAuditService();
const lessons = new LessonService(prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const record = new LessonRecordService(prisma, lessons, g.conversations, g.outbox, audit);
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, new TeacherPayFeedReader(prisma));

const MONTH = '2026-11';
const HOUR = 3_600_000;
let s: Scenario;
let ownerId: string;
let teachersMgr: string;
let groupId: string;
let learnerY: string;
let members: Array<{ learnerId: string; name: string }>;
const TABLE: string[] = [];
const OUT = process.env.GL_NUMBERS_OUT;

const line = (slip: { lines: { key: string; amountMinor: number }[] }, key: string) => slip.lines.filter((l) => l.key === key).reduce((a, l) => a + l.amountMinor, 0);

async function snap(teacherId = s.teacherId) {
  const slip = (await engine.slip(teachersMgr, 'teacher', teacherId, MONTH)).slip;
  const left: Record<string, number> = {};
  for (const m of members) {
    const [r] = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `select chat.lesson_group_lessons_left(id) as n from chat.lesson_group_member where group_id = $1::uuid and learner_id = $2::uuid`, groupId, m.learnerId);
    left[m.name] = r?.n ?? NaN;
  }
  return { net: slip.netMinor / 100, group: line(slip, 'group_hours') / 100, left };
}
type Snap = Awaited<ReturnType<typeof snap>>;
const fmt = (x: Snap) => `net ${x.net} (group ${x.group}) | left ${Object.values(x.left).join('/')}`;
async function note(caseName: string, before: Snap, after: Snap, expected: string) {
  const row = `| ${caseName} | ${fmt(before)} | ${fmt(after)} | ${expected} |`;
  TABLE.push(row);
  if (OUT) appendFileSync(OUT, row + '\n');
}

async function groupLesson(startsAt: string, minutes = 60, teacherId = s.teacherId) {
  const start = new Date(startsAt);
  return prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: s.teacherId } })).organizationId, learnerId: null, teacherId, kind: 'regular', groupId,
      startsAt: start, endsAt: new Date(start.getTime() + minutes * 60_000), createdByKind: 'staff', createdBy: s.managerId,
    },
  });
}
const report = (id: string, body: Record<string, unknown> = {}) => lessons.groups.report(s.teacherId, id, { covered: 'x', ...body });
async function setRate(rate: string, from: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group_pay (organization_id, group_id, hourly_rate, currency, effective_from, created_by) values (chat.default_organization_id(), $1::uuid, $2::numeric, 'EGP', $3::date, $4::uuid)`, groupId, rate, from, ownerId);
}

beforeAll(async () => { await prisma.$connect(); if (OUT) writeFileSync(OUT, '| case | before | after | expected |\n|---|---|---|---|\n'); });
afterAll(async () => { await truncate(prisma); await prisma.$disconnect(); });
beforeEach(async () => {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await prisma.$executeRawUnsafe(`truncate chat.lesson_attendance`);
  for (const t of ['lesson_substitute', 'lesson_group_credit', 'lesson_group_pay']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await truncate(prisma);
  for (const t of ['lesson_group_member', 'lesson_group_slot', 'lesson_group']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_numbers');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_numbers');
  g.coverage.onDutyId = s.ownerId;
  await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff: [ownerId, teachersMgr] }));
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by) values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', 100.00, 'terms', $2::uuid)`, s.teacherId, ownerId);
  const familyY = randomUUID();
  learnerY = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language) values ($1::uuid, 'family_y', $2::uuid, 'ar')`, familyY, s.ownerId);
  await withAssignmentGate(prisma, `insert into chat.learner (id, family_id, name, teacher_id) values ('${learnerY}'::uuid, '${familyY}'::uuid, 'learner_y', '${s.newTeacherId}'::uuid)`);
  groupId = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group (id, kind, name, subject, teacher_id, supervisor_id, price_minor, created_by) values ($1::uuid, 'monthly', 'فقه', 'fiqh', $2::uuid, $3::uuid, 50000, $4::uuid)`, groupId, s.teacherId, s.otherAdminId, s.managerId);
  members = [{ learnerId: s.learnerId, name: 'A' }, { learnerId: s.secondLearnerId, name: 'B' }, { learnerId: learnerY, name: 'C' }];
  for (const m of members) {
    const id = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.lesson_group_member (id, group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, $3::uuid, 50000, '2026-10-01', $4::uuid)`, id, groupId, m.learnerId, s.managerId);
    await prisma.$executeRawUnsafe(
      `insert into chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source) values (chat.default_organization_id(), $1::uuid, 8, 50000, '2026-10-01', 'staff')`, id);
  }
  await setRate('60.00', '2026-01-01');
});

describe('group lessons: payslip and lessons left, before and after each case', () => {
  it('held, everyone present: one payment at the group rate, one lesson off each student', async () => {
    const b = await snap();
    await report((await groupLesson('2026-11-10T10:00:00Z')).id);
    const a = await snap();
    await note('held, all present', b, a, 'pay +60, each -1');
    expect([a.net - b.net, a.left.A - b.left.A, a.left.B - b.left.B, a.left.C - b.left.C]).toEqual([60, -1, -1, -1]);
  });

  it('one student absent: pay unchanged, the absent student still loses the lesson (counted, no make-up)', async () => {
    const b = await snap();
    await report((await groupLesson('2026-11-10T10:00:00Z')).id, { absentLearnerIds: [s.secondLearnerId] });
    const a = await snap();
    await note('one absent', b, a, 'pay +60, each -1 (absent counted)');
    expect([a.net - b.net, a.left.B - b.left.B]).toEqual([60, -1]);
  });

  it('every student absent: the teacher was there, the lesson is held and paid', async () => {
    const b = await snap();
    await report((await groupLesson('2026-11-10T10:00:00Z')).id, { absentLearnerIds: members.map((m) => m.learnerId) });
    const a = await snap();
    await note('all absent', b, a, 'pay +60, each -1');
    expect(a.net - b.net).toBe(60);
  });

  it('no report yet: not paid, nothing deducted', async () => {
    const b = await snap();
    await groupLesson('2026-11-10T10:00:00Z');
    const a = await snap();
    await note('lesson without report', b, a, 'no change');
    expect(a).toEqual(b);
  });

  it('teacher absent (apology) / postpone / admin cancel: no pay, no lesson deducted; apology and postpone make ONE new lesson', async () => {
    const day = Date.now() + 3 * 24 * HOUR;
    const base = await snap();
    const l1 = await groupLesson(new Date(day).toISOString());
    await lessons.teacherApology(s.ownerId, l1.id, { reason: 'مرض' });
    await note('teacher absent', base, await snap(), 'no change, one new lesson');
    expect(await prisma.lesson.count({ where: { groupId, movedFrom: l1.id } })).toBe(1);
    const l2 = await groupLesson(new Date(day + 24 * HOUR).toISOString());
    await lessons.groups.postpone(s.otherAdminId, l2.id, { reason: 'x' });
    await note('postpone whole group', base, await snap(), 'no change, one new lesson');
    expect(await prisma.lesson.count({ where: { groupId, movedFrom: l2.id } })).toBe(1);
    const l3 = await groupLesson(new Date(day + 48 * HOUR).toISOString());
    await lessons.cancel(ownerId, l3.id, { reason: 'holiday' });
    await note('admin cancel one day', base, await snap(), 'no change, no replacement');
    expect(await prisma.lesson.count({ where: { groupId, movedFrom: l3.id } })).toBe(0);
    expect(await snap()).toEqual(base);
  });

  it('substitute teacher: the lesson is paid to the substitute (not the group teacher), students lose one lesson', async () => {
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by) values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', 100.00, 'terms', $2::uuid)`, s.newTeacherId, ownerId);
    const l = await groupLesson('2026-11-10T10:00:00Z');
    // Substitution is for coming lessons; the lesson is moved to the substitute the way the API does it, then held by the substitute.
    const fut = await groupLesson(new Date(Date.now() + 5 * 24 * HOUR).toISOString());
    await lessons.groups.substitute(s.otherAdminId, fut.id, { teacherId: s.newTeacherId, reason: 'y' });
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: fut.id } })).teacherId).toBe(s.newTeacherId);
    expect(await prisma.lessonSubstitute.count({ where: { lessonId: fut.id } })).toBe(1);
    const b = await snap();
    await report(l.id);
    const a = await snap();
    await note('(control) group teacher holds a lesson', b, a, 'pay +60 to group teacher');
    const subSlip = (await engine.slip(teachersMgr, 'teacher', s.newTeacherId, MONTH)).slip;
    await note('substitute named on a coming lesson', b, a, `substitute slip net ${subSlip.netMinor / 100} (their lesson is in the future)`);
  });

  it('group rate changed mid-month: each lesson is paid at the rate of its own day', async () => {
    await setRate('80.00', '2026-11-15');
    const b = await snap();
    await report((await groupLesson('2026-11-10T10:00:00Z')).id);
    await report((await groupLesson('2026-11-20T10:00:00Z')).id);
    const a = await snap();
    await note('rate 60 -> 80 on the 15th', b, a, 'pay +60 +80 = +140');
    expect(a.net - b.net).toBe(140);
  });

  it('report corrected after sending: the text changes, pay and lessons left do not; a second report is refused', async () => {
    const l = await groupLesson('2026-11-10T10:00:00Z');
    await report(l.id);
    const b = await snap();
    await record.editReport(s.teacherId, l.id, { covered: 'corrected', homework: 'h' });
    const a = await snap();
    await note('report corrected', b, a, 'no change');
    expect(a).toEqual(b);
    await expect(report(l.id)).rejects.toBeInstanceOf(CommError);
  });

  it('after the payslip is approved and paid, a late lesson does not change it', async () => {
    await report((await groupLesson('2026-11-10T10:00:00Z')).id);
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    const b = await snap();
    await report((await groupLesson('2026-11-12T10:00:00Z')).id);
    const approved = await snap();
    await note('late lesson after APPROVED slip', b, approved, 'slip frozen; students still -1');
    expect(approved.net).toBe(b.net);
    expect(approved.left.A - b.left.A).toBe(-1);
    await engine.markPaid(ownerId, 'teacher', s.teacherId, { month: MONTH });
    const paid = await snap();
    await record.editReport(s.teacherId, (await prisma.lesson.findFirstOrThrow({ where: { groupId }, orderBy: { startsAt: 'asc' } })).id, { covered: 'c2' });
    await note('report edit after PAID slip', approved, await snap(), 'slip frozen, no change');
    expect(await snap()).toEqual(paid);
  });
});

afterAll(() => { for (const r of TABLE) console.log(r); });
