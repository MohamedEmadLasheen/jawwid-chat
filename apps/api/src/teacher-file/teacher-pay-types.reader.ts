import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import type { PayType, TeacherPayTypes } from '../communication/announcements/pay-type.port';

/**
 * PD-72 phase 2: the ONLY payroll read an announcement may cause, and it reads one classification.
 *
 * The query selects `teacher_id` and `salary_type` and nothing else: no amount, no rate, no currency, no reason.
 * "Current" = the latest terms (effective month, then creation order) whose effective month has begun in the
 * academy calendar. Teachers with no such terms are simply absent (the caller reports them as unknown).
 * Every caller audits its use (`announcement.paytype_read`); this reader writes no row and returns no identity of pay.
 */
@Injectable()
export class TeacherPayTypesReader implements TeacherPayTypes {
  constructor(private readonly prisma: PrismaService) {}

  async currentByTeacher(organizationId: string): Promise<ReadonlyMap<string, PayType>> {
    const rows = await this.prisma.$queryRaw<Array<{ teacher_id: string; salary_type: string }>>`
      SELECT DISTINCT ON (t.teacher_id) t.teacher_id::text AS teacher_id, t.salary_type
        FROM chat.teacher_pay_terms t
       WHERE t.organization_id = ${organizationId}::uuid
         AND t.effective_month <= chat.academy_month(now())
       ORDER BY t.teacher_id, t.effective_month DESC, t.created_at DESC`;
    const out = new Map<string, PayType>();
    for (const r of rows) if (r.salary_type === 'shift' || r.salary_type === 'hourly') out.set(r.teacher_id, r.salary_type);
    return out;
  }
}
