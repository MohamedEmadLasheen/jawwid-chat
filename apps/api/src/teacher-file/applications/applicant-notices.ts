import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { ManagementNoticesService } from '../../communication/notifications/management-notices.service';
import { hiringGate } from './hiring-gate';
import { applicationGate } from './teacher-application-gate';

/**
 * Management app (owner, 2027-01-02): who is told of an applicant. Lives here because the applicants' tables are confined to
 * src/teacher-file (test/unit/privacy/teacher-file-confinement.spec.ts); the delivery (once, quiet hours, mute, the fixed
 * generic texts) is ManagementNoticesService.tell.
 *
 *   staff applicant        the manager of the job's department, else the super admin (the gate's own rule: "a department with no
 *                          manager is handled by the super admin")
 *   teacher applicant      the Teachers manager and the teachers' supervisors (members of the Teachers department)
 *   ready for the owner    a staff applicant who reached the management meeting: the super admin, not told of their own move
 *
 * Each candidate must pass the gate the web endpoint uses (hiringGate / applicationGate), so nobody is told of an applicant
 * they could not open. Never the applicant's name, subject, answers or files: the notice carries an id and nothing else.
 */
@Injectable()
export class ApplicantNotices {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly notices: ManagementNoticesService,
  ) {}

  /** A new application arrived (after the commit; best effort). */
  async arrived(applicationId: string): Promise<void> {
    await this.notices.safely('applicant', async () => {
      const [a] = await this.prisma.$queryRaw<Array<{ organization_id: string; circle: string; department_key: string | null }>>`
        SELECT a.organization_id::text AS organization_id, a.circle, j.department_key
          FROM chat.teacher_application a LEFT JOIN chat.hiring_job j ON j.id = a.job_id
         WHERE a.id = ${applicationId}::uuid`;
      if (!a) return;
      const subject = { type: 'application', id: applicationId };
      const refs = { applicationId };
      if (a.circle === 'hiring') {
        const managers = a.department_key ? await this.hiringManagers(a.organization_id, a.department_key) : [];
        await this.notices.tell({
          kind: 'applicant_staff', organizationId: a.organization_id, once: applicationId, subject, refs,
          recipients: managers.length > 0 ? managers : await this.notices.superAdmins(a.organization_id),
          authorize: (id) => this.mayHire(id, a.department_key),
        });
        return;
      }
      await this.notices.tell({
        kind: 'applicant_teacher', organizationId: a.organization_id, once: applicationId, subject, refs,
        recipients: await this.teachersTeam(a.organization_id),
        authorize: (id) => this.mayReviewTeachers(id),
      });
    });
  }

  /** A staff application entered `stage`, where only the super admin moves it on (the management meeting). `byStaffId` made the move. */
  async readyForOwner(applicationId: string, stage: string, byStaffId: string | null): Promise<void> {
    await this.notices.safely('applicant_final', async () => {
      const [a] = await this.prisma.$queryRaw<Array<{ organization_id: string; circle: string }>>`
        SELECT organization_id::text AS organization_id, circle FROM chat.teacher_application WHERE id = ${applicationId}::uuid`;
      if (!a || a.circle !== 'hiring') return;
      await this.notices.tell({
        kind: 'applicant_final', organizationId: a.organization_id, once: `${applicationId}:${stage}`,
        subject: { type: 'application', id: applicationId }, refs: { applicationId },
        recipients: await this.notices.superAdmins(a.organization_id),
        authorize: async (id) => id !== byStaffId && (await this.tryHiring(id))?.isOwner === true,
      });
    });
  }

  private async hiringManagers(organizationId: string, departmentKey: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT s.id::text AS id
        FROM chat.hiring_department hd
        JOIN chat.department d ON d.organization_id = hd.organization_id
         AND ((hd.department_id IS NOT NULL AND d.id = hd.department_id)
              OR (hd.department_id IS NULL AND hd.department_kind IS NOT NULL AND d.kind = hd.department_kind))
        JOIN chat.staff s ON s.id = d.manager_id AND s.is_active AND s.left_at IS NULL
       WHERE hd.organization_id = ${organizationId}::uuid AND hd.key = ${departmentKey}`;
    return rows.map((r) => r.id);
  }

  /** The Teachers manager and the members of the Teachers department who supervise (admin / coverage roles). */
  private async teachersTeam(organizationId: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s.id::text AS id FROM chat.department d JOIN chat.staff s ON s.id = d.manager_id AND s.is_active AND s.left_at IS NULL
       WHERE d.organization_id = ${organizationId}::uuid AND d.kind = 'teachers'
      UNION
      SELECT s.id::text FROM chat.department d
        JOIN chat.department_member m ON m.department_id = d.id
        JOIN chat.staff s ON s.id = m.staff_id AND s.is_active AND s.left_at IS NULL AND s.role IN ('admin', 'coverage')
       WHERE d.organization_id = ${organizationId}::uuid AND d.kind = 'teachers'`;
    return rows.map((r) => r.id);
  }

  private async tryHiring(staffId: string) {
    try {
      return await hiringGate(this.prisma, this.conversations, staffId);
    } catch {
      return null;
    }
  }

  private async mayHire(staffId: string, departmentKey: string | null): Promise<boolean> {
    const g = await this.tryHiring(staffId);
    if (!g) return false;
    return g.isOwner || (departmentKey !== null && g.departments.includes(departmentKey));
  }

  private async mayReviewTeachers(staffId: string): Promise<boolean> {
    try {
      await applicationGate(this.prisma, this.conversations, staffId);
      return true;
    } catch {
      return false;
    }
  }
}
