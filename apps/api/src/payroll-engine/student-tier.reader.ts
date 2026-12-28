import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import {
  DEFAULT_TIER_SETTINGS, countStudents, parseTeacherScope, tierSettingsFromConfig,
  type CountAdjust, type StudentCount, type StudentDays, type TeacherScope, type TierSettings,
} from './student-tier-rules';

/**
 * PD-92: the data side of the student-count tiers (reads only). The payroll engine reads it for a draft slip; the tier service reads it for
 * the lists and the settings screen. Nothing here writes, and nothing here is shown outside the payroll gate.
 */
@Injectable()
export class StudentTierReader {
  constructor(private readonly prisma: PrismaService) {}

  async settings(): Promise<TierSettings> {
    const [r] = await this.prisma.$queryRaw<{ value: unknown }[]>`select value from chat.config where key = 'payroll.student_tiers'`;
    return r ? tierSettingsFromConfig(r.value) : DEFAULT_TIER_SETTINGS;
  }

  /** Each teacher's scope (null = not set). Teachers with no file row are null. */
  async scopes(teacherIds: string[]): Promise<Map<string, TeacherScope | null>> {
    const out = new Map<string, TeacherScope | null>(teacherIds.map((id) => [id, null]));
    if (teacherIds.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; student_scope: string | null }[]>`
      select teacher_id::text, student_scope from chat.teacher_file where teacher_id = any(${teacherIds}::uuid[])`;
    for (const r of rows) out.set(r.teacher_id, parseTeacherScope(r.student_scope));
    return out;
  }

  /** The adjustments (added or removed students) of these teachers for the month. */
  async adjusts(teacherIds: string[], first: string): Promise<(CountAdjust & { teacherId: string; name: string })[]> {
    if (teacherIds.length === 0) return [];
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; learner_id: string; name: string; action: 'add' | 'remove'; reason: string }[]>`
      select a.teacher_id::text, a.learner_id::text, l.name, a.action, a.reason
        from chat.payroll_student_adjust a join chat.learner l on l.id = a.learner_id
       where a.teacher_id = any(${teacherIds}::uuid[]) and a.month = ${first}::date order by a.set_at`;
    return rows.map((r) => ({ teacherId: r.teacher_id, learnerId: r.learner_id, name: r.name, action: r.action, reason: r.reason }));
  }

  /** The count of every given teacher (each with its own scope) for the month: a few queries for all of them. */
  async counts(scopes: ReadonlyMap<string, TeacherScope | null>, first: string, settings: TierSettings): Promise<Map<string, StudentCount>> {
    const ids = [...scopes.keys()];
    const out = new Map<string, StudentCount>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; learner_id: string; name: string; days: number; is_arab: boolean | null; category: string | null }[]>`
      select d.teacher_id::text, d.learner_id::text, l.name, d.days, m.is_arab, c.category
        from chat.teacher_student_days(${ids}::uuid[], ${first}::date) d
        join chat.learner l on l.id = d.learner_id
        left join chat.learner_arab_mark m on m.learner_id = l.id
        left join chat.learner_enrollment e on e.learner_id = l.id
        left join chat.course c on c.id = e.course_id`;
    const adjusts = await this.adjusts(ids, first);
    // A student a manager added who has no day with the teacher is still a row (0 days).
    const marks = await this.markOf(adjusts.filter((a) => !rows.some((r) => r.teacher_id === a.teacherId && r.learner_id === a.learnerId)).map((a) => a.learnerId));
    for (const id of ids) {
      const mine: StudentDays[] = rows.filter((r) => r.teacher_id === id).map((r) => ({ learnerId: r.learner_id, name: r.name, days: r.days, isArab: r.is_arab, category: r.category }));
      const adj = adjusts.filter((a) => a.teacherId === id);
      for (const a of adj) {
        if (!mine.some((r) => r.learnerId === a.learnerId)) mine.push({ learnerId: a.learnerId, name: a.name, days: 0, isArab: marks.get(a.learnerId)?.isArab ?? null, category: marks.get(a.learnerId)?.category ?? null });
      }
      out.set(id, countStudents(scopes.get(id) ?? null, mine, adj, settings.minDays));
    }
    return out;
  }

  private async markOf(learnerIds: string[]): Promise<Map<string, { isArab: boolean | null; category: string | null }>> {
    if (learnerIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ learner_id: string; is_arab: boolean | null; category: string | null }[]>`
      select l.id::text as learner_id, m.is_arab, c.category
        from chat.learner l
        left join chat.learner_arab_mark m on m.learner_id = l.id
        left join chat.learner_enrollment e on e.learner_id = l.id
        left join chat.course c on c.id = e.course_id
       where l.id = any(${learnerIds}::uuid[])`;
    return new Map(rows.map((r) => [r.learner_id, { isArab: r.is_arab, category: r.category }]));
  }
}
