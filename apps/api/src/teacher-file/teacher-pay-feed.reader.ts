import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';

export type PayTermsRow = { teacher_id: string; salary_type: 'shift' | 'hourly'; currency: string; monthly: bigint | null; hourly: bigint | null };
export type PayAdjustmentRow = { id: string; teacher_id: string; kind: 'bonus' | 'deduction'; amount: bigint; reason: string; decision: string | null; violation_kind: string | null };

/**
 * PD-82: the payroll engine's only window onto the Teacher File's pay tables (PD-10/G-07 keeps them inside
 * src/teacher-file). It reads terms, live adjustments and unpriced decided deductions; it writes nothing.
 */
@Injectable()
export class TeacherPayFeedReader {
  constructor(private readonly prisma: PrismaService) {}

  /** PD-93: which students each teacher teaches (arab / non_arab / both), from the teacher's file; no row or empty = null. */
  async studentScopes(teacherIds: string[]): Promise<{ teacher_id: string; student_scope: string | null }[]> {
    if (teacherIds.length === 0) return [];
    return this.prisma.$queryRaw<{ teacher_id: string; student_scope: string | null }[]>`
      select teacher_id::text, student_scope from chat.teacher_file where teacher_id = any(${teacherIds}::uuid[])`;
  }

  async currencyOf(teacherId: string): Promise<string | null> {
    const [t] = await this.prisma.$queryRaw<{ currency: string }[]>`
      select currency from chat.teacher_pay_terms where teacher_id = ${teacherId}::uuid and effective_month <= date_trunc('month', now())::date order by effective_month desc, created_at desc limit 1`;
    return t?.currency ?? null;
  }

  terms(teacherIds: string[], first: string): Promise<PayTermsRow[]> {
    return this.prisma.$queryRaw<PayTermsRow[]>`
      select distinct on (t.teacher_id) t.teacher_id::text, t.salary_type, t.currency,
             round(t.monthly_amount * 100)::bigint as monthly, round(t.hourly_rate * 100)::bigint as hourly
        from chat.teacher_pay_terms t
       where t.teacher_id = any(${teacherIds}::uuid[]) and t.effective_month <= ${first}::date
       order by t.teacher_id, t.effective_month desc, t.created_at desc`;
  }

  /** PD-85: each teacher's subject (null = unset), for the Teachers list. Teachers with no file row are absent. */
  async subjects(teacherIds: string[]): Promise<Map<string, string | null>> {
    if (teacherIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; subject: string | null }[]>`
      select teacher_id::text, subject from chat.teacher_file where teacher_id = any(${teacherIds}::uuid[])`;
    return new Map(rows.map((r) => [r.teacher_id, r.subject]));
  }

  /** Live rows only (a correction replaces its original). */
  adjustments(teacherIds: string[], first: string): Promise<PayAdjustmentRow[]> {
    return this.prisma.$queryRaw<PayAdjustmentRow[]>`
      select a.id::text, a.teacher_id::text, a.kind, round(a.amount * 100)::bigint as amount, a.reason, v.decision, v.kind as violation_kind
        from chat.teacher_pay_adjustment a left join chat.teacher_violation v on v.id = a.violation_id
       where a.teacher_id = any(${teacherIds}::uuid[]) and a.month = ${first}::date and a.amount > 0
         and not exists (select 1 from chat.teacher_pay_adjustment r where r.replaces = a.id)
       order by a.created_at, a.id`;
  }

  unpriced(teacherIds: string[], first: string): Promise<{ teacher_id: string; n: number }[]> {
    return this.prisma.$queryRaw<{ teacher_id: string; n: number }[]>`
      select v.teacher_id::text, count(*)::int as n
        from chat.teacher_violation v
       where v.teacher_id = any(${teacherIds}::uuid[]) and v.month = ${first}::date and v.decision in ('deduction_1', 'deduction_2')
         and not exists (select 1 from chat.teacher_pay_adjustment a where a.violation_id = v.id and a.replaces is null)
       group by 1`;
  }
}
