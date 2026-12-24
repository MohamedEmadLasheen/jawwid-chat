import { Injectable } from '@nestjs/common';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { Decision } from '../discipline/ladder';
import { DELETED_ACCOUNT_LABEL } from '../platform/deleted-account';
import { CommError, CommErrorCode } from '../platform/errors';
import { PrismaService } from '../platform/prisma.service';
import { ALL_TEACHERS, pageRowVisible, scopeCovers, type PageScope } from '../platform/teacher-scope';
import type { Actor } from '../platform/types';
import { complaintAbout, familiesOfComplaints } from './complaint-family';
import { aboutOf } from './teacher-records.service';
import { ENTRY_VOID, TeacherFileService } from './teacher-file.service';
import {
  FOLLOWUP_FLAG_KEY,
  FOLLOWUP_ZONE,
  HOURS_BASIS,
  LESSON_BUCKETS,
  addLesson,
  cairoDate,
  cairoMonthRange,
  cairoTime,
  classifyLesson,
  decideFollowupScope,
  emptyCounts,
  followupEnabledFor,
  groupByLength,
  isMonth,
  scheduledMinutes,
  sumCounts,
  type BucketGroups,
  type FollowupScopeKind,
  type LessonBucket,
  type MonthCounts,
} from './teacher-followup.rules';

/** Rows read per list. A teacher's month never gets near it; it only bounds a runaway query. */
const LIST_LIMIT = 1000;
const NOTE_MAX = 200;

export interface FollowupAuthor {
  id: string;
  name: string;
}
/**
 * One line of a list. `label` is a stable code (the UI translates it), `note` the short text when the record has
 * one. `author` is null when nobody is recorded (a parent's own complaint, a system row); `authorDeleted` is true when
 * the recording account was purged (PD-73): the UI then shows "حساب محذوف" (`author` then carries that label).
 */
export interface FollowupItem {
  id: string;
  /** Africa/Cairo calendar date, YYYY-MM-DD. */
  date: string;
  label: string;
  status: string | null;
  note: string | null;
  author: FollowupAuthor | null;
  authorDeleted: boolean;
}

export interface FollowupMonthRow extends MonthCounts {
  teacherId: string;
  name: string;
}
export interface FollowupMonth {
  month: string;
  timezone: typeof FOLLOWUP_ZONE;
  hoursBasis: typeof HOURS_BASIS;
  rows: FollowupMonthRow[];
  totals: MonthCounts;
}

/** The lists behind the one-teacher page's numbers: one line per lesson, the same classification the counts use. */
export const LESSON_LIST_KEYS = ['noReport', 'studentNoShow', 'teacherNoShow', 'studentApology', 'teacherApology', 'madeUp', 'subscribedTrials'] as const;
export type LessonListKey = (typeof LESSON_LIST_KEYS)[number];
export interface LessonLine {
  id: string;
  /** Cairo date and time of the lesson (for a make-up: of the EXCUSED lesson, with `madeUpDate` the day it was held). */
  date: string;
  time: string;
  /** The child (or, for a trial, the prospect); null when the family's record was erased. */
  student: string | null;
  madeUpDate?: string;
}
/** `total` is the number the page shows (it equals the count); `items` are the lines this caller may see; `hidden` = total - items.length. */
export interface LessonList {
  total: number;
  hidden: number;
  items: LessonLine[];
}

export type FollowupLessonGroups = Record<LessonBucket, BucketGroups>;
export interface FollowupTeacherMonth {
  month: string;
  timezone: typeof FOLLOWUP_ZONE;
  hoursBasis: typeof HOURS_BASIS;
  teacher: { id: string; name: string };
  lessons: FollowupLessonGroups;
  /** Dated lines behind the numbers (the one-teacher page). */
  lists: Record<LessonListKey, LessonList>;
  lateness: FollowupItem[];
  apologies: FollowupItem[];
  leaves: FollowupItem[];
  complaints: FollowupItem[];
  praise: FollowupItem[];
  certificates: FollowupItem[];
  /** Sections that have no existing record source in the system. Empty when every section is backed by a record. */
  missing: string[];
}

interface Gate {
  actor: Actor;
  kind: Exclude<FollowupScopeKind, 'none'>;
  page: PageScope;
}

