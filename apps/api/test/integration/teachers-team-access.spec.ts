/**
 * A teacher has no single supervisor. The whole Teachers department (its
 * manager and every member, whatever the position) reaches every teacher; only
 * a learner or a family has a supervisor.
 *
 *   1. scope: every live Teachers-department member reaches every teacher of the
 *      organization, with no assignment row; anyone outside it reaches none
 *   2. the set-up checklist has no supervisor step
 *   3. a child's group is NOT opened to the whole team by the 'supervision' seat
 *   4. nobody is "unsupervised": no such task, and a supervisor with teachers
 *      can be moved or removed from the department
 *   5. a teacher's decisions go to the Teachers manager
 *   6. old assignment rows are kept, and grant nothing
 *
 * Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
jest.setTimeout(120_000);

let s: Scenario;
let tmgr: string;
let tsup: string;
let tmember: string;
let outsider: string;
let dept: string;

const q = <T>(sql: string, ...args: unknown[]) => g.prisma.$queryRawUnsafe<T[]>(sql, ...args);
const scope = async (staff: string, teacher: string) =>
  (await q<{ v: string | null }>(`select chat.staff_teacher_scope($1::uuid, $2::uuid, now()) as v`, staff, teacher))[0].v;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => { await truncate(g.prisma); await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  [tmgr, tsup, tmember, outsider] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await q(
    `insert into chat.staff (id, name, role, is_active) values
       ($1::uuid,'tmgr_t','manager',true), ($2::uuid,'tsup_t','admin',true),
       ($3::uuid,'tmem_t','admin',true), ($4::uuid,'out_t','admin',true)`,
    tmgr, tsup, tmember, outsider,
  );
  [{ id: dept }] = await q<{ id: string }>(
    `insert into chat.department (kind, display_name, manager_id) values ('teachers','teachers',$1::uuid) returning id::text as id`, tmgr);
  await q(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values
       ($1::uuid, chat.default_organization_id(), $3::uuid, 'supervisor'),
       ($2::uuid, chat.default_organization_id(), $3::uuid, 'backup_supervisor')`, tsup, tmember, dept);
});

describe('1. the whole Teachers team reaches every teacher', () => {
  it('manager, supervisors and members reach a teacher nobody is assigned to; outsiders do not', async () => {
    expect(await scope(tmgr, s.teacherId)).toBe('manager');
    expect(await scope(tsup, s.teacherId)).toBe('team');
    expect(await scope(tmember, s.teacherId)).toBe('team');
    expect(await scope(outsider, s.teacherId)).toBeNull();
  });
  it('leaving the department ends the reach at once', async () => {
    await q(`delete from chat.department_member where staff_id = $1::uuid`, tmember);
    expect(await scope(tmember, s.teacherId)).toBeNull();
  });
  it('staff_supervised_teacher_ids lists every teacher for a team member', async () => {
    const rows = await q<{ id: string }>(`select chat.staff_supervised_teacher_ids($1::uuid) as id`, tmember);
    expect(rows.map((r) => r.id)).toContain(s.teacherId);
  });
});

describe('2. the checklist', () => {
  it('has no supervisor step', async () => {
    const [{ state }] = await q<{ state: Record<string, unknown> }>(`select chat.teacher_setup_state($1::uuid) as state`, s.teacherId);
    expect(Object.keys(state)).not.toContain('supervisor');
  });
});

describe('3. children stay narrow', () => {
  it('a team member does not get the supervision seat on a child\'s group', async () => {
    const grp = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
    await q(`update chat.learner set teacher_id = $1::uuid where id = $2::uuid`, s.teacherId, s.learnerId);
    const [{ ok }] = await q<{ ok: boolean }>(`select chat.seat_eligible_supervision($1::uuid, $2::uuid, now()) as ok`, tmember, grp);
    expect(ok).toBe(false);
    const [{ ok: mgr }] = await q<{ ok: boolean }>(`select chat.seat_eligible_supervision($1::uuid, $2::uuid, now()) as ok`, tmgr, grp);
    expect(mgr).toBe(true);
  });
});

describe('4. nobody is unsupervised', () => {
  it('a supervisor of the Teachers department can leave it, and no teacher becomes "unsupervised"', async () => {
    await q(`delete from chat.department_member where staff_id = $1::uuid`, tsup);
    const [{ since }] = await q<{ since: Date | null }>(`select chat.work_task_unsupervised_since($1::uuid) as since`, s.teacherId);
    expect(since).toBeNull();
  });
});

describe('5. a teacher\'s decisions go to the Teachers manager', () => {
  it('work_task_teacher_owner is the manager, even when an old assignment row exists', async () => {
    await q(`insert into chat.teacher_supervisor_assignment (teacher_id, organization_id, supervisor_id) values ($1::uuid, chat.default_organization_id(), $2::uuid)`, s.teacherId, tsup);
    const [{ o }] = await q<{ o: string }>(`select chat.work_task_teacher_owner($1::uuid)::text as o`, s.teacherId);
    expect(o).toBe(tmgr);
  });
});

describe('6. old assignment rows are inert', () => {
  it('a row left behind grants an outsider nothing', async () => {
    await q(`insert into chat.teacher_supervisor_assignment (teacher_id, organization_id, supervisor_id) values ($1::uuid, chat.default_organization_id(), $2::uuid)`, s.teacherId, tsup);
    expect(await scope(outsider, s.teacherId)).toBeNull();
  });
});
