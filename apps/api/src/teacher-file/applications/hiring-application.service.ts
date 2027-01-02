import { Inject, Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../../communication/attachments/object-storage';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { CommError } from '../../platform/errors';
import { ApplicantNotices } from './applicant-notices';
import { StaffRole } from '../../communication/contracts/vocab';
import { hiringGate, type HiringAccess } from './hiring-gate';
import { ApplicationMailer } from './application-mail';
import { StaffAccountsService, type CreatedAccount, type PreparedAccount } from '../../staff-accounts/staff-accounts.service';
import { ACCOUNT_STAGES, HIRING_STAGE_LABEL_AR, INTERVIEW_STAGES, STAGES, hiringMoveRule, hiringMovesFrom, type HiringLevel, type Stage } from './application-stages';
import { HIRE_PREFIX, formatInterview, isValidTimeZone, outgoingText, renderStageMessage, whatsappLink, type Texts } from './application-messages';
import {
  conflict, denied, ensureHiringDefaults, loadJobs, loadTexts, notFound, trackingUrl, validation, type FormAudience,
} from './application-common';
import * as formAdmin from './application-form-admin';
import { assignMeeting, loadEvaluation, saveEvaluation, saveMeetingNote } from './application-meeting';
import { HIRING_TEXT_META } from './hiring-catalog';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const READ_TTL_SECONDS = 300;
const AUDIENCES: readonly FormAudience[] = ['staff', 'marketing', 'manager'];
const { text } = formAdmin;

interface HAppRow {
  id: string; name: string; email: string; whatsapp: string; country: string | null; has_video: boolean; answers: unknown; stage: Stage; stage_entered_at: Date;
  interview_at: Date | null; interview_time_zone: string | null; meeting_link: string | null; probation_started_at: Date | null; contract_at: Date | null;
  rejected_from_stage: string | null; rejected_at: Date | null; visible_reason: string | null; internal_reason: string | null; created_at: Date; token: string;
  task_due_at: Date | null; meeting_assignee_id: string | null; staff_id: string | null;
  job_id: string; job_slug: string; job_title: string; level: HiringLevel; department_key: string; department_label: string;
}

/** The tasks go out on entering the practical-task stage; moving received -> first_interview (no task stage) sends them there. */
function sendsTasksOn(from: Stage, to: Stage): boolean {
  return to === 'practical_task' || (to === 'first_interview' && from === 'received');
}

const SELECT_APP = `
  SELECT a.id::text AS id, a.name, a.email, a.whatsapp, a.country, a.has_video, a.answers, a.stage, a.stage_entered_at, a.interview_at, a.interview_time_zone,
         a.meeting_link, a.probation_started_at, a.contract_at, a.rejected_from_stage, a.rejected_at, a.visible_reason, a.internal_reason, a.created_at, a.token,
         a.task_due_at, a.meeting_assignee_id::text AS meeting_assignee_id, a.staff_id::text AS staff_id,
         j.id::text AS job_id, j.slug AS job_slug, j.title_ar AS job_title, j.level, j.department_key, d.label_ar AS department_label
    FROM chat.teacher_application a
    JOIN chat.hiring_job j ON j.id = a.job_id
    JOIN chat.hiring_department d ON d.organization_id = j.organization_id AND d.key = j.department_key`;

function daysBetween(from: Date | null, to: Date): number | null {
  return from ? Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000)) : null;
}

/**
 * PD-95: the staff side of staff hiring: the list, one applicant, the moves between stages, the practical tasks, the
 * management meeting, the messages, the jobs and the form. It reuses the PD-92 tables, mail, messages and form editor.
 * Who may do what is decided by `hiringGate` and by `canSee` / `canAct` below, in this service, not in the routes.
 */