/** Records about a set of teachers in one month, each already narrowed to what the caller may see. */
interface Records {
  lateness: Array<{ teacherId: string; item: FollowupItem }>;
  leaves: Array<{ teacherId: string; item: FollowupItem }>;
  complaints: Array<{ teacherId: string; item: FollowupItem }>;
  praise: Array<{ teacherId: string; item: FollowupItem }>;
}

const trimNote = (s: string | null | undefined): string | null => (s ? (s.length > NOTE_MAX ? `${s.slice(0, NOTE_MAX - 1)}…` : s) : null);

/**
 * Teachers department monthly follow-up: READ-ONLY, behind chat.config feature.teachers_followup. It reads the lessons,
 * reports, violations, days off, supervision entries, parent feedback and certificates that already exist; it stores
 * nothing and touches no pay logic. The classification rules are in teacher-followup.rules.ts.
 *
 * Scope is decided here: the super admin and a Teachers department manager see every teacher; an Operations supervisor
 * only their OWN teachers (chat.operations_teacher_ids) and, of those, only the records about their own learners and
 * families (the PD-26 page rule, PageScope); everyone else is refused (403). With the flag off for the caller the two
 * data routes answer 404, as if they did not exist.
 *
 * Authors are never joined: a record whose author account was purged (PD-73: author_erased, or a staff / parent row
 * that is gone or an empty shell) is counted and listed all the same, with `authorDeleted: true`.
 */
