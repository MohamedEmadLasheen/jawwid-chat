import { PrismaService } from '../../platform/prisma.service';
import { conflict, denied, notFound, validation } from './application-common';
import { text } from './application-form-admin';

/**
 * لقاء الإدارة, the personal meeting with the academy owner (PD-95, used by both circles), and what the owner reads before it:
 * the department manager's opinion and the training rating. Decided here: the owner (super admin) assigns who holds the
 * meeting; the holder (or the owner) writes the meeting note; the department manager (or the owner) writes the evaluation.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EvaluationView {
  opinion: string | null;
  opinionBy: string | null;
  opinionAt: string | null;
  trainingRating: number | null;
  trainingNote: string | null;
}
export interface MeetingView {
  assigneeId: string | null;
  assigneeName: string | null;
  assignedAt: string | null;
  note: string | null;
  noteBy: string | null;
  noteAt: string | null;
}

export async function loadEvaluation(prisma: PrismaService, applicationId: string): Promise<{ evaluation: EvaluationView; meeting: MeetingView }> {
  const [r] = await prisma.$queryRaw<Array<{
    dept_opinion: string | null; opinion_by: string | null; dept_opinion_at: Date | null; training_rating: number | null; training_note: string | null;
    meeting_assignee_id: string | null; assignee_name: string | null; meeting_assigned_at: Date | null; meeting_note: string | null; note_by: string | null; meeting_note_at: Date | null;
  }>>`
    SELECT a.dept_opinion, o.name AS opinion_by, a.dept_opinion_at, a.training_rating::int AS training_rating, a.training_note,
           a.meeting_assignee_id::text AS meeting_assignee_id, h.name AS assignee_name, a.meeting_assigned_at, a.meeting_note, n.name AS note_by, a.meeting_note_at
      FROM chat.teacher_application a
      LEFT JOIN chat.staff o ON o.id = a.dept_opinion_by
      LEFT JOIN chat.staff h ON h.id = a.meeting_assignee_id
      LEFT JOIN chat.staff n ON n.id = a.meeting_note_by
     WHERE a.id = ${applicationId}::uuid`;
  if (!r) throw notFound();
  return {
    evaluation: {
      opinion: r.dept_opinion, opinionBy: r.opinion_by, opinionAt: r.dept_opinion_at?.toISOString() ?? null,
      trainingRating: r.training_rating, trainingNote: r.training_note,
    },
    meeting: {
      assigneeId: r.meeting_assignee_id, assigneeName: r.assignee_name, assignedAt: r.meeting_assigned_at?.toISOString() ?? null,
      note: r.meeting_note, noteBy: r.note_by, noteAt: r.meeting_note_at?.toISOString() ?? null,
    },
  };
}

/** PUT :id/evaluation { opinion?, trainingRating?, trainingNote? }. The caller has already been checked as the department manager or the owner. */
export async function saveEvaluation(prisma: PrismaService, applicationId: string, actorId: string, body: Record<string, unknown>): Promise<void> {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  if (!has('opinion') && !has('trainingRating') && !has('trainingNote')) throw validation('opinion', 'لا يوجد ما يُحفظ');
  let rating: number | null | undefined;
  if (has('trainingRating')) {
    if (body.trainingRating === null || body.trainingRating === '') rating = null;
    else {
      const n = Number(body.trainingRating);
      if (!Number.isInteger(n) || n < 1 || n > 5) throw validation('trainingRating', 'التقييم من 1 إلى 5');
      rating = n;
    }
  }
  const opinion = has('opinion') ? text('opinion', body.opinion, 4000) : undefined;
  const note = has('trainingNote') ? text('trainingNote', body.trainingNote, 2000) : undefined;
  await prisma.$transaction(async (tx) => {
    if (opinion !== undefined) {
      await tx.$executeRaw`UPDATE chat.teacher_application SET dept_opinion = ${opinion}, dept_opinion_by = ${actorId}::uuid, dept_opinion_at = now() WHERE id = ${applicationId}::uuid`;
    }
    if (rating !== undefined) await tx.$executeRaw`UPDATE chat.teacher_application SET training_rating = ${rating} WHERE id = ${applicationId}::uuid`;
    if (note !== undefined) await tx.$executeRaw`UPDATE chat.teacher_application SET training_note = ${note} WHERE id = ${applicationId}::uuid`;
    await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${applicationId}::uuid, 'evaluation', ${actorId}::uuid, 'تحديث رأي مدير القسم وتقييم التدريب')`;
  });
}

/** PUT :id/meeting/assignee { staffId | null }: the owner hands the meeting to someone else (or takes it back). */
export async function assignMeeting(prisma: PrismaService, org: string, applicationId: string, actorId: string, body: Record<string, unknown>): Promise<void> {
  const raw = body.staffId;
  if (raw === null) {
    await prisma.$executeRaw`UPDATE chat.teacher_application SET meeting_assignee_id = NULL, meeting_assigned_at = NULL WHERE id = ${applicationId}::uuid`;
    await prisma.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${applicationId}::uuid, 'meeting_assigned', ${actorId}::uuid, 'اللقاء عند المالك')`;
    return;
  }
  if (typeof raw !== 'string' || !UUID.test(raw)) throw validation('staffId', 'اختر من الفريق');
  const [s] = await prisma.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT id::text AS id, name FROM chat.staff WHERE id = ${raw}::uuid AND organization_id = ${org}::uuid AND is_active`;
  if (!s) throw validation('staffId', 'اختر من الفريق');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE chat.teacher_application SET meeting_assignee_id = ${s.id}::uuid, meeting_assigned_at = now() WHERE id = ${applicationId}::uuid`;
    await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${applicationId}::uuid, 'meeting_assigned', ${actorId}::uuid, ${`اللقاء عند: ${s.name}`})`;
  });
}

/** PUT :id/meeting/note { note }: what was said, written by whoever held the meeting. Only while the application is in the meeting. */
export async function saveMeetingNote(prisma: PrismaService, applicationId: string, stage: string, actorId: string, body: Record<string, unknown>): Promise<void> {
  if (stage !== 'management_meeting') throw conflict('الملاحظة تُكتب أثناء مرحلة لقاء الإدارة');
  const note = text('note', body.note, 4000, true)!;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE chat.teacher_application SET meeting_note = ${note}, meeting_note_by = ${actorId}::uuid, meeting_note_at = now() WHERE id = ${applicationId}::uuid`;
    await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${applicationId}::uuid, 'meeting_note', ${actorId}::uuid, 'ملاحظة لقاء الإدارة')`;
  });
}

/** Is this staff member the holder of this application's meeting right now? (They may open it and write the note, nothing else.) */
export async function isMeetingHolder(prisma: PrismaService, org: string, applicationId: string, staffId: string): Promise<boolean> {
  if (!UUID.test(applicationId)) return false;
  const [r] = await prisma.$queryRaw<Array<{ ok: boolean }>>`
    SELECT true AS ok FROM chat.teacher_application
     WHERE id = ${applicationId}::uuid AND organization_id = ${org}::uuid AND stage = 'management_meeting' AND meeting_assignee_id = ${staffId}::uuid`;
  return !!r;
}

export { denied };
