import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import type { Actor } from './types';

/**
 * Which teachers a member of the Teachers department works on: all of them.
 * A teacher has no single supervisor; the whole Teachers department (its manager
 * and every member) reaches every teacher, and so does the super admin. Callers
 * decide whether the caller is in the department at all (PD-10, PD-12, PD-26);
 * this answers which teachers: every one, or none for anyone who is not live staff.
 */
export type TeacherScope = { all: true } | { all: false; teacherIds: ReadonlySet<string> };

export const ALL_TEACHERS: TeacherScope = Object.freeze({ all: true });

export function scopeCovers(scope: TeacherScope, teacherId: string | null | undefined): boolean {
  if (scope.all) return true;
  return !!teacherId && scope.teacherIds.has(teacherId);
}

@Injectable()
export class TeacherScopeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The teachers `actor` works on. Callers have already decided the actor is
   * in the Teachers department (or is the super admin); this only narrows.
   * Anyone else gets no teacher at all.
   */
  async scopeOf(actor: Actor, _at: Date = new Date()): Promise<TeacherScope> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return { all: false, teacherIds: new Set() };
    return ALL_TEACHERS;
  }

  /** Is this one teacher in the actor's scope (see scopeOf)? */
  async covers(actor: Actor, teacherId: string | null | undefined): Promise<boolean> {
    return scopeCovers(await this.scopeOf(actor), teacherId);
  }

  // ------------------------------------------------------------------
  // PD-26 amendment (owner 2026-10-27): the Teacher Supervision page's bases
  // ------------------------------------------------------------------

  /**
   * Who works the Teacher Supervision page, and on what basis: the super admin;
   * the Teachers department (as before, narrowed by the PD-35 switch); or an
   * Operations supervisor, for the teachers of their own families. Anyone else:
   * null. Someone in both gets the Teachers department's rights (the basis
   * returned) and BOTH sets of teachers (pageScopeOf).
   */
  async pageBasis(actor: Actor): Promise<PageBasis | null> {
    return primaryBasis(await this.pageBases(actor));
  }

  /** Every basis the caller holds -- the Teachers department and Operations are not exclusive. */
  async pageBases(actor: Actor): Promise<PageBases> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return NO_BASES;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return decidePageBases(actor, null, null);
    const [row] = await this.prisma.$queryRaw<Array<{ teachers: string | null; operations: string | null }>>`
      SELECT chat.teachers_department_role(${actor.actorId}::uuid) AS teachers,
             (SELECT CASE WHEN EXISTS (SELECT 1 FROM chat.department d
                                        WHERE d.kind = 'operations' AND d.manager_id = ${actor.actorId}::uuid
                                          AND d.organization_id = ${actor.organizationId}::uuid) THEN 'manager'
                          WHEN EXISTS (SELECT 1 FROM chat.department_member m
                                         JOIN chat.department d ON d.id = m.department_id
                                        WHERE d.kind = 'operations' AND m.staff_id = ${actor.actorId}::uuid
                                          AND d.organization_id = ${actor.organizationId}::uuid) THEN 'member'
                     END) AS operations`;
    return decidePageBases(actor, asDepartmentRole(row?.teachers), asDepartmentRole(row?.operations));
  }

  /**
   * The teachers an Operations supervisor works on: chat.operations_teacher_ids,
   * the database's own rule (the PD-26 guards read the same function), so the
   * page and the backstop cannot disagree. Never department-wide, whatever the
   * PD-35 switch says.
   */
  async operationsScopeOf(actor: Actor, at: Date = new Date()): Promise<TeacherScope> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return { all: false, teacherIds: new Set() };
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM chat.operations_teacher_ids(${actor.actorId}::uuid, ${at}::timestamptz) AS id`;
    return { all: false, teacherIds: new Set(rows.map((r) => r.id)) };
  }

  /** The teachers this caller works on, on the Teacher Supervision page. None without a basis. */
  async pageScopeOf(actor: Actor, at: Date = new Date()): Promise<TeacherScope> {
    return (await this.pageRowsOf(actor, at)).teachers;
  }

  async pageCovers(actor: Actor, teacherId: string | null | undefined): Promise<boolean> {
    return scopeCovers(await this.pageScopeOf(actor), teacherId);
  }

  /**
   * The page's scope down to the child (review of #175, P2-4). A teacher reached
   * through the Teachers department (or the super admin) shows whole; a teacher
   * reached ONLY through Operations shows their teacher-level rows (leave,
   * suspension, a management complaint) and, of the rows about one child or
   * family (a lesson, its lateness, a parent's complaint or feedback), only
   * those of the caller's own learners -- chat.operations_learner_ids, the
   * database's rule again.
   */
  async pageRowsOf(actor: Actor, at: Date = new Date()): Promise<PageScope> {
    const bases = await this.pageBases(actor);
    const whole: TeacherScope = bases.teachers ? await this.scopeOf(actor, at) : NO_TEACHERS;
    if (!bases.operations || whole.all) return { teachers: whole, whole, learnerIds: new Set(), familyIds: new Set() };
    return this.operationsOnlyRows(actor, whole, at);
  }

  /**
   * An Operations supervisor's rows and nothing else: their own teachers
   * (chat.operations_teacher_ids), and of those only the rows about their own
   * learners and families. Teachers-department rights are NOT added, so a
   * caller who also sits in the Teachers department as a member is not widened
   * (the teacher follow-up report reads this).
   */
  async operationsOnlyRows(actor: Actor, whole: TeacherScope = NO_TEACHERS, at: Date = new Date()): Promise<PageScope> {
    const [ops, rows] = await Promise.all([
      this.operationsScopeOf(actor, at),
      this.prisma.$queryRaw<Array<{ learner: string; family: string }>>`
        SELECT l.id::text AS learner, l.family_id::text AS family
          FROM chat.learner l
         WHERE l.id IN (SELECT chat.operations_learner_ids(${actor.actorId}::uuid, ${at}::timestamptz))`,
    ]);
    return {
      teachers: unionScopes(whole, ops),
      whole,
      learnerIds: new Set(rows.map((r) => r.learner)),
      familyIds: new Set(rows.map((r) => r.family)),
    };
  }

  // ------------------------------------------------------------------
  // PD-52 PR-5: the Sales basis of the teacher-records pages
  // ------------------------------------------------------------------

  /** 'manager' | 'member' when the caller is in Sales (role re-checked, chat.sales_basis); else null. */
  async salesBasis(actor: Actor): Promise<'manager' | 'member' | null> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return null;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return null;
    const [row] = await this.prisma.$queryRaw<Array<{ basis: string | null }>>`SELECT chat.sales_basis(${actor.actorId}::uuid) AS basis`;
    return row?.basis === 'manager' || row?.basis === 'member' ? row.basis : null;
  }

  /**
   * Sales' rows (plan §5.4): the teachers of the trials it reads and the
   * current teachers of the families it owns, and of those only the rows about
   * one of those children or trial families -- never a teacher-level row
   * (`teacherLevel` covers nobody). The database's own functions, so the page
   * and the insert guards (chat.may_record_teacher_row) cannot disagree.
   */
  async salesRowsOf(actor: Actor, at: Date = new Date()): Promise<PageScope> {
    if (!(await this.salesBasis(actor))) return EMPTY_PAGE;
    const [teachers, learners, prospects] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.sales_teacher_ids(${actor.actorId}::uuid, ${at}::timestamptz) AS id`,
      this.prisma.$queryRaw<Array<{ learner: string; family: string }>>`
        SELECT l.id::text AS learner, l.family_id::text AS family
          FROM chat.learner l WHERE l.id IN (SELECT chat.sales_learner_ids(${actor.actorId}::uuid))`,
      this.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.sales_prospect_ids(${actor.actorId}::uuid, ${at}::timestamptz) AS id`,
    ]);
    return {
      teachers: { all: false, teacherIds: new Set(teachers.map((r) => r.id)) },
      whole: NO_TEACHERS,
      learnerIds: new Set(learners.map((r) => r.learner)),
      familyIds: new Set(learners.map((r) => r.family)),
      prospectIds: new Set(prospects.map((r) => r.id)),
      teacherLevel: NO_TEACHERS,
    };
  }

  /**
   * Owner 2026-12-17: is this a manager or a member of an Operations or a Sales department (the role re-checked,
   * chat.is_teacher_records_clerk)? They see every teacher on the teacher-records pages and record lateness and
   * absences for, and excuse, any of them. The super admin and the Teachers department are not "clerks": they
   * already work every teacher.
   */
  async recordsClerk(actor: Actor): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return false;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return false;
    const [row] = await this.prisma.$queryRaw<Array<{ clerk: boolean | null }>>`
      SELECT chat.is_teacher_records_clerk(${actor.actorId}::uuid, ${actor.organizationId}::uuid) AS clerk`;
    return row?.clerk === true;
  }

  /** The teacher-records pages' rows: the PD-26 page's for its bases, else Sales'; a clerk's teachers are every teacher. */
  async recordsRowsOf(actor: Actor, at: Date = new Date()): Promise<PageScope> {
    const own = (await this.pageBasis(actor)) !== null ? await this.pageRowsOf(actor, at) : await this.salesRowsOf(actor, at);
    return (await this.recordsClerk(actor)) ? clerkPage(own) : own;
  }

  /** Each lesson's learner (null for a trial) and trial family (PD-52), for pageRowVisible. */
  async lessonsAbout(lessonIds: Iterable<string>): Promise<Map<string, { learnerId: string | null; prospectId: string | null }>> {
    const ids = [...new Set(lessonIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.lesson.findMany({ where: { id: { in: ids } }, select: { id: true, learnerId: true, prospectId: true } });
    return new Map(rows.map((r) => [r.id, { learnerId: r.learnerId, prospectId: r.prospectId }]));
  }

  /** Each lesson's learner (null for a trial), for pageRowVisible. */
  async learnersOfLessons(lessonIds: Iterable<string>): Promise<Map<string, string | null>> {
    const ids = [...new Set(lessonIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.lesson.findMany({ where: { id: { in: ids } }, select: { id: true, learnerId: true } });
    return new Map(rows.map((r) => [r.id, r.learnerId]));
  }





}

const NO_TEACHERS: TeacherScope = Object.freeze({ all: false, teacherIds: new Set<string>() });

/**
 * A clerk's page: every teacher is on it (the pickers, the strips), but each row keeps the visibility it had --
 * a teacher-level row (leave, a suspension, a management complaint) only for the teachers they already worked,
 * a row about one child only for their own children or trials.
 */
export function clerkPage(own: PageScope): PageScope {
  return { ...own, teachers: ALL_TEACHERS, teacherLevel: own.teacherLevel ?? own.teachers };
}

function unionScopes(a: TeacherScope, b: TeacherScope): TeacherScope {
  if (a.all || b.all) return ALL_TEACHERS;
  return { all: false, teacherIds: new Set([...a.teacherIds, ...b.teacherIds]) };
}

/**
 * The Teacher Supervision page's scope, by row. `teachers`: every teacher on
 * the page. `whole`: those whose rows show whole. The rest are Operations-only:
 * their rows about one child show only for `learnerIds` / `familyIds`.
 */
export interface PageScope {
  teachers: TeacherScope;
  whole: TeacherScope;
  learnerIds: ReadonlySet<string>;
  familyIds: ReadonlySet<string>;
  /** PD-52 (Sales): the trial families whose rows show. Absent: none. */
  prospectIds?: ReadonlySet<string>;
  /** PD-52 (Sales): the teachers whose teacher-level rows show. Absent: every teacher on the page. */
  teacherLevel?: TeacherScope;
}

const EMPTY_PAGE: PageScope = Object.freeze({
  teachers: NO_TEACHERS,
  whole: NO_TEACHERS,
  learnerIds: new Set<string>(),
  familyIds: new Set<string>(),
  prospectIds: new Set<string>(),
  teacherLevel: NO_TEACHERS,
});

/**
 * May this row show? `about` is the child or family it is about; null for a
 * teacher-level row. A lesson with no learner (a trial) is about a prospect,
 * not one of the caller's families: pass `{ learnerId: null }`, never null.
 */
export function pageRowVisible(
  scope: PageScope,
  teacherId: string | null | undefined,
  about: { learnerId?: string | null; familyId?: string | null; prospectId?: string | null } | null,
): boolean {
  if (!scopeCovers(scope.teachers, teacherId)) return false;
  if (scopeCovers(scope.whole, teacherId)) return true;
  // PD-52: Sales sees no teacher-level row.
  if (about === null) return scope.teacherLevel ? scopeCovers(scope.teacherLevel, teacherId) : true;
  if (about.learnerId) return scope.learnerIds.has(about.learnerId);
  if (about.familyId) return scope.familyIds.has(about.familyId);
  if (about.prospectId) return scope.prospectIds?.has(about.prospectId) ?? false;
  return false;
}

export type PageBasis = 'super_admin' | 'teachers' | 'operations';
type DepartmentRole = 'manager' | 'member' | null;

function asDepartmentRole(raw: string | null | undefined): DepartmentRole {
  return raw === 'manager' || raw === 'member' ? raw : null;
}

export interface PageBases {
  superAdmin: boolean;
  teachers: boolean;
  operations: boolean;
}

const NO_BASES: PageBases = Object.freeze({ superAdmin: false, teachers: false, operations: false });

/**
 * PD-26 amendment, the pure part: the role is re-checked against the department
 * relation, as PD-12 does (a manager row counts for role manager; a member row
 * for admin or coverage), so a stale row grants nothing. The super admin holds
 * the Teachers basis whole.
 */
export function decidePageBases(actor: Actor, teachers: DepartmentRole, operations: DepartmentRole): PageBases {
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return NO_BASES;
  if (actor.staffRole === StaffRole.SUPER_ADMIN) return { superAdmin: true, teachers: true, operations: false };
  const fits = (role: DepartmentRole) =>
    (role === 'manager' && actor.staffRole === StaffRole.MANAGER) ||
    (role === 'member' && (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE));
  return { superAdmin: false, teachers: fits(teachers), operations: fits(operations) };
}

/** The rights the page grants: the strongest basis held (super admin, then Teachers, then Operations). */
export function primaryBasis(bases: PageBases): PageBasis | null {
  if (bases.superAdmin) return 'super_admin';
  if (bases.teachers) return 'teachers';
  if (bases.operations) return 'operations';
  return null;
}

export function decidePageBasis(actor: Actor, teachers: DepartmentRole, operations: DepartmentRole): PageBasis | null {
  return primaryBasis(decidePageBases(actor, teachers, operations));
}