@Injectable()
export class TeacherFollowupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly files: TeacherFileService,
  ) {}

  /**
   * chat.config `feature.teachers_followup` = {"staff": ["<staff id>", ...]} ("*" = everyone). No row, or an empty list: off
   * for everyone. Read on every call, so the owner turns it on or off with one row and no deploy.
   */
  protected async flagValue(): Promise<string | undefined> {
    const row = await this.prisma.config.findUnique({ where: { key: FOLLOWUP_FLAG_KEY } });
    const staff = (row?.value as { staff?: unknown } | null)?.staff;
    return Array.isArray(staff) ? staff.filter((s): s is string => typeof s === 'string').join(',') : undefined;
  }

  async access(actorId: string): Promise<{ enabled: boolean; canViewAll: boolean }> {
    const actor = await this.conversations.requireActor(actorId);
    const enabled = followupEnabledFor(await this.flagValue(), actor.actorId);
    const kind = enabled ? await this.scopeKindOf(actor) : 'none';
    return { enabled, canViewAll: kind === 'all' };
  }

  async month(actorId: string, monthParam?: string, teacherParam?: string): Promise<FollowupMonth> {
    const gate = await this.gate(actorId);
    const month = this.requireMonth(monthParam);
    const range = cairoMonthRange(month);
    const org = gate.actor.organizationId as string;

    const teachers = await this.prisma.teacher.findMany({
      where: {
        organizationId: org,
        ...(gate.page.teachers.all ? {} : { id: { in: [...gate.page.teachers.teacherIds] } }),
        // The page's teacher filter: one teacher, still inside the caller's own scope (an id outside it matches nothing).
        ...(teacherParam ? (isUuid(teacherParam) ? { AND: [{ id: teacherParam }] } : { id: NO_TEACHER }) : {}),
      },
      select: { id: true, name: true, isActive: true, leftAt: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const ids = teachers.map((t) => t.id);
    const now = new Date();
    const lessons = ids.length
      ? await this.prisma.lesson.findMany({
          where: { organizationId: org, teacherId: { in: ids }, startsAt: { gte: range.from, lt: range.to } },
          select: { id: true, teacherId: true, kind: true, outcome: true, startsAt: true, endsAt: true, report: { select: { deletedAt: true } } },
        })
      : [];
    const records = await this.records(gate, ids, month, range);

    const byTeacher = new Map<string, MonthCounts>(ids.map((id) => [id, emptyCounts()]));
    const excused: Array<{ id: string; teacherId: string }> = [];
    const trialLessons: Array<{ id: string; teacherId: string }> = [];
    for (const l of lessons) {
      const bucket = classifyLesson({ ...l, hasLiveReport: !!l.report && l.report.deletedAt === null }, now);
      if (bucket) addLesson(byTeacher.get(l.teacherId) as MonthCounts, bucket, scheduledMinutes(l));
      if (bucket === 'studentApology') excused.push({ id: l.id, teacherId: l.teacherId });
      if (bucket === 'trial') trialLessons.push({ id: l.id, teacherId: l.teacherId });
    }
    // The two "of which" numbers, each a subset of the column beside it, so they can never exceed it.
    const [madeUp, subscribed] = await Promise.all([this.madeUpExcuses(org, excused), this.subscribedTrials(org, trialLessons)]);
    for (const id of madeUp) (byTeacher.get(id.teacherId) as MonthCounts).studentApologyMadeUp += 1;
    for (const id of subscribed) (byTeacher.get(id.teacherId) as MonthCounts).trialsSubscribed += 1;
    for (const [key, list] of [['lateness', records.lateness], ['leaves', records.leaves], ['complaints', records.complaints], ['praise', records.praise]] as const) {
      for (const r of list) (byTeacher.get(r.teacherId) as MonthCounts)[key] += 1;
    }

    // Every teacher one row, zero rows included; a teacher who has left and has nothing this month is left out.
    const rows = teachers
      .map((t) => ({ active: t.isActive && t.leftAt === null, row: { teacherId: t.id, name: t.name, ...(byTeacher.get(t.id) as MonthCounts) } }))
      .filter((r) => r.active || hasActivity(r.row))
      .map((r) => r.row);
    return { month, timezone: FOLLOWUP_ZONE, hoursBasis: HOURS_BASIS, rows, totals: sumCounts(rows) };
  }

  /**
   * Of the student-excused lessons of the month, the ones made up: a make-up lesson linked to the excused one
   * (lesson.makeup_for, always set for a make-up) that was actually HELD. A booked one does not count. Each excused lesson
   * counts once (the database allows one live make-up per lesson), and it counts in the month of the EXCUSED lesson,
   * whenever the make-up took place.
   */
  private async madeUpExcuses(org: string, excused: Array<{ id: string; teacherId: string }>) {
    const done = new Set<string>();
    for (const part of chunks(excused.map((e) => e.id))) {
      const rows = await this.prisma.lesson.findMany({
        where: { organizationId: org, kind: 'makeup', outcome: 'held', makeupFor: { in: part } },
        select: { makeupFor: true },
      });
      for (const r of rows) if (r.makeupFor) done.add(r.makeupFor);
    }
    return excused.filter((e) => done.has(e.id));
  }

  /**
   * Of the trial lessons of the month, the ones whose student subscribed: Sales' trial_outcome.result = 'subscribed',
   * the same rule as chat.teacher_trial_stats (the Teacher Statistics screen) and the payroll summary, so the numbers match.
   */
  private async subscribedTrials(org: string, trialLessons: Array<{ id: string; teacherId: string }>) {
    const done = new Set<string>();
    for (const part of chunks(trialLessons.map((e) => e.id))) {
      const rows = await this.prisma.trialOutcome.findMany({ where: { organizationId: org, result: 'subscribed', lessonId: { in: part } }, select: { lessonId: true } });
      for (const r of rows) done.add(r.lessonId);
    }
    return trialLessons.filter((e) => done.has(e.id));
  }

  async teacher(actorId: string, teacherId: string, monthParam?: string): Promise<FollowupTeacherMonth> {
    const gate = await this.gate(actorId);
    const month = this.requireMonth(monthParam);
    const range = cairoMonthRange(month);
    const org = gate.actor.organizationId as string;

    const notFound = new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    if (!isUuid(teacherId)) throw notFound;
    const teacher = await this.prisma.teacher.findUnique({ where: { id: teacherId }, select: { id: true, name: true, organizationId: true } });
    if (!teacher || teacher.organizationId !== org || !scopeCovers(gate.page.teachers, teacher.id)) throw notFound;

    const now = new Date();
    const lessons = await this.prisma.lesson.findMany({
      where: { organizationId: org, teacherId: teacher.id, startsAt: { gte: range.from, lt: range.to } },
      select: {
        id: true, kind: true, outcome: true, startsAt: true, endsAt: true, learnerId: true, prospectId: true,
        excuseCategory: true, absenceBasis: true, outcomeBy: true, outcomeByKind: true, outcomeNote: true,
        report: { select: { deletedAt: true } },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
    const minutes = Object.fromEntries(LESSON_BUCKETS.map((b) => [b, [] as number[]])) as Record<LessonBucket, number[]>;
    const apologyLessons: typeof lessons = [];
    const byBucket = Object.fromEntries(LESSON_BUCKETS.map((b) => [b, [] as typeof lessons])) as Record<LessonBucket, typeof lessons>;
    for (const l of lessons) {
      const bucket = classifyLesson({ ...l, hasLiveReport: !!l.report && l.report.deletedAt === null }, now);
      if (!bucket) continue;
      minutes[bucket].push(scheduledMinutes(l));
      byBucket[bucket].push(l);
      if (bucket === 'studentApology' || bucket === 'teacherApology') apologyLessons.push(l);
    }
    const lists = await this.lessonLists(gate.page, org, teacher.id, byBucket);

    const records = await this.records(gate, [teacher.id], month, range);
    const [apologies, certificates] = await Promise.all([
      this.apologyItems(gate.page, teacher.id, apologyLessons),
      this.certificateItems(org, teacher.id, range),
    ]);
    const items = (rs: Array<{ item: FollowupItem }>) => rs.map((r) => r.item);
    return {
      month,
      timezone: FOLLOWUP_ZONE,
      hoursBasis: HOURS_BASIS,
      teacher: { id: teacher.id, name: teacher.name },
      lessons: Object.fromEntries(LESSON_BUCKETS.map((b) => [b, groupByLength(minutes[b])])) as FollowupLessonGroups,
      lists,
      lateness: items(records.lateness),
      apologies,
      leaves: items(records.leaves),
      complaints: items(records.complaints),
      praise: items(records.praise),
      certificates,
      // Every section above is read from an existing record (violations, lessons, days off, supervision entries,
      // parent feedback, appreciation certificates); none lacks a source.
      missing: [],
    };
  }

  /**
   * One line per lesson behind a number of the one-teacher page. The totals are the month's own counts (same buckets,
   * same make-up and subscription rules); the lines are narrowed to what this caller may already see (pageRowVisible: an
   * Operations supervisor sees their own learners only), and `hidden` says how many they may not, with no name or date.
   */
  private async lessonLists(
    page: PageScope,
    org: string,
    teacherId: string,
    by: Record<LessonBucket, Array<{ id: string; startsAt: Date; learnerId: string | null; prospectId: string | null }>>,
  ): Promise<Record<LessonListKey, LessonList>> {
    type L = { id: string; startsAt: Date; learnerId: string | null; prospectId: string | null };
    const excused = by.studentApology;
    const [subscribed, madeUpAt] = await Promise.all([
      this.subscribedTrials(org, by.trial.map((l) => ({ id: l.id, teacherId }))),
      this.madeUpDates(org, excused.map((l) => l.id)),
    ]);
    const subscribedIds = new Set(subscribed.map((s) => s.id));
    const sources: Record<LessonListKey, L[]> = {
      noReport: by.noReport,
      studentNoShow: by.studentNoShow,
      teacherNoShow: by.teacherNoShow,
      studentApology: by.studentApology,
      teacherApology: by.teacherApology,
      madeUp: excused.filter((l) => madeUpAt.has(l.id)),
      subscribedTrials: by.trial.filter((l) => subscribedIds.has(l.id)),
    };
    const seen = LESSON_LIST_KEYS.flatMap((k) => sources[k]).filter((l) => pageRowVisible(page, teacherId, { learnerId: l.learnerId, prospectId: l.prospectId }));
    const learnerIds = [...new Set(seen.map((l) => l.learnerId).filter((x): x is string => !!x))];
    const prospectIds = [...new Set(seen.map((l) => l.prospectId).filter((x): x is string => !!x))];
    const [learners, prospects] = await Promise.all([
      learnerIds.length ? this.prisma.learner.findMany({ where: { id: { in: learnerIds } }, select: { id: true, name: true, purgedAt: true } }) : [],
      prospectIds.length ? this.prisma.trialProspect.findMany({ where: { id: { in: prospectIds } }, select: { id: true, displayName: true } }) : [],
    ]);
    const studentOf = new Map<string, string | null>([
      ...learners.map((x) => [x.id, x.purgedAt || !x.name ? null : x.name] as const),
      ...prospects.map((x) => [x.id, x.displayName || null] as const),
    ]);
    const build = (key: LessonListKey): LessonList => {
      const all = sources[key];
      const mine = all.filter((l) => pageRowVisible(page, teacherId, { learnerId: l.learnerId, prospectId: l.prospectId }));
      return {
        total: all.length,
        hidden: all.length - mine.length,
        items: mine.map((l) => ({
          id: l.id,
          date: cairoDate(l.startsAt),
          time: cairoTime(l.startsAt),
          student: studentOf.get((l.learnerId ?? l.prospectId) as string) ?? null,
          ...(key === 'madeUp' ? { madeUpDate: cairoDate(madeUpAt.get(l.id) as Date) } : {}),
        })),
      };
    };
    return Object.fromEntries(LESSON_LIST_KEYS.map((k) => [k, build(k)])) as Record<LessonListKey, LessonList>;
  }

  /** Excused lesson id -> the day its (held) make-up took place. The same rule as `madeUpExcuses`. */
  private async madeUpDates(org: string, excusedIds: string[]): Promise<Map<string, Date>> {
    const out = new Map<string, Date>();
    for (const part of chunks(excusedIds)) {
      const rows = await this.prisma.lesson.findMany({
        where: { organizationId: org, kind: 'makeup', outcome: 'held', makeupFor: { in: part } },
        select: { makeupFor: true, startsAt: true },
      });
      for (const r of rows) if (r.makeupFor && !out.has(r.makeupFor)) out.set(r.makeupFor, r.startsAt);
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Gate and scope
  // ------------------------------------------------------------------

  /** Flag first (off => 404, the route does not exist for this caller), then the role (refused => 403). */
  private async gate(actorId: string): Promise<Gate> {
    const actor = await this.conversations.requireActor(actorId);
    if (!followupEnabledFor(await this.flagValue(), actor.actorId)) throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'not found');
    const kind = await this.scopeKindOf(actor);
    if (kind === 'none') throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'the teacher follow-up is for the Teachers department and Operations');
    const page: PageScope =
      kind === 'all'
        ? { teachers: ALL_TEACHERS, whole: ALL_TEACHERS, learnerIds: new Set(), familyIds: new Set() }
        : await this.files.teacherScope.operationsOnlyRows(actor);
    return { actor, kind, page };
  }

  private async scopeKindOf(actor: Actor): Promise<FollowupScopeKind> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return 'none';
    const bases = await this.files.teacherScope.pageBases(actor);
    return decideFollowupScope(bases, actor.staffRole === StaffRole.MANAGER);
  }

  private requireMonth(raw: string | undefined): string {
    if (raw === undefined || raw === '') return cairoDate(new Date()).slice(0, 7);
    if (!isMonth(raw)) throw new CommError(CommErrorCode.VALIDATION, 'month: must be YYYY-MM', 400);
    return raw;
  }

  // ------------------------------------------------------------------
  // Records (no author join anywhere)
  // ------------------------------------------------------------------

  private async records(gate: Gate, teacherIds: string[], month: string, range: { from: Date; to: Date }): Promise<Records> {
    const empty: Records = { lateness: [], leaves: [], complaints: [], praise: [] };
    if (teacherIds.length === 0) return empty;
    const org = gate.actor.organizationId as string;
    const page = gate.page;
    // Days off are calendar dates (no time zone): [1st of the month, 1st of the next).
    const [y, m] = month.split('-').map(Number) as [number, number];
    const dayFrom = new Date(Date.UTC(y, m - 1, 1));
    const nextFirst = new Date(Date.UTC(y, m, 1));

    const [violations, days, entries, feedback] = await Promise.all([
      this.prisma.teacherViolation.findMany({
        where: { organizationId: org, teacherId: { in: teacherIds }, kind: 'late', occurredAt: { gte: range.from, lt: range.to } },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.teacherDayOff.findMany({
        where: { organizationId: org, teacherId: { in: teacherIds }, suspensionId: null, day: { gte: dayFrom, lt: nextFirst } },
        orderBy: [{ day: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.teacherSupervisionEntry.findMany({
        where: { organizationId: org, teacherId: { in: teacherIds }, kind: { in: ['complaint', 'testimonial'] }, createdAt: { gte: range.from, lt: range.to } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
      this.prisma.parentFeedback.findMany({
        where: { organizationId: org, teacherId: { in: teacherIds }, category: 'praise', createdAt: { gte: range.from, lt: range.to } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: LIST_LIMIT,
      }),
    ]);

    const voided = new Set(
      entries.length
        ? (await this.prisma.teacherSupervisionEntry.findMany({ where: { refersTo: { in: entries.map((e) => e.id) }, kind: ENTRY_VOID }, select: { refersTo: true } })).map((v) => v.refersTo as string)
        : [],
    );
    const liveEntries = entries.filter((e) => !voided.has(e.id));
    const complaintRows = liveEntries.filter((e) => e.kind === 'complaint');
    const testimonialRows = liveEntries.filter((e) => e.kind === 'testimonial');

    // Lateness stands as the discipline pages count it: a violation whose lesson was corrected away no longer stands,
    // and an excused one is not counted.
    const lateLessonIds = [...new Set(violations.map((v) => v.lessonId).filter((x): x is string => !!x))];
    const lateLessons = new Map(
      (lateLessonIds.length
        ? await this.prisma.lesson.findMany({ where: { id: { in: lateLessonIds } }, select: { id: true, outcome: true, learnerId: true, prospectId: true } })
        : []
      ).map((l) => [l.id, l]),
    );
    const standing = violations.filter((v) => {
      if (v.decision === Decision.EXCUSED) return false;
      if (v.decision !== null || v.lessonId === null) return true;
      return lateLessons.get(v.lessonId)?.outcome === 'held';
    });
    const families = await familiesOfComplaints(this.prisma, complaintRows);

    const names = await this.names({
      staff: [...violations.map((v) => v.recordedBy), ...days.map((d) => d.createdBy), ...liveEntries.map((e) => e.createdBy)],
      contacts: feedback.map((f) => f.contactId),
    });

    return {
      lateness: standing
        .filter((v) => {
          const l = v.lessonId ? lateLessons.get(v.lessonId) : undefined;
          return pageRowVisible(page, v.teacherId, l ? { learnerId: l.learnerId, prospectId: l.prospectId } : null);
        })
        .map((v) => ({
          teacherId: v.teacherId,
          item: {
            id: v.id, date: cairoDate(v.occurredAt), label: 'late', status: v.decision ?? 'open',
            note: v.lateMinutes !== null ? `${v.lateMinutes}` : null, ...names.staffAuthor(v.recordedBy, false),
          },
        })),
      leaves: days
        .filter((d) => pageRowVisible(page, d.teacherId, null))
        .map((d) => ({
          teacherId: d.teacherId,
          item: {
            id: d.id, date: d.day.toISOString().slice(0, 10), label: d.unpaid ? 'leave_unpaid' : 'leave', status: null,
            note: trimNote(d.reason), ...names.staffAuthor(d.createdBy, false),
          },
        })),
      complaints: complaintRows
        .filter((e) => pageRowVisible(page, e.teacherId, complaintAbout(e, families)))
        .map((e) => ({
          teacherId: e.teacherId,
          item: {
            id: e.id, date: cairoDate(e.createdAt), label: 'complaint', status: e.complaintSource, note: trimNote(e.body),
            ...names.staffAuthor(e.createdBy, e.authorErased),
          },
        })),
      praise: [
        ...feedback
          .filter((f) => pageRowVisible(page, f.teacherId, { learnerId: f.learnerId }))
          .map((f) => ({
            at: f.createdAt, teacherId: f.teacherId,
            item: { id: f.id, date: cairoDate(f.createdAt), label: 'praise_parent', status: f.status, note: trimNote(f.body), ...names.contactAuthor(f.contactId) },
          })),
        ...testimonialRows
          .filter((e) => pageRowVisible(page, e.teacherId, aboutOf(e)))
          .map((e) => ({
            at: e.createdAt, teacherId: e.teacherId,
            item: { id: e.id, date: cairoDate(e.createdAt), label: 'testimonial', status: e.testimonialSource, note: trimNote(e.body), ...names.staffAuthor(e.createdBy, e.authorErased) },
          })),
      ]
        .sort((a, b) => a.at.getTime() - b.at.getTime() || a.item.id.localeCompare(b.item.id))
        .map(({ teacherId, item }) => ({ teacherId, item })),
    };
  }

  private async apologyItems(
    page: PageScope,
    teacherId: string,
    lessons: Array<{ id: string; kind: string; outcome: string | null; startsAt: Date; learnerId: string | null; prospectId: string | null; excuseCategory: string | null; absenceBasis: string | null; outcomeBy: string | null; outcomeByKind: string | null; outcomeNote: string | null }>,
  ): Promise<FollowupItem[]> {
    const visible = lessons.filter((l) => l.kind !== 'trial');
    const staffIds = visible.filter((l) => l.outcomeByKind === 'staff').map((l) => l.outcomeBy);
    const names = await this.names({ staff: staffIds, contacts: [] });
    return visible
      .filter((l) => pageRowVisible(page, teacherId, { learnerId: l.learnerId, prospectId: l.prospectId }))
      .map((l) => ({
        id: l.id,
        date: cairoDate(l.startsAt),
        label: l.outcome as string,
        status: l.excuseCategory ?? l.absenceBasis,
        note: trimNote(l.outcomeNote),
        // Only a staff member's recording has a name to show; a teacher's or a family's own is not an author here.
        ...(l.outcomeByKind === 'staff' ? names.staffAuthor(l.outcomeBy, false) : { author: null, authorDeleted: false }),
      }));
  }

  private async certificateItems(org: string, teacherId: string, range: { from: Date; to: Date }): Promise<FollowupItem[]> {
    const rows = await this.prisma.appreciationCertificate.findMany({
      where: { organizationId: org, category: 'teacher', recipientTeacherId: teacherId, state: { notIn: ['proposed', 'declined', 'cancelled'] }, requestedAt: { gte: range.from, lt: range.to } },
      select: { id: true, title: true, state: true, requestedAt: true, requestedByStaff: true },
      orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
      take: LIST_LIMIT,
    });
    const names = await this.names({ staff: rows.map((r) => r.requestedByStaff), contacts: [] });
    return rows.map((r) => ({
      id: r.id, date: cairoDate(r.requestedAt), label: 'certificate', status: r.state, note: trimNote(r.title), ...names.staffAuthor(r.requestedByStaff, false),
    }));
  }

  /** Display names looked up WITHOUT joining the record: a missing or emptied account just reads as deleted. */
  private async names(q: { staff: Array<string | null>; contacts: Array<string | null> }) {
    const staffIds = [...new Set(q.staff.filter((x): x is string => !!x))];
    const contactIds = [...new Set(q.contacts.filter((x): x is string => !!x))];
    const [staff, contacts] = await Promise.all([
      staffIds.length ? this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : [],
      contactIds.length ? this.prisma.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, name: true, purgedAt: true } }) : [],
    ]);
    const staffName = new Map(staff.map((s) => [s.id, s.name]));
    const contactName = new Map(contacts.map((c) => [c.id, c.purgedAt ? '' : c.name]));
    const author = (id: string | null, erased: boolean, known: Map<string, string>) => {
      if (erased) return { author: { id: '', name: DELETED_ACCOUNT_LABEL }, authorDeleted: true };
      if (!id) return { author: null, authorDeleted: false };
      const name = (known.get(id) ?? '').trim();
      return name ? { author: { id, name }, authorDeleted: false } : { author: { id: '', name: DELETED_ACCOUNT_LABEL }, authorDeleted: true };
    };
    return {
      staffAuthor: (id: string | null, erased: boolean) => author(id, erased, staffName),
      contactAuthor: (id: string | null) => author(id, false, contactName),
    };
  }
}

/** An id no teacher has: the filter named something that is not a teacher id. */
const NO_TEACHER = '00000000-0000-0000-0000-000000000000';
const chunks = <T,>(xs: T[], size = 5000): T[][] => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

const hasActivity = (c: MonthCounts): boolean =>
  c.completed.count + c.upcoming + c.trials + c.studentApology + c.teacherApology + c.studentNoShow + c.teacherNoShow + c.noReport + c.lateness + c.leaves + c.complaints + c.praise > 0;
