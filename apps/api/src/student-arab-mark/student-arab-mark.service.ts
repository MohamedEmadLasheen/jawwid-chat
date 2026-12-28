import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { forbidden, invalid, parseUuid } from '../finance/finance-rules';
import { canSetArabMark } from '../payroll-engine/student-tier-rules';

interface Marker { orgId: string; staffId: string }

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

  /** One teacher's current students with their mark: the quick tick list. No pay. */
  async forTeacher(actorId: string, teacherId: string) {
    const m = await this.marker(actorId);
    parseUuid(teacherId, 'teacherId');
    const [t] = await this.prisma.$queryRaw<{ id: string; name: string }[]>`select id::text, name from chat.teacher where id = ${teacherId}::uuid and organization_id = ${m.orgId}::uuid`;
    if (!t) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such teacher', 404);
    const students = await this.prisma.$queryRaw<{ learner_id: string; name: string; is_arab: boolean | null; category: string | null }[]>`
      select l.id::text as learner_id, l.name, a.is_arab, c.category
        from chat.learner l
        left join chat.learner_arab_mark a on a.learner_id = l.id
        left join chat.learner_enrollment e on e.learner_id = l.id
        left join chat.course c on c.id = e.course_id
       where l.teacher_id = ${teacherId}::uuid and l.purged_at is null and l.organization_id = ${m.orgId}::uuid
       order by l.name`;
    return { teacher: t, students: students.map((s) => ({ learnerId: s.learner_id, name: s.name, isArab: s.is_arab, courseCategory: s.category })) };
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

  /** Written in one transaction with its log row; also used when a student is assigned. */
  async setInTx(db: PrismaService, m: Marker, learnerId: string, isArab: boolean | null) {
    await db.$transaction(async (tx) => {
      const [before] = await tx.$queryRaw<{ is_arab: boolean }[]>`select is_arab from chat.learner_arab_mark where learner_id = ${learnerId}::uuid for update`;
      const was = before?.is_arab ?? null;
      if (was === isArab) return;
      if (isArab === null) await tx.$executeRaw`delete from chat.learner_arab_mark where learner_id = ${learnerId}::uuid`;
      else {
        await tx.$executeRaw`
          insert into chat.learner_arab_mark (learner_id, is_arab, set_by) values (${learnerId}::uuid, ${isArab}, ${m.staffId}::uuid)
          on conflict (learner_id) do update set is_arab = excluded.is_arab, set_by = excluded.set_by, set_at = now()`;
      }
      const month = `${localDay(new Date(), ACADEMY_ZONE).slice(0, 7)}-01`;
      await tx.$executeRaw`
        insert into chat.payroll_event (organization_id, month, action, by_staff_id, detail)
        values (${m.orgId}::uuid, ${month}::date, 'arab_mark_set', ${m.staffId}::uuid, ${JSON.stringify({ learnerId, before: was, after: isArab })}::jsonb)`;
      await this.audit.audit(tx, { actorId: m.staffId, action: 'student.arab_mark_set', entity: 'learner', entityId: learnerId, after: { isArab }, reason: 'Arab mark of a student' });
    });
  }
}
