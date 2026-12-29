import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind } from '../communication/contracts/vocab';
import { writeArabMark } from './arab-mark-write';
import { forbidden, invalid, parseUuid } from '../finance/finance-rules';
import { canSetArabMark } from '../payroll-engine/student-tier-rules';

interface Marker { orgId: string; staffId: string }

/** One teacher's whole list at once ("select all"): a teacher with hundreds of students must not hit a wall. */
const MAX_BULK = 5000;

/**
 * PD-93: the Arab mark of a student ("this student is an Arab") that the teacher's hourly tier reads. Its own door on purpose: it is open to
 * the operations and teachers departments, which may not open the teachers' payroll, so nothing here returns a pay figure, a rate, a count or a
 * tier. The super admin, the managers of Operations and Teachers, and the members of those two departments may set it (enforced here);
 * everyone else gets a 403. Every change is a row in chat.payroll_event (who, what, when).
 */
@Injectable()
export class StudentArabMarkService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** The signed-in staff member who may set the mark; a 403 for anyone else. */
  private async marker(actorId: string): Promise<Marker> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) throw forbidden('only staff set the Arab mark');
    const orgId = actor.organizationId;
    const managed = await this.prisma.$queryRaw<{ kind: string }[]>`select kind from chat.department where manager_id = ${actor.actorId}::uuid and organization_id = ${orgId}::uuid`;
    const member = await this.prisma.$queryRaw<{ kind: string }[]>`
      select d.kind from chat.department_member m join chat.department d on d.id = m.department_id where m.staff_id = ${actor.actorId}::uuid and d.organization_id = ${orgId}::uuid`;
    const ok = canSetArabMark({ role: actor.staffRole, managedKinds: new Set(managed.map((m) => m.kind)), memberKinds: new Set(member.map((m) => m.kind)) });
    if (!ok) throw forbidden('the Arab mark is set by the super admin, the Operations and Teachers managers and those two departments');
    return { orgId, staffId: actor.actorId };
  }

  /** Whether the signed-in staff member may set the mark (the screens show the controls only then). Never an error. */
  async access(actorId: string) {
    try {
      await this.marker(actorId);
      return { canSet: true };
    } catch {
      return { canSet: false };
    }
  }

  /**
   * One teacher's current students with their mark: the quick tick list, and a summary the supervisors read instead of counting by hand
   * (total, Arab, non-Arab, not chosen yet, and how many asked for the teacher by name: the same payroll_name_request rows the +10 reads).
   * No pay figure, rate or tier here.
   */
  async forTeacher(actorId: string, teacherId: string) {
    const m = await this.marker(actorId);
    parseUuid(teacherId, 'teacherId');
    const [t] = await this.prisma.$queryRaw<{ id: string; name: string }[]>`select id::text, name from chat.teacher where id = ${teacherId}::uuid and organization_id = ${m.orgId}::uuid`;
    if (!t) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such teacher', 404);
    const students = await this.prisma.$queryRaw<{ learner_id: string; name: string; is_arab: boolean | null; category: string | null; by_name: boolean }[]>`
      select l.id::text as learner_id, l.name, a.is_arab, c.category,
             exists (select 1 from chat.payroll_name_request n where n.learner_id = l.id and n.teacher_id = l.teacher_id) as by_name
        from chat.learner l
        left join chat.learner_arab_mark a on a.learner_id = l.id
        left join chat.learner_enrollment e on e.learner_id = l.id
        left join chat.course c on c.id = e.course_id
       where l.teacher_id = ${teacherId}::uuid and l.purged_at is null and l.organization_id = ${m.orgId}::uuid
       order by l.name`;
    const rows = students.map((s) => ({ learnerId: s.learner_id, name: s.name, isArab: s.is_arab, courseCategory: s.category, byName: s.by_name }));
    return { teacher: t, summary: summarize(rows), students: rows };
  }

  /** The mark of one student, for the place a student is assigned to a teacher. */
  async ofLearner(actorId: string, learnerId: string) {
    const m = await this.marker(actorId);
    parseUuid(learnerId, 'learnerId');
    const [r] = await this.prisma.$queryRaw<{ is_arab: boolean | null }[]>`
      select a.is_arab from chat.learner l left join chat.learner_arab_mark a on a.learner_id = l.id where l.id = ${learnerId}::uuid and l.organization_id = ${m.orgId}::uuid`;
    if (!r) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such student', 404);
    return { learnerId, isArab: r.is_arab };
  }

  /** Mark a student Arab (true), not Arab (false), or clear the mark (null). */
  async set(actorId: string, body: Record<string, unknown>) {
    const m = await this.marker(actorId);
    const learnerId = parseUuid(body.learnerId, 'learnerId');
    const isArab = body.isArab;
    if (isArab !== true && isArab !== false && isArab !== null) throw invalid('isArab must be true, false or null');
    const [l] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.learner where id = ${learnerId}::uuid and organization_id = ${m.orgId}::uuid and purged_at is null`;
    if (!l) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such student', 404);
    await this.setInTx(this.prisma, m, learnerId, isArab);
    return { learnerId, isArab };
  }

  /** Written in one transaction with its log row. */
  async setInTx(db: PrismaService, m: Marker, learnerId: string, isArab: boolean | null) {
    await db.$transaction((tx) => writeArabMark(tx, this.audit, m, learnerId, isArab));
  }

  /**
   * Many students at once ("select several or all, then Arab / non-Arab"): one transaction, so it all happens or none of it. Only the students
   * of the named teacher (the list the person is looking at) can be changed this way: a stale or foreign id is refused, not skipped.
   */
  async setMany(actorId: string, body: Record<string, unknown>) {
    const m = await this.marker(actorId);
    const teacherId = parseUuid(body.teacherId, 'teacherId');
    const isArab = body.isArab;
    if (isArab !== true && isArab !== false && isArab !== null) throw invalid('isArab must be true, false or null');
    if (!Array.isArray(body.learnerIds) || body.learnerIds.length < 1 || body.learnerIds.length > MAX_BULK) throw invalid(`learnerIds: 1 to ${MAX_BULK} students`);
    const ids = [...new Set(body.learnerIds.map((x) => parseUuid(x, 'learnerIds')))];
    const own = await this.prisma.$queryRaw<{ id: string }[]>`
      select id::text from chat.learner where teacher_id = ${teacherId}::uuid and organization_id = ${m.orgId}::uuid and purged_at is null and id = any(${ids}::uuid[])`;
    if (own.length !== ids.length) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'some of these students are not this teacher\'s: reload the list', 404);
    let changed = 0;
    await this.prisma.$transaction(async (tx) => {
      for (const id of ids) if (await writeArabMark(tx, this.audit, m, id, isArab, 'Arab mark set for several students')) changed += 1;
    });
    return { teacherId, isArab, requested: ids.length, changed };
  }
}

/** The numbers a supervisor reads at a glance; Arab + non-Arab + not chosen always add up to the total. */
export function summarize(rows: ReadonlyArray<{ isArab: boolean | null; byName: boolean }>) {
  return {
    total: rows.length,
    arab: rows.filter((r) => r.isArab === true).length,
    nonArab: rows.filter((r) => r.isArab === false).length,
    unset: rows.filter((r) => r.isArab === null).length,
    byName: rows.filter((r) => r.byName).length,
  };
}