@Injectable()
export class HiringApplicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly mail: ApplicationMailer,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    private readonly staffAccounts: StaffAccountsService,
    // Management app: a staff applicant ready for the owner's final decision -> the super admin. Optional: a hand-built service is unchanged.
    @Optional() private readonly applicantNotices?: ApplicantNotices,
  ) {}

  private async gate(actorId: string): Promise<HiringAccess> {
    const g = await hiringGate(this.prisma, this.conversations, actorId);
    await ensureHiringDefaults(this.prisma, g.org);
    return g;
  }

  /** Sees this applicant: the owner, the manager of the job's department, or the holder of its meeting. */
  private canSee(g: HiringAccess, a: Pick<HAppRow, 'department_key' | 'stage' | 'meeting_assignee_id'>): boolean {
    return g.isOwner || g.departments.includes(a.department_key) || (a.stage === 'management_meeting' && a.meeting_assignee_id === g.actor.actorId);
  }
  /** Works on this applicant (moves, notes, messages, tasks, evaluation): the owner or the department's manager. */
  private canAct(g: HiringAccess, a: Pick<HAppRow, 'department_key'>): boolean {
    return g.isOwner || g.departments.includes(a.department_key);
  }
  private requireOwner(g: HiringAccess, what: string): void {
    if (!g.isOwner) throw denied(`${what}: المالك فقط`);
  }

  private async load(g: HiringAccess, id: string, mode: 'see' | 'act' = 'act'): Promise<HAppRow> {
    if (!UUID.test(id)) throw notFound();
    const [a] = await this.prisma.$queryRaw<HAppRow[]>(Prisma.sql`${Prisma.raw(SELECT_APP)} WHERE a.id = ${id}::uuid AND a.organization_id = ${g.org}::uuid AND a.circle = ${"hiring"}`);
    if (!a) throw notFound();
    if (mode === 'see' ? !this.canSee(g, a) : !this.canAct(g, a)) throw denied('هذا الطلب ليس من قسمك');
    return a;
  }

  async access(actorId: string) {
    try {
      const g = await this.gate(actorId);
      return { canView: true, canManage: g.isOwner, role: g.isOwner ? 'super_admin' : g.holderOnly ? 'holder' : 'dept_manager', departments: g.departments };
    } catch (e) {
      if (e instanceof CommError) return { canView: false, canManage: false, role: null, departments: [] as string[] };
      throw e;
    }
  }

  // ----------------------------------------------------------------------------------------------------- the list

  async list(actorId: string, q: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const stage = typeof q.stage === 'string' && (STAGES as readonly string[]).includes(q.stage) ? q.stage : null;
    const job = typeof q.job === 'string' && q.job ? q.job : null;
    const department = typeof q.department === 'string' && q.department ? q.department : null;
    const level = q.level === 'employee' || q.level === 'manager' ? q.level : null;
    const search = typeof q.q === 'string' && q.q.trim() ? `%${q.q.trim().replace(/[%_\\]/g, '\\$&')}%` : null;
    const owner = g.isOwner;
    const departments = g.departments;
    const me = g.actor.actorId;
    const rows = await this.prisma.$queryRaw<Array<{
      id: string; name: string; stage: Stage; job_slug: string; job_title: string; level: HiringLevel; department_key: string; department_label: string;
      interview_at: Date | null; interview_time_zone: string | null; task_due_at: Date | null; created_at: Date; stage_entered_at: Date; probation_started_at: Date | null;
      contract_at: Date | null; rejected_at: Date | null; submissions: number;
    }>>`
      SELECT a.id::text AS id, a.name, a.stage, j.slug AS job_slug, j.title_ar AS job_title, j.level, j.department_key, d.label_ar AS department_label,
             a.interview_at, a.interview_time_zone, a.task_due_at, a.created_at, a.stage_entered_at, a.probation_started_at, a.contract_at, a.rejected_at,
             (SELECT count(*)::int FROM chat.hiring_task_submission s WHERE s.application_id = a.id) AS submissions
        FROM chat.teacher_application a
        JOIN chat.hiring_job j ON j.id = a.job_id
        JOIN chat.hiring_department d ON d.organization_id = j.organization_id AND d.key = j.department_key
       WHERE a.organization_id = ${g.org}::uuid AND a.circle = 'hiring'
         AND (${owner} OR j.department_key = ANY(${departments}::text[]) OR (a.stage = 'management_meeting' AND a.meeting_assignee_id = ${me}::uuid))
         AND (${job}::text IS NULL OR j.slug = ${job})
         AND (${department}::text IS NULL OR j.department_key = ${department})
         AND (${level}::text IS NULL OR j.level = ${level})
         AND (${search}::text IS NULL OR a.name ILIKE ${search} OR a.email ILIKE ${search} OR a.whatsapp ILIKE ${search})
       ORDER BY a.created_at DESC LIMIT 1000`;
    const counts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const r of rows) counts[r.stage] = (counts[r.stage] ?? 0) + 1;
    const now = new Date();
    const items = rows
      .filter((r) => !stage || r.stage === stage)
      .map((r) => ({
        id: r.id,
        name: r.name,
        jobSlug: r.job_slug,
        jobTitle: r.job_title,
        level: r.level,
        departmentKey: r.department_key,
        departmentLabel: r.department_label,
        stage: r.stage,
        stageLabel: HIRING_STAGE_LABEL_AR[r.stage],
        interviewAt: r.interview_at?.toISOString() ?? null,
        interviewTimeZone: r.interview_time_zone,
        taskDueAt: r.task_due_at?.toISOString() ?? null,
        submissions: r.submissions,
        daysInProbation: r.probation_started_at ? daysBetween(r.probation_started_at, r.contract_at ?? r.rejected_at ?? now) : null,
        inProbation: r.stage === 'probation',
        createdAt: r.created_at.toISOString(),
      }));
    return { items, counts, total: rows.length, canManage: g.isOwner };
  }

  /** The management meetings assigned to the caller, across both circles (what a holder opens first). */
  async meetings(actorId: string) {
    const g = await this.gate(actorId);
    const me = g.actor.actorId;
    const rows = await this.prisma.$queryRaw<Array<{ id: string; circle: string; name: string; job_title: string | null; stage_entered_at: Date }>>`
      SELECT a.id::text AS id, a.circle, a.name, j.title_ar AS job_title, a.stage_entered_at
        FROM chat.teacher_application a LEFT JOIN chat.hiring_job j ON j.id = a.job_id
       WHERE a.organization_id = ${g.org}::uuid AND a.stage = 'management_meeting' AND a.meeting_assignee_id = ${me}::uuid
       ORDER BY a.stage_entered_at DESC`;
    return { items: rows.map((r) => ({ id: r.id, circle: r.circle, name: r.name, jobTitle: r.job_title, since: r.stage_entered_at.toISOString() })) };
  }

  async meetingAssignees(actorId: string) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'قائمة الفريق');
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; role: string }>>`
      SELECT id::text AS id, name, role FROM chat.staff WHERE organization_id = ${g.org}::uuid AND is_active AND role <> ${StaffRole.SUPER_ADMIN} ORDER BY name`;
    return { items: rows };
  }

  // ---------------------------------------------------------------------------------------------- one applicant

  async detail(actorId: string, id: string) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id, 'see');
    const act = this.canAct(g, a);
    const texts = await loadTexts(this.prisma, g.org);
    const { evaluation, meeting } = await loadEvaluation(this.prisma, a.id);
    const events = await this.prisma.$queryRaw<Array<{ id: string; kind: string; from_stage: string | null; to_stage: string | null; actor_name: string | null; body: string | null; created_at: Date }>>`
      SELECT e.id::text AS id, e.kind, e.from_stage, e.to_stage, s.name AS actor_name, e.body, e.created_at
        FROM chat.teacher_application_event e LEFT JOIN chat.staff s ON s.id = e.actor_id
       WHERE e.application_id = ${a.id}::uuid ORDER BY e.created_at ASC, e.id ASC`;
    const messages = await this.prisma.$queryRaw<Array<{ id: string; stage: string; body: string; edited: boolean; emailed_at: Date | null; email_failed: boolean; created_at: Date; created_by_name: string | null }>>`
      SELECT m.id::text AS id, m.stage, m.body, m.edited, m.emailed_at, m.email_failed, m.created_at, s.name AS created_by_name
        FROM chat.teacher_application_message m LEFT JOIN chat.staff s ON s.id = m.created_by
       WHERE m.application_id = ${a.id}::uuid ORDER BY m.created_at DESC`;
    const fileRows = await this.prisma.$queryRaw<Array<{ id: string; question_key: string; kind: string; mime_type: string; byte_size: number; original_name: string | null }>>`
      SELECT id::text AS id, question_key, kind, mime_type, byte_size::float8 AS byte_size, original_name
        FROM chat.teacher_application_file WHERE application_id = ${a.id}::uuid AND status = 'ready' ORDER BY created_at`;
    const tasks = await this.sentTasks(a.id);
    const current = messages.find((m) => m.stage === a.stage) ?? null;
    const baseText = current?.body ?? renderStageMessage({ stage: a.stage, name: a.name, texts, prefix: HIRE_PREFIX, interviewAt: a.interview_at, timeZone: a.interview_time_zone, visibleReason: a.visible_reason, jobTitle: a.job_title, taskDue: a.task_due_at ? formatInterview(a.task_due_at, a.interview_time_zone ?? 'UTC') : null });
    const track = trackingUrl(a.token);
    const out = outgoingText({
      message: baseText, stage: a.stage, subject: null, texts, meetingLink: a.meeting_link, trackingUrl: track,
      tasks: (await this.carriesTasks(a.id, a.stage)) ? tasks : undefined, taskDue: a.task_due_at ? formatInterview(a.task_due_at, a.interview_time_zone ?? 'UTC') : null,
    });
    const owner = g.isOwner;
    const moves = (act ? hiringMovesFrom(a.stage, a.level, owner) : []).map((to) => ({
      to,
      // The second interview is not a default step: asking for it is an addition (2026-12-29).
      label: to === 'second_interview' ? 'إضافة انترفيو ثانٍ' : HIRING_STAGE_LABEL_AR[to],
      needsInterview: INTERVIEW_STAGES.includes(to),
      sendsTasks: sendsTasksOn(a.stage, to),
      isRejection: to === 'rejected',
      ownerOnly: hiringMoveRule(a.stage, to, a.level) === 'owner',
      /** Skipping the owner's meeting is the owner's move out of it. */
      skipsMeeting: a.stage === 'management_meeting' && to === 'probation',
    }));
    const now = new Date();
    const templates = a.stage === 'received' && act ? await this.jobTasks(a.job_id) : [];
    return {
      id: a.id,
      kind: 'hiring' as const,
      name: a.name,
      email: a.email,
      whatsapp: a.whatsapp,
      country: a.country,
      job: { slug: a.job_slug, title: a.job_title, level: a.level, departmentKey: a.department_key, departmentLabel: a.department_label },
      stage: a.stage,
      stageLabel: HIRING_STAGE_LABEL_AR[a.stage],
      // PD-101: the staff account made for this applicant (null until staff create it from the application's page).
      accountStaffId: a.staff_id,
      stageEnteredAt: a.stage_entered_at.toISOString(),
      createdAt: a.created_at.toISOString(),
      interview: a.interview_at && a.interview_time_zone
        ? { at: a.interview_at.toISOString(), timeZone: a.interview_time_zone, meetingLink: a.meeting_link, display: formatInterview(a.interview_at, a.interview_time_zone) }
        : null,
      daysInProbation: a.probation_started_at ? daysBetween(a.probation_started_at, a.contract_at ?? a.rejected_at ?? now) : null,
      rejection: a.stage === 'rejected'
        ? { fromStage: a.rejected_from_stage, at: a.rejected_at?.toISOString() ?? null, visibleReason: a.visible_reason, internalReason: a.internal_reason }
        : null,
      answers: a.answers,
      files: fileRows.map((f) => ({ id: f.id, questionKey: f.question_key, kind: f.kind, mimeType: f.mime_type, byteSize: Number(f.byte_size), name: f.original_name })),
      history: events.filter((e) => e.kind !== 'note').map((e) => ({ id: e.id, kind: e.kind, fromStage: e.from_stage, toStage: e.to_stage, by: e.actor_name, body: e.body, at: e.created_at.toISOString() })),
      notes: events.filter((e) => e.kind === 'note').map((e) => ({ id: e.id, by: e.actor_name, body: e.body, at: e.created_at.toISOString() })).reverse(),
      message: current
        ? { id: current.id, stage: current.stage, body: current.body, edited: current.edited, emailed: current.emailed_at !== null, emailFailed: current.email_failed, at: current.created_at.toISOString(), by: current.created_by_name }
        : null,
      /** The current stage has no saved text yet (an owner's slot still empty): the staff member writes the message. */
      messageMissing: !current && !baseText.trim(),
      sentMessages: messages.map((m) => ({ id: m.id, stage: m.stage, edited: m.edited, emailed: m.emailed_at !== null, at: m.created_at.toISOString(), by: m.created_by_name })),
      outgoingText: out,
      whatsappUrl: whatsappLink(a.whatsapp, out),
      trackingUrl: track,
      moves,
      taskDueAt: a.task_due_at?.toISOString() ?? null,
      /** What was sent to this applicant, with their answers. */
      tasks,
      /** The job's saved tasks, to review and edit once before they go out with the first interview. */
      taskTemplates: templates,
      evaluation,
      meeting: {
        ...meeting,
        held: a.stage === 'management_meeting',
        canAssign: owner && a.stage === 'management_meeting',
        canNote: a.stage === 'management_meeting' && (owner || a.meeting_assignee_id === g.actor.actorId),
      },
      can: { move: moves.length > 0, manage: owner, note: act, editMessage: act, evaluate: act, createAccounts: await this.staffAccounts.mayCreate(g.actor), addTask: act && ['practical_task', 'first_interview', 'second_interview', 'training'].includes(a.stage) },
      mailAvailable: this.mail.available,
    };
  }

  private async jobTasks(jobId: string) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; title_ar: string | null; body_ar: string }>>`
      SELECT id::text AS id, title_ar, body_ar FROM chat.hiring_task WHERE job_id = ${jobId}::uuid AND archived_at IS NULL ORDER BY sort_order, updated_at, id`;
    return rows.map((r) => ({ id: r.id, title: r.title_ar, body: r.body_ar }));
  }

  /** The message of the practical-task stage carries the tasks; the first interview's does only when there was no task stage before it. */
  private async carriesTasks(applicationId: string, stage: Stage): Promise<boolean> {
    if (stage === 'practical_task') return true;
    if (stage !== 'first_interview') return false;
    const [e] = await this.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.teacher_application_event WHERE application_id = ${applicationId}::uuid AND kind = 'stage' AND to_stage = 'practical_task'`;
    return (e?.n ?? 0) === 0;
  }

  private async sentTasks(applicationId: string) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; task_id: string | null; body: string; edited: boolean; due_at: Date; created_at: Date }>>`
      SELECT id::text AS id, task_id::text AS task_id, body, edited, due_at, created_at FROM chat.hiring_application_task WHERE application_id = ${applicationId}::uuid ORDER BY created_at, id`;
    if (!rows.length) return [];
    const subs = await this.prisma.$queryRaw<Array<{ id: string; application_task_id: string; body: string | null; links: unknown; file_ids: unknown; late: boolean; created_at: Date }>>`
      SELECT id::text AS id, application_task_id::text AS application_task_id, body, links, file_ids, late, created_at
        FROM chat.hiring_task_submission WHERE application_id = ${applicationId}::uuid ORDER BY created_at, id`;
    const files = await this.prisma.$queryRaw<Array<{ id: string; kind: string; original_name: string | null; mime_type: string; byte_size: number }>>`
      SELECT id::text AS id, kind, original_name, mime_type, byte_size::float8 AS byte_size FROM chat.teacher_application_file
       WHERE application_id = ${applicationId}::uuid AND status = 'ready' AND question_key LIKE 'task:%'`;
    const byId = new Map(files.map((f) => [f.id, f]));
    return rows.map((t) => ({
      id: t.id,
      taskId: t.task_id,
      body: t.body,
      edited: t.edited,
      dueAt: t.due_at.toISOString(),
      sentAt: t.created_at.toISOString(),
      submissions: subs.filter((s) => s.application_task_id === t.id).map((s) => ({
        id: s.id, text: s.body, links: (s.links as string[]) ?? [], late: s.late, at: s.created_at.toISOString(),
        files: ((s.file_ids as string[]) ?? []).map((fid) => byId.get(fid)).filter((f): f is NonNullable<typeof f> => !!f)
          .map((f) => ({ id: f.id, kind: f.kind, name: f.original_name, mimeType: f.mime_type, byteSize: Number(f.byte_size) })),
      })),
    }));
  }

  async fileUrl(actorId: string, id: string, fileId: string) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id, 'see');
    if (!UUID.test(fileId)) throw notFound();
    const [f] = await this.prisma.$queryRaw<Array<{ object_key: string; mime_type: string; original_name: string | null }>>`
      SELECT object_key, mime_type, original_name FROM chat.teacher_application_file WHERE id = ${fileId}::uuid AND application_id = ${a.id}::uuid AND status = 'ready'`;
    if (!f) throw notFound();
    return { url: await this.storage.signedReadUrl(f.object_key, READ_TTL_SECONDS), mimeType: f.mime_type, name: f.original_name, expiresInSeconds: READ_TTL_SECONDS };
  }

  async addNote(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const note = text('body', body.body, 2000, true)!;
    await this.prisma.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'note', ${g.actor.actorId}::uuid, ${note})`;
    return this.detail(actorId, id);
  }

  // ------------------------------------------------------------------------------------------------ stage moves

  /**
   * POST :id/stage
   * { to, interviewAt?, timeZone?, meetingLink?, messageOverride?, visibleReason?, internalReason?, sendEmail?,
   *   taskDueAt? (ISO, with the first interview), tasks?: [{ taskId?: string, body?: string }] (with the first interview) }
   */
  async move(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const to = typeof body.to === 'string' && (STAGES as readonly string[]).includes(body.to) ? (body.to as Stage) : null;
    if (!to) throw validation('to', 'مرحلة غير صحيحة');
    const who = hiringMoveRule(a.stage, to, a.level);
    if (who === null) throw conflict('لا يمكن الانتقال من هذه المرحلة إلى المرحلة المطلوبة', { from: a.stage, to });
    if (who === 'owner') this.requireOwner(g, to === 'rejected' ? 'الرفض في هذه المرحلة' : to === 'contract' ? 'تأكيد التعاقد' : 'القبول النهائي');

    let interviewAt: Date | null = a.interview_at;
    let timeZone = a.interview_time_zone;
    let meetingLink = a.meeting_link;
    if (INTERVIEW_STAGES.includes(to)) ({ interviewAt, timeZone, meetingLink } = this.readInterview(body, null));
    const visibleReason = to === 'rejected' ? text('visibleReason', body.visibleReason, 500) : null;
    const internalReason = to === 'rejected' ? text('internalReason', body.internalReason, 1000) : null;
    const override = text('messageOverride', body.messageOverride, 4000);

    // The practical tasks go out when the applicant enters the practical-task stage (or, skipping it, with the first interview): each one's saved text, or this applicant's own edit of it.
    let taskDueAt: Date | null = a.task_due_at;
    let toSend: Array<{ taskId: string | null; body: string; edited: boolean }> = [];
    if (sendsTasksOn(a.stage, to)) {
      toSend = await this.readTasksToSend(a, body);
      if (toSend.length) {
        const due = typeof body.taskDueAt === 'string' ? new Date(body.taskDueAt) : null;
        if (!due || Number.isNaN(due.getTime())) throw validation('taskDueAt', 'حدد آخر موعد لتسليم المهمة');
        if (due.getTime() <= Date.now()) throw validation('taskDueAt', 'آخر موعد لازم يكون في المستقبل');
        taskDueAt = due;
      }
    }

    // PD-101: into training or probation the same step may make the employee's account (their role chosen here), with the e-mail of the
    // form, linked to this application, in ONE transaction with the move: refused account, no move. Without `account` the move is as
    // before and the application is left "without an account" for someone who may make one (the button on its page).
    let acct: PreparedAccount | null = null;
    if (ACCOUNT_STAGES.includes(to) && !a.staff_id && body.account !== undefined && body.account !== null) {
      if (typeof body.account !== 'object' || Array.isArray(body.account)) throw validation('account', 'بيانات الحساب غير صحيحة');
      if (!(await this.staffAccounts.mayCreate(g.actor))) throw denied('إنشاء حسابات الموظفين ليس من صلاحيتك. انقل الطلب بدون حساب ليُنشئه من يملك الصلاحية.');
      const spec = body.account as Record<string, unknown>;
      acct = await this.staffAccounts.prepareForMove(
        g.actor,
        { applicationId: a.id, name: a.name, email: a.email, tier: spec.tier, departmentId: spec.departmentId, roleIds: spec.roleIds, position: spec.position, birthDate: spec.birthDate, joinedOn: spec.joinedOn, reason: typeof spec.reason === 'string' && spec.reason.trim() ? spec.reason : 'تعيين موظف جديد من طلب التوظيف' },
        to,
      );
    }
    const staffAccountId = acct ? (await this.prisma.staff.findUniqueOrThrow({ where: { id: g.actor.actorId }, select: { accountId: true } })).accountId as string : '';

    const texts = await loadTexts(this.prisma, g.org);
    const messageBody = override ?? renderStageMessage({ stage: to, name: a.name, texts, prefix: HIRE_PREFIX, interviewAt, timeZone, visibleReason, jobTitle: a.job_title, taskDue: taskDueAt ? formatInterview(taskDueAt, timeZone ?? 'UTC') : null });
    const messageId = randomUUID();
    let createdAccount: CreatedAccount | null = null;
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE chat.teacher_application SET
               stage = ${to}, stage_entered_at = now(),
               interview_at = ${interviewAt}, interview_time_zone = ${timeZone}, meeting_link = ${meetingLink}, task_due_at = ${taskDueAt},
               probation_started_at = CASE WHEN ${to} = 'probation' THEN now() ELSE probation_started_at END,
               contract_at = CASE WHEN ${to} = 'contract' THEN now() ELSE contract_at END,
               rejected_from_stage = CASE WHEN ${to} = 'rejected' THEN ${a.stage} ELSE rejected_from_stage END,
               rejected_at = CASE WHEN ${to} = 'rejected' THEN now() ELSE rejected_at END,
               visible_reason = CASE WHEN ${to} = 'rejected' THEN ${visibleReason} ELSE visible_reason END,
               internal_reason = CASE WHEN ${to} = 'rejected' THEN ${internalReason} ELSE internal_reason END
         WHERE id = ${a.id}::uuid AND stage = ${a.stage}`;
      if (n !== 1) throw conflict('تغيّرت حالة الطلب. حدّث الصفحة وحاول مرة أخرى.');
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, from_stage, to_stage, actor_id) VALUES (${a.id}::uuid, 'stage', ${a.stage}, ${to}, ${g.actor.actorId}::uuid)`;
      if (acct) {
        createdAccount = await this.staffAccounts.writeInMove(tx, g.actor, staffAccountId, acct);
        await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'account_created', ${g.actor.actorId}::uuid, 'تم إنشاء حساب الموظف')`;
      }
      for (const t of toSend) {
        await tx.$executeRaw`
          INSERT INTO chat.hiring_application_task (application_id, task_id, body, edited, due_at, sent_by)
          VALUES (${a.id}::uuid, ${t.taskId}::uuid, ${t.body}, ${t.edited}, ${taskDueAt}, ${g.actor.actorId}::uuid)`;
      }
      if (toSend.length) await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'task_sent', ${g.actor.actorId}::uuid, ${`إرسال ${toSend.length} مهمة عملية`})`;
      // A stage with no saved text yet (a seed slot) has no automatic message: nothing empty is stored or sent.
      if (messageBody.trim()) await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, edited, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${to}, ${messageBody}, ${override !== null}, ${g.actor.actorId}::uuid)`;
    });

    // An employee reaching the management meeting is waiting for the owner's final decision (the move on to probation is his alone).
    // Not told to the person who just made the move; never the applicant's name.
    if (this.applicantNotices && to === 'management_meeting') void this.applicantNotices.readyForOwner(a.id, to, g.actor.actorId);
    const account = acct && createdAccount ? await this.staffAccounts.finishMove(acct, createdAccount) : null;
    const emailed = body.sendEmail === false || !messageBody.trim() ? null : await this.deliver(a, to, messageId, messageBody, texts, meetingLink);
    const view = await this.detail(actorId, id);
    return { ...view, emailed, account };
  }

  /** The tasks to send with the first interview: all of the job's saved ones, or exactly the ones named (each maybe edited once). */
  private async readTasksToSend(a: HAppRow, body: Record<string, unknown>): Promise<Array<{ taskId: string | null; body: string; edited: boolean }>> {
    const saved = await this.jobTasks(a.job_id);
    if (body.tasks === undefined) return saved.map((t) => ({ taskId: t.id, body: t.body, edited: false }));
    if (!Array.isArray(body.tasks) || body.tasks.length > 10) throw validation('tasks', 'مهام غير صحيحة');
    const out: Array<{ taskId: string | null; body: string; edited: boolean }> = [];
    for (const raw of body.tasks as Array<{ taskId?: unknown; body?: unknown }>) {
      const savedTask = typeof raw.taskId === 'string' ? saved.find((t) => t.id === raw.taskId) : undefined;
      if (typeof raw.taskId === 'string' && !savedTask) throw validation('tasks', 'مهمة غير صحيحة');
      const own = text('tasks', raw.body, 6000);
      if (!savedTask && !own) throw validation('tasks', 'اكتب نص المهمة');
      out.push({ taskId: savedTask?.id ?? null, body: own ?? savedTask!.body, edited: own !== null && own !== savedTask?.body });
    }
    return out;
  }

  /** POST :id/tasks { taskId? | body, dueAt? }: another task beside the first one, for this applicant only. It shows on their page at once; "send" e-mails it. */
  async addApplicantTask(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    if (!['practical_task', 'first_interview', 'second_interview', 'training'].includes(a.stage)) throw conflict('لا تُضاف مهمة في هذه المرحلة');
    const saved = await this.jobTasks(a.job_id);
    const savedTask = typeof body.taskId === 'string' ? saved.find((t) => t.id === body.taskId) : undefined;
    if (typeof body.taskId === 'string' && !savedTask) throw validation('taskId', 'مهمة غير صحيحة');
    const own = text('body', body.body, 6000);
    if (!savedTask && !own) throw validation('body', 'اكتب نص المهمة');
    const due = typeof body.dueAt === 'string' ? new Date(body.dueAt) : a.task_due_at;
    if (!due || Number.isNaN(due.getTime()) || due.getTime() <= Date.now()) throw validation('dueAt', 'حدد آخر موعد في المستقبل');
    const bodyText = own ?? savedTask!.body;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO chat.hiring_application_task (application_id, task_id, body, edited, due_at, sent_by)
        VALUES (${a.id}::uuid, ${savedTask?.id ?? null}::uuid, ${bodyText}, ${own !== null && own !== savedTask?.body}, ${due}, ${g.actor.actorId}::uuid)`;
      await tx.$executeRaw`UPDATE chat.teacher_application SET task_due_at = GREATEST(coalesce(task_due_at, ${due}), ${due}) WHERE id = ${a.id}::uuid`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'task_added', ${g.actor.actorId}::uuid, 'إضافة مهمة عملية')`;
    });
    return this.detail(actorId, id);
  }

  private readInterview(body: Record<string, unknown>, fallback: HAppRow | null) {
    const at = typeof body.interviewAt === 'string' ? new Date(body.interviewAt) : fallback?.interview_at ?? null;
    if (!at || Number.isNaN(at.getTime())) throw validation('interviewAt', 'حدد موعد اللقاء');
    const tz = typeof body.timeZone === 'string' ? body.timeZone : fallback?.interview_time_zone ?? null;
    if (!tz || !isValidTimeZone(tz)) throw validation('timeZone', 'اختر المنطقة الزمنية');
    let link: string | null = fallback?.meeting_link ?? null;
    if (body.meetingLink !== undefined) {
      link = text('meetingLink', body.meetingLink, 500);
      if (link) {
        let u: URL;
        try { u = new URL(link); } catch { throw validation('meetingLink', 'رابط اللقاء غير صحيح'); }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') throw validation('meetingLink', 'رابط اللقاء غير صحيح');
        link = u.toString();
      }
    }
    return { interviewAt: at, timeZone: tz, meetingLink: link };
  }

  async updateInterview(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    if (!INTERVIEW_STAGES.includes(a.stage)) throw conflict('الموعد يُحدد في مرحلة الانترفيو فقط');
    const { interviewAt, timeZone, meetingLink } = this.readInterview(body, a);
    const texts = await loadTexts(this.prisma, g.org);
    const messageBody = renderStageMessage({ stage: a.stage, name: a.name, texts, prefix: HIRE_PREFIX, interviewAt, timeZone });
    const messageId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE chat.teacher_application SET interview_at = ${interviewAt}, interview_time_zone = ${timeZone}, meeting_link = ${meetingLink} WHERE id = ${a.id}::uuid`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'interview', ${g.actor.actorId}::uuid, ${`الموعد: ${formatInterview(interviewAt, timeZone)}`})`;
      if (messageBody.trim()) await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${a.stage}, ${messageBody}, ${g.actor.actorId}::uuid)`;
    });
    if (body.sendEmail !== false && messageBody.trim()) await this.deliver(a, a.stage, messageId, messageBody, texts, meetingLink);
    return this.detail(actorId, id);
  }

  async editMessage(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const newBody = text('body', body.body, 4000, true)!;
    const messageId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, edited, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${a.stage}, ${newBody}, true, ${g.actor.actorId}::uuid)`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'message_edited', ${g.actor.actorId}::uuid, 'تعديل رسالة المتقدم')`;
    });
    if (body.sendEmail === true) await this.deliver(a, a.stage, messageId, newBody, await loadTexts(this.prisma, g.org), a.meeting_link);
    return this.detail(actorId, id);
  }

  async resend(actorId: string, id: string) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const [m] = await this.prisma.$queryRaw<Array<{ id: string; body: string }>>`
      SELECT id::text AS id, body FROM chat.teacher_application_message WHERE application_id = ${a.id}::uuid AND stage = ${a.stage} ORDER BY created_at DESC LIMIT 1`;
    if (!m) throw conflict('لا توجد رسالة لهذه المرحلة. اكتب الرسالة أولًا.');
    const emailed = await this.deliver(a, a.stage, m.id, m.body, await loadTexts(this.prisma, g.org), a.meeting_link);
    await this.prisma.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'message_sent', ${g.actor.actorId}::uuid, ${emailed ? 'أُعيد إرسال الرسالة بالبريد' : 'تعذر إرسال البريد'})`;
    return { ...(await this.detail(actorId, id)), emailed };
  }

  private async deliver(a: HAppRow, stage: Stage, messageId: string, message: string, texts: Texts, meetingLink: string | null): Promise<boolean> {
    const tasks = (await this.carriesTasks(a.id, stage)) ? await this.sentTasks(a.id) : [];
    const [due] = tasks.length ? [tasks[tasks.length - 1]!.dueAt] : [null];
    const out = outgoingText({
      message, stage, subject: null, texts, meetingLink, trackingUrl: trackingUrl(a.token),
      tasks, taskDue: due ? formatInterview(new Date(due), a.interview_time_zone ?? 'UTC') : null,
    });
    const sent = await this.mail.send(a.email, 'جَوِّد | تحديث على طلبك', out, `${a.id}:${stage}`);
    await this.prisma.$executeRaw`UPDATE chat.teacher_application_message SET emailed_at = CASE WHEN ${sent} THEN now() ELSE emailed_at END, email_failed = ${!sent} WHERE id = ${messageId}::uuid`;
    return sent;
  }

  // ------------------------------------------------------ evaluation and the management meeting (لقاء الإدارة)

  /** PUT :id/evaluation: the department manager's opinion and the training rating (the department's manager or the owner). */
  async saveEvaluation(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    await saveEvaluation(this.prisma, a.id, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  /** PUT :id/meeting/assignee { staffId | null }: the owner hands the personal meeting to someone else. */
  async assignMeeting(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تحديد من يعقد لقاء الإدارة');
    const a = await this.load(g, id);
    if (a.stage !== 'management_meeting') throw conflict('الطلب ليس في مرحلة لقاء الإدارة');
    await assignMeeting(this.prisma, g.org, a.id, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  /** PUT :id/meeting/note { note }: the owner's, or the assigned holder's. */
  async saveMeetingNote(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id, 'see');
    if (!g.isOwner && a.meeting_assignee_id !== g.actor.actorId) throw denied('ملاحظة لقاء الإدارة: المالك أو من كُلّف باللقاء');
    await saveMeetingNote(this.prisma, a.id, a.stage, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  // ------------------------------------------------------------------------------------ jobs and departments

  async jobs(actorId: string) {
    const g = await this.gate(actorId);
    const jobs = await loadJobs(this.prisma, g.org);
    const stats = await this.prisma.$queryRaw<Array<{ job_id: string; tasks: number; applicants: number }>>`
      SELECT j.id::text AS job_id,
             (SELECT count(*)::int FROM chat.hiring_task t WHERE t.job_id = j.id AND t.archived_at IS NULL) AS tasks,
             (SELECT count(*)::int FROM chat.teacher_application a WHERE a.job_id = j.id AND a.stage NOT IN ('contract', 'rejected')) AS applicants
        FROM chat.hiring_job j WHERE j.organization_id = ${g.org}::uuid`;
    const by = new Map(stats.map((s) => [s.job_id, s]));
    const baseUrl = (process.env.APPLY_PUBLIC_URL ?? '').trim().replace(/\/+$/, '') || null;
    return {
      canManage: g.isOwner,
      items: jobs
        .filter((j) => g.isOwner || g.departments.includes(j.department_key))
        .map((j) => ({
          id: j.id, slug: j.slug, title: j.title_ar, level: j.level, departmentKey: j.department_key, departmentLabel: j.department_label, open: j.is_open,
          tasks: by.get(j.id)?.tasks ?? 0, openApplicants: by.get(j.id)?.applicants ?? 0,
          path: `/apply/jobs/${j.slug}`, url: baseUrl ? `${baseUrl}/apply/jobs/${j.slug}` : null,
        })),
    };
  }

  /** PATCH jobs/:jobId { open }: the super admin alone opens or closes a job. */
  async setJobOpen(actorId: string, jobId: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'فتح الوظائف وإغلاقها');
    if (!UUID.test(jobId)) throw notFound();
    if (typeof body.open !== 'boolean') throw validation('open', 'اختر فتح أو إغلاق');
    const n = await this.prisma.$executeRaw`UPDATE chat.hiring_job SET is_open = ${body.open}, updated_by = ${g.actor.actorId}::uuid WHERE id = ${jobId}::uuid AND organization_id = ${g.org}::uuid`;
    if (n !== 1) throw notFound();
    return this.jobs(actorId);
  }

  async departments(actorId: string) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'أقسام التوظيف');
    const rows = await this.prisma.$queryRaw<Array<{ key: string; label_ar: string; department_kind: string | null; department_id: string | null; linked_name: string | null; manager_name: string | null }>>`
      SELECT hd.key, hd.label_ar, hd.department_kind, d.id::text AS department_id, d.display_name AS linked_name, s.name AS manager_name
        FROM chat.hiring_department hd
        LEFT JOIN chat.department d ON d.organization_id = hd.organization_id
         AND ((hd.department_id IS NOT NULL AND d.id = hd.department_id) OR (hd.department_id IS NULL AND hd.department_kind IS NOT NULL AND d.kind = hd.department_kind))
        LEFT JOIN chat.staff s ON s.id = d.manager_id
       WHERE hd.organization_id = ${g.org}::uuid ORDER BY hd.sort_order`;
    const all = await this.prisma.$queryRaw<Array<{ id: string; display_name: string; kind: string }>>`
      SELECT id::text AS id, display_name, kind FROM chat.department WHERE organization_id = ${g.org}::uuid ORDER BY display_name`;
    return {
      items: rows.map((r) => ({
        key: r.key, label: r.label_ar, core: r.department_kind !== null, departmentId: r.department_id, departmentName: r.linked_name,
        managerName: r.manager_name, handledBy: r.manager_name ?? 'المالك',
      })),
      departments: all.map((d) => ({ id: d.id, name: d.display_name, kind: d.kind })),
    };
  }

  /** PUT departments/:key { departmentId | null }: which department of the system manages الماركتينج, الحسابات or البرمجة. */
  async linkDepartment(actorId: string, key: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'ربط القسم');
    const [d] = await this.prisma.$queryRaw<Array<{ department_kind: string | null }>>`
      SELECT department_kind FROM chat.hiring_department WHERE organization_id = ${g.org}::uuid AND key = ${key}`;
    if (!d) throw notFound();
    if (d.department_kind) throw conflict('هذا قسم أساسي ويُعرف تلقائيًا');
    const target = body.departmentId;
    if (target !== null && (typeof target !== 'string' || !UUID.test(target))) throw validation('departmentId', 'اختر قسمًا');
    if (target) {
      const [ok] = await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.department WHERE id = ${target}::uuid AND organization_id = ${g.org}::uuid`;
      if (!ok) throw validation('departmentId', 'اختر قسمًا');
    }
    await this.prisma.$executeRaw`UPDATE chat.hiring_department SET department_id = ${target as string | null}::uuid WHERE organization_id = ${g.org}::uuid AND key = ${key}`;
    return this.departments(actorId);
  }

  // ----------------------------------------------------------------------------------- practical task texts

  private async jobForTasks(g: HiringAccess, jobId: string) {
    if (!UUID.test(jobId)) throw notFound();
    const [j] = await this.prisma.$queryRaw<Array<{ id: string; department_key: string; title_ar: string }>>`
      SELECT id::text AS id, department_key, title_ar FROM chat.hiring_job WHERE id = ${jobId}::uuid AND organization_id = ${g.org}::uuid`;
    if (!j) throw notFound();
    if (!this.canAct(g, j)) throw denied('هذه الوظيفة ليست من قسمك');
    return j;
  }

  /** GET jobs/:jobId/tasks: the saved task texts of a job (the owner's, or the job's department manager's). */
  async tasks(actorId: string, jobId: string) {
    const g = await this.gate(actorId);
    const j = await this.jobForTasks(g, jobId);
    return { job: { id: j.id, title: j.title_ar }, items: await this.jobTasks(j.id) };
  }

  async createTask(actorId: string, jobId: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const j = await this.jobForTasks(g, jobId);
    const bodyText = text('body', body.body, 6000, true)!;
    const title = text('title', body.title, 120);
    const [last] = await this.prisma.$queryRaw<Array<{ m: number | null }>>`SELECT max(sort_order)::int AS m FROM chat.hiring_task WHERE job_id = ${j.id}::uuid`;
    await this.prisma.$executeRaw`
      INSERT INTO chat.hiring_task (organization_id, job_id, title_ar, body_ar, sort_order, updated_by)
      VALUES (${g.org}::uuid, ${j.id}::uuid, ${title}, ${bodyText}, ${(last?.m ?? 0) + 10}, ${g.actor.actorId}::uuid)`;
    return this.tasks(actorId, jobId);
  }

  private async taskJob(g: HiringAccess, taskId: string): Promise<{ jobId: string }> {
    if (!UUID.test(taskId)) throw notFound();
    const [t] = await this.prisma.$queryRaw<Array<{ job_id: string }>>`
      SELECT job_id::text AS job_id FROM chat.hiring_task WHERE id = ${taskId}::uuid AND organization_id = ${g.org}::uuid AND archived_at IS NULL`;
    if (!t) throw notFound();
    await this.jobForTasks(g, t.job_id);
    return { jobId: t.job_id };
  }

  /** PATCH tasks/:taskId { body?, title? }: the saved text changes for applicants sent from now on; what was sent never changes. */
  async updateTask(actorId: string, taskId: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const { jobId } = await this.taskJob(g, taskId);
    const bodyText = text('body', body.body, 6000, true)!;
    const title = body.title === undefined ? undefined : text('title', body.title, 120);
    await this.prisma.$executeRaw`
      UPDATE chat.hiring_task SET body_ar = ${bodyText}, title_ar = CASE WHEN ${title !== undefined} THEN ${title ?? null} ELSE title_ar END, updated_by = ${g.actor.actorId}::uuid
       WHERE id = ${taskId}::uuid`;
    return this.tasks(actorId, jobId);
  }

  async removeTask(actorId: string, taskId: string) {
    const g = await this.gate(actorId);
    const { jobId } = await this.taskJob(g, taskId);
    await this.prisma.$executeRaw`UPDATE chat.hiring_task SET archived_at = now(), updated_by = ${g.actor.actorId}::uuid WHERE id = ${taskId}::uuid`;
    return this.tasks(actorId, jobId);
  }

  // ------------------------------------------------------------------------- the form and the saved messages
  // The form and the messages are shared by every department: reading is open to whoever may open this area, writing is the owner's.

  private audience(raw: unknown): FormAudience {
    if (raw === undefined || raw === null || raw === '') return 'staff';
    if (typeof raw === 'string' && (AUDIENCES as readonly string[]).includes(raw)) return raw as FormAudience;
    throw validation('audience', 'نموذج غير صحيح');
  }

  async form(actorId: string, audience?: unknown) {
    const g = await this.gate(actorId);
    const a = this.audience(audience);
    const base = await formAdmin.form(this.prisma, g.org, [a]);
    return { audience: a, ...base };
  }

  async createQuestion(actorId: string, audience: unknown, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تعديل نموذج التقديم');
    await formAdmin.createQuestion(this.prisma, g.org, this.audience(audience), body);
    return this.form(actorId, audience);
  }

  async updateQuestion(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تعديل نموذج التقديم');
    await formAdmin.updateQuestion(this.prisma, g.org, AUDIENCES, id, body);
    return this.form(actorId, await this.audienceOf(id));
  }

  async removeQuestion(actorId: string, id: string) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تعديل نموذج التقديم');
    const audience = await this.audienceOf(id);
    await formAdmin.removeQuestion(this.prisma, g.org, AUDIENCES, id);
    return this.form(actorId, audience);
  }

  async reorder(actorId: string, audience: unknown, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تعديل نموذج التقديم');
    await formAdmin.reorder(this.prisma, g.org, [this.audience(audience)], body);
    return this.form(actorId, audience);
  }

  private async audienceOf(id: string): Promise<string | undefined> {
    if (!UUID.test(id)) return undefined;
    const [r] = await this.prisma.$queryRaw<Array<{ audience: string }>>`SELECT audience FROM chat.teacher_application_question WHERE id = ${id}::uuid`;
    return r?.audience;
  }

  async texts(actorId: string) {
    const g = await this.gate(actorId);
    return formAdmin.textsWithMeta(this.prisma, g.org, HIRING_TEXT_META);
  }

  async saveText(actorId: string, key: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تعديل الرسائل المحفوظة');
    if (!HIRING_TEXT_META.some((t) => t.key === key)) throw notFound();
    await formAdmin.saveTextRow(this.prisma, g.org, g.actor.actorId, key, body);
    return this.texts(actorId);
  }
}

