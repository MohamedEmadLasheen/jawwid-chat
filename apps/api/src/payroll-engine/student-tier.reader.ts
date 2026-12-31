import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { TeacherPayFeedReader } from '../teacher-file/teacher-pay-feed.reader';
import {
  DEFAULT_TIER_SETTINGS, countStudents, parseTeacherScope, tierSettingsFromConfig,
  type CountAdjust, type StudentCount, type SubjectDays, type TeacherScope, type TierSettings,
} from './student-tier-rules';

/**
 * PD-93: the data side of the student-count tiers (reads only). The payroll engine reads it for a draft slip; the tier service reads it for
 * the lists and the settings screen. Nothing here writes, and nothing here is shown outside the payroll gate.
 */
@Injectable()
export class StudentTierReader {
  constructor(private readonly prisma: PrismaService, private readonly feed: TeacherPayFeedReader = new TeacherPayFeedReader(prisma)) {}

  async settings(): Promise<TierSettings> {
    const [r] = await this.prisma.$queryRaw<{ value: unknown }[]>`select value from chat.config where key = 'payroll.student_tiers'`;
    return r ? tierSettingsFromConfig(r.value) : DEFAULT_TIER_SETTINGS;
  }

  /** Each teacher's scope (null = not set). Teachers with no file row are null. */
  async scopes(teacherIds: string[]): Promise<Map<string, TeacherScope | null>> {
    const out = new Map<string, TeacherScope | null>(teacherIds.map((id) => [id, null]));
    if (teacherIds.length === 0) return out;
    for (const r of await this.feed.studentScopes(teacherIds)) out.set(r.teacher_id, parseTeacherScope(r.student_scope));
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

  /** The subjects switched on for each teacher (besides the ones that count by themselves): every month until removed. */
  async optIns(teacherIds: string[]): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>(teacherIds.map((id) => [id, new Set<string>()]));
    if (teacherIds.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; course_id: string }[]>`
      select teacher_id::text, course_id::text from chat.payroll_teacher_course where teacher_id = any(${teacherIds}::uuid[])`;
    for (const r of rows) out.get(r.teacher_id)?.add(r.course_id);
    return out;
  }

  /** The last held lesson of each (teacher, student): the notice that helps spot a student who stopped without it being recorded. */
  private async lastLessons(teacherIds: string[], learnerIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (teacherIds.length === 0 || learnerIds.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ teacher_id: string; learner_id: string; on: string }[]>`
      select teacher_id::text, learner_id::text, to_char((max(starts_at) at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD') as on
        from chat.lesson
       where teacher_id = any(${teacherIds}::uuid[]) and learner_id = any(${learnerIds}::uuid[]) and outcome = 'held'
       group by teacher_id, learner_id`;
    for (const r of rows) out.set(`${r.teacher_id}:${r.learner_id}`, r.on);
    return out;
  }

  /**
   * The count of every given teacher (each with its own scope) for the month: a few queries for all of them. `preview`: subjects to use instead
   * of the saved ones, per teacher -- what the count WOULD be before anyone saves the choice.
   */
  async counts(
    scopes: ReadonlyMap<string, TeacherScope | null>, first: string, settings: TierSettings, preview?: ReadonlyMap<string, ReadonlySet<string>>,
  ): Promise<Map<string, StudentCount>> {
    const ids = [...scopes.keys()];
    const out = new Map<string, StudentCount>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{
      teacher_id: string; learner_id: string; name: string; is_arab: boolean | null; subject_id: string | null; course_id: string | null;
      course_name: string | null; category: string | null; days: number[]; closed_since: string | null; paused_since: string | null; closed_unsure_since: string | null;
    }[]>`
      select d.teacher_id::text, d.learner_id::text, l.name, m.is_arab, d.subject_id::text, d.course_id::text, c.name as course_name, c.category,
             d.days, d.closed_since::text, d.paused_since::text, d.closed_unsure_since::text
        from chat.teacher_student_subject_days(${ids}::uuid[], ${first}::date) d
        join chat.learner l on l.id = d.learner_id
        left join chat.learner_arab_mark m on m.learner_id = l.id
        left join chat.course c on c.id = d.course_id`;
    const adjusts = await this.adjusts(ids, first);
    const saved = await this.optIns(ids);
    const last = await this.lastLessons(ids, [...new Set(rows.map((r) => r.learner_id).concat(adjusts.map((a) => a.learnerId)))]);
    // A student a manager added who has no day with the teacher is still a row (no subject, no days).
    const marks = await this.markOf(adjusts.filter((a) => !rows.some((r) => r.teacher_id === a.teacherId && r.learner_id === a.learnerId)).map((a) => a.learnerId));
    for (const id of ids) {
      const mine: SubjectDays[] = rows.filter((r) => r.teacher_id === id).map((r) => ({
        learnerId: r.learner_id, name: r.name, isArab: r.is_arab, subjectId: r.subject_id, courseId: r.course_id, courseName: r.course_name,
        category: r.category, days: r.days, closedSince: r.closed_since, pausedSince: r.paused_since, closedUnsureSince: r.closed_unsure_since,
      }));
      const adj = adjusts.filter((a) => a.teacherId === id);
      for (const a of adj) {
        if (!mine.some((r) => r.learnerId === a.learnerId)) {
          mine.push({ learnerId: a.learnerId, name: a.name, isArab: marks.get(a.learnerId)?.isArab ?? null, subjectId: null, courseId: marks.get(a.learnerId)?.courseId ?? null, courseName: null, category: marks.get(a.learnerId)?.category ?? null, days: [], closedSince: null, pausedSince: null });
        }
      }
      const lastOf = new Map([...last].filter(([k]) => k.startsWith(`${id}:`)).map(([k, v]) => [k.slice(id.length + 1), v]));
      out.set(id, countStudents(scopes.get(id) ?? null, mine, adj, settings.minDays, new Set(preview?.get(id) ?? saved.get(id) ?? []), lastOf));
    }
    return out;
  }

  private async markOf(learnerIds: string[]): Promise<Map<string, { isArab: boolean | null; category: string | null; courseId: string | null }>> {
    if (learnerIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<{ learner_id: string; is_arab: boolean | null; category: string | null; course_id: string | null }[]>`
      select l.id::text as learner_id, m.is_arab, c.category, c.id::text as course_id
        from chat.learner l
        left join chat.learner_arab_mark m on m.learner_id = l.id
        left join chat.learner_enrollment e on e.learner_id = l.id
        left join chat.course c on c.id = e.course_id
       where l.id = any(${learnerIds}::uuid[])`;
    return new Map(rows.map((r) => [r.learner_id, { isArab: r.is_arab, category: r.category, courseId: r.course_id }]));
  }
}
