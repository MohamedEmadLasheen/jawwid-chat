/**
 * A reward for a teacher may come from the follow-up team, Operations or Sales:
 * any department manager enters one, about the teacher alone, without a child.
 * An amount stays the super admin's (the payroll route). A department member who
 * is not a manager keeps the narrow rule (Sales: a child in its reach). A child's
 * group seat is NOT widened (see teachers-team-access.spec.ts, section 3).
 *
 * Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError } from '@platform/errors';
import { LessonService } from '../../src/lessons/lesson.service';
import { SupervisionConversationService } from '../../src/supervision/supervision-conversation.service';
import { SupervisionService } from '../../src/lessons/supervision.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const supervision = new SupervisionConversationService(g.prisma, g.authz, g.conversations, g.outbox, audit);
const timeline = new SupervisionService(g.prisma, g.conversations, lessons, g.outbox, supervision, audit);
jest.setTimeout(120_000);

const q = <T>(sql: string, ...args: unknown[]) => g.prisma.$queryRawUnsafe<T[]>(sql, ...args);
let s: Scenario;
let salesMgr: string;
let opsMgr: string;
let teachersMgr: string;
let salesMember: string;
let outsider: string;

async function code(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { if (e instanceof CommError) return `${e.code}:${e.status}`; throw e; }
  throw new Error('expected a refusal, got success');
}

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  [salesMgr, opsMgr, teachersMgr, salesMember, outsider] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await q(
    `insert into chat.staff (id, name, role, is_active) values
       ($1::uuid,'smgr_t','manager',true), ($2::uuid,'omgr_t','manager',true), ($3::uuid,'tmgr_t','manager',true),
       ($4::uuid,'smem_t','admin',true), ($5::uuid,'out_t','manager',true)`,
    salesMgr, opsMgr, teachersMgr, salesMember, outsider,
  );
  const dept = async (kind: string, mgr: string) =>
    (await q<{ id: string }>(
      `insert into chat.department (kind, display_name, manager_id) values ($1,$1,$2::uuid)
       on conflict (organization_id, kind) do update set manager_id = excluded.manager_id returning id::text as id`, kind, mgr))[0].id;
  const sales = await dept('sales', salesMgr);
  await dept('operations', opsMgr);
  await dept('teachers', teachersMgr);
  await q(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
    salesMember, sales,
  );
});

describe('a reward for a teacher: any manager enters it', () => {
  it.each([['sales', () => salesMgr], ['operations', () => opsMgr], ['teachers', () => teachersMgr]])(
    'the %s manager records a reward about the teacher alone',
    async (_k, who) => {
      const r = await timeline.bonus(who(), s.teacherId, { reason: 'Covered extra lessons' });
      expect(await g.prisma.teacherSupervisionEntry.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({
        kind: 'bonus', teacherId: s.teacherId, createdBy: who(), learnerId: null,
      });
    },
  );

  it('an amount is still the payroll route\'s: refused here', async () => {
    expect(await code(timeline.bonus(salesMgr, s.teacherId, { reason: 'x', amount: '300' }))).toMatch(/VALIDATION:400$/);
  });

  it('a Sales member who is not a manager keeps the narrow rule (a child in its reach)', async () => {
    expect(await code(timeline.bonus(salesMember, s.teacherId, { reason: 'x' }))).toMatch(/:(400|404)$/);
  });

  it('a manager of no department is refused, and so is the database', async () => {
    expect(await code(timeline.bonus(outsider, s.teacherId, { reason: 'x' }))).toMatch(/DENIED:403$|LESSON_DENIED/);
    await expect(q(
      `insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_by)
       values (chat.default_organization_id(), $1::uuid, 'bonus', 'x', $2::uuid)`, s.teacherId, outsider)).rejects.toThrow();
  });

  it('the database backstop lets a department manager write a bonus and a member not', async () => {
    await q(
      `insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_by)
       values (chat.default_organization_id(), $1::uuid, 'bonus', 'x', $2::uuid)`, s.teacherId, opsMgr);
    await q(
      `insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_by)
       values (chat.default_organization_id(), $1::uuid, 'bonus', 'x', $2::uuid)`, s.teacherId, salesMgr);
    await expect(q(
      `insert into chat.teacher_supervision_entry (organization_id, teacher_id, kind, body, created_by)
       values (chat.default_organization_id(), $1::uuid, 'bonus', 'x', $2::uuid)`, s.teacherId, salesMember)).rejects.toThrow();
  });
});
