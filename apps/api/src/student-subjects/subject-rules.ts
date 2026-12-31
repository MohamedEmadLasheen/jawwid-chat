import { SUBSCRIPTION_PLAN_MONTHS } from '../communication/contracts/vocab';
import { parseLessonLength, parseWeeklyTimes, type RegistrationSlot } from './registration-subjects';
import { invalid, optionalDate, optionalText, optionalUuid, requireText, requireUuid } from '../billing/validate';

/** PD-97: request-body rules of the student-subjects endpoints, pure so they are unit-tested without a database. */

/** The weekly lesson times of ONE subject, with the length of each lesson. */
export interface SubjectTimes {
  schedule: RegistrationSlot[];
  durationMinutes: number;
}

export interface NewSubject {
  courseId: string;
  teacherId: string;
  supervisorId: string | null;
  sameChat: boolean;
  /** Its first package and its weekly times come with it: a subject is never added without them (PD-102). */
  package: NewSubjectPackage;
  times: SubjectTimes;
}

/** `sameChat` (case B) is only for the student's own teacher; anything else gets the subject its own chat (case A). */
export function parseNewSubject(body: Record<string, unknown>, studentTeacherId: string | null): NewSubject {
  const courseId = requireUuid('courseId', body.courseId);
  const teacherId = requireUuid('teacherId', body.teacherId);
  const supervisorId = optionalUuid('supervisorId', body.supervisorId);
  if (body.sameChat !== undefined && typeof body.sameChat !== 'boolean') throw invalid('sameChat: true or false');
  const sameChat = body.sameChat === true;
  if (sameChat && teacherId !== studentTeacherId) throw invalid('sameChat: only when the teacher is the student\'s own teacher');
  return { courseId, teacherId, supervisorId, sameChat, package: parseSubjectPackage(body), times: parseSubjectTimes(body, true) as SubjectTimes };
}

export interface SubjectPatch {
  teacherId?: string;
  /** undefined: unchanged; null: back to the student's supervisor; uuid: this subject's own supervisor. */
  supervisorId?: string | null;
}

export function parseSubjectPatch(body: Record<string, unknown>): SubjectPatch {
  const out: SubjectPatch = {};
  if (body.teacherId !== undefined) out.teacherId = requireUuid('teacherId', body.teacherId);
  if (body.supervisorId !== undefined) out.supervisorId = body.supervisorId === null ? null : requireUuid('supervisorId', body.supervisorId);
  if (out.teacherId === undefined && out.supervisorId === undefined) throw invalid('nothing to change: teacherId and / or supervisorId');
  return out;
}

export interface NewSubjectPackage {
  lessons: number;
  planMonths: number | null;
  startsOn: string | null;
  note: string | null;
}

export function parseSubjectPackage(body: Record<string, unknown>): NewSubjectPackage {
  const lessons = body.lessons;
  if (typeof lessons !== 'number' || !Number.isInteger(lessons) || lessons < 1 || lessons > 1000) throw invalid('lessons: an integer from 1 to 1000');
  let planMonths: number | null = null;
  if (body.planMonths !== undefined && body.planMonths !== null) {
    if (!(SUBSCRIPTION_PLAN_MONTHS as readonly unknown[]).includes(body.planMonths)) throw invalid('planMonths: 1, 3, 6 or 12');
    planMonths = body.planMonths as number;
  }
  return { lessons, planMonths, startsOn: optionalDate('startsOn', body.startsOn), note: optionalText('note', body.note, 500) };
}

/** `schedule` ([{ weekday, time }]) and `durationMinutes`. `required`: at least one weekly time; else null when none was sent. */
export function parseSubjectTimes(body: Record<string, unknown>, required: boolean): SubjectTimes | null {
  const schedule = parseWeeklyTimes(body.schedule, 'schedule', invalid, required);
  if (schedule.length === 0) return null;
  return { schedule, durationMinutes: parseLessonLength(body.durationMinutes, 'durationMinutes', invalid) };
}

export function parseExtraLessons(body: Record<string, unknown>): { lessons: number; reason: string } {
  const lessons = body.lessons;
  if (typeof lessons !== 'number' || !Number.isInteger(lessons) || lessons < 1 || lessons > 100) throw invalid('lessons: a whole number from 1 to 100');
  return { lessons, reason: requireText('reason', body.reason, 500) };
}

/** The supervisor of a subject: its own when one was chosen, else the student's. */
export function supervisorOfSubject(own: string | null, students: string | null): string | null {
  return own ?? students;
}

/**
 * Rule 2 on a change of the STUDENT's supervisor: a student group moves with the child unless it is an added subject's own
 * chat whose subject has its own supervisor (`ownSupervisorSubjects` holds those subject ids).
 */
export function chatFollowsStudentSupervisor(chatSubjectId: string | null, ownSupervisorSubjects: ReadonlySet<string>): boolean {
  return chatSubjectId === null || !ownSupervisorSubjects.has(chatSubjectId);
}

/**
 * A change of ONE subject's own supervisor (`next` undefined = not in the patch, null = back to the student's): who sat in the
 * subject's chat before and who sits there now, or null when nobody changes or there is no one to seat.
 */
export function subjectSupervisorSwap(
  current: string | null,
  next: string | null | undefined,
  students: string | null,
): { from: string | null; to: string } | null {
  if (next === undefined) return null;
  const from = supervisorOfSubject(current, students);
  const to = supervisorOfSubject(next, students);
  return to && to !== from ? { from, to } : null;
}
