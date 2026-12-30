import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../platform/prisma.service';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../../communication/attachments/object-storage';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { NotificationService } from '../../communication/notifications/notification.service';
import { CommError } from '../../platform/errors';
import { TeacherOnboardingService } from '../teacher-onboarding.service';
import { TeacherFileService } from '../teacher-file.service';
import { applicationGate, type ApplicationAccess } from './teacher-application-gate';
import { ApplicationMailer } from './application-mail';
import { ACCOUNT_STAGES, INTERVIEW_STAGES, STAGES, STAGE_LABEL_AR, moveRule, movesFrom, type Stage, type Subject } from './application-stages';
import { formatInterview, isValidTimeZone, outgoingText, renderStageMessage, whatsappLink, type Texts } from './application-messages';
import { AUDIENCE_LINK, AUDIENCE_SUBJECTS, addSubject, isTeachingAudience, loadSubjects, nameOf, type TeachingAudience } from './application-subjects';
import { applyBaseUrl, conflict, denied, loadQuestions, loadTexts, notFound, readSubject, subjectAudience, trackingUrl, validation, type FormAudience } from './application-common';
import * as formAdmin from './application-form-admin';
import { assignMeeting, isMeetingHolder, loadEvaluation, saveEvaluation, saveMeetingNote } from './application-meeting';
import { StaffRole } from '../../communication/contracts/vocab';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const READ_TTL_SECONDS = 300;

interface AppRow {
  id: string; name: string; email: string; whatsapp: string; subject: Subject; country: string | null; experience_years: number | null;
  has_video: boolean; answers: unknown; stage: Stage; stage_entered_at: Date; interview_at: Date | null; interview_time_zone: string | null;
  meeting_link: string | null; teacher_id: string | null; planned_teacher_id: string; probation_started_at: Date | null; contract_at: Date | null;
  rejected_from_stage: string | null; rejected_at: Date | null; visible_reason: string | null; internal_reason: string | null;
  disable_pending: boolean; created_at: Date; token: string; teaching_audience: TeachingAudience | null;
}

const text = (field: string, v: unknown, max: number, required = false): string | null => {
  if (v === undefined || v === null || v === '') {
    if (required) throw validation(field, 'مطلوب');
    return null;
  }
  if (typeof v !== 'string') throw validation(field, 'نص غير صحيح');
  const t = v.trim();
  if (!t && required) throw validation(field, 'مطلوب');
  if (t.length > max) throw validation(field, `الحد الأقصى ${max} حرف`);
  return t || null;
};

function daysBetween(from: Date | null, to: Date): number | null {
  return from ? Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000)) : null;
}

/**
 * PD-92: the staff side of teacher applications: the list, the application, the moves between stages, the messages, and
 * the form and saved texts the Teachers department edits. Who may do what is decided by `applicationGate`.
 */
@Injectable()
export class TeacherApplicationService {
  private readonly log = new Logger('TeacherApplication');

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly onboarding: TeacherOnboardingService,
    private readonly files: TeacherFileService,
    private readonly mail: ApplicationMailer,
    private readonly notifications: NotificationService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private gate(actorId: string): Promise<ApplicationAccess> {
    return applicationGate(this.prisma, this.conversations, actorId);
  }

  /** The department's gate; failing it, the staff member who holds THIS application's management meeting may open it (and nothing else). */
  private async gateOrHolder(actorId: string, id: string): Promise<ApplicationAccess> {
    try {
      return await this.gate(actorId);
    } catch (e) {
      if (!(e instanceof CommError)) throw e;
      const actor = await this.conversations.requireActor(actorId).catch(() => null);
      if (actor?.organizationId && (await isMeetingHolder(this.prisma, actor.organizationId, id, actor.actorId))) {
        return { actor, role: 'holder', org: actor.organizationId, isManager: false };
      }
      throw e;
    }
  }

  private requireOwner(g: ApplicationAccess, what: string): void {
    if (g.role !== 'super_admin') throw denied(`${what}: المالك فقط`);
  }

  private requireManager(g: ApplicationAccess, what: string): void {
    if (!g.isManager) throw denied(`${what}: مدير قسم المعلمين فقط`);
  }

  async access(actorId: string) {
    try {
      const g = await this.gate(actorId);
      return { canView: true, canManage: g.isManager, role: g.role };
    } catch (e) {
      if (e instanceof CommError) return { canView: false, canManage: false, role: null };
      throw e;
    }
  }

  // ---------------------------------------------------------------- the list

  async list(actorId: string, q: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const stage = typeof q.stage === 'string' && (STAGES as readonly string[]).includes(q.stage) ? q.stage : null;
    const subject = typeof q.subject === 'string' && q.subject ? q.subject : null;
    // PD-99: "Arabs" also lists those who chose both, "non-Arabs" too (someone who chose both appears under each).
    const audience = isTeachingAudience(q.audience) && q.audience !== 'both' ? q.audience : null;
    const subjects = await loadSubjects(this.prisma, g.org);
    const search = typeof q.q === 'string' && q.q.trim() ? `%${q.q.trim().replace(/[%_\\]/g, '\\$&')}%` : null;
    const rows = await this.prisma.$queryRaw<Array<{
      id: string; name: string; subject: string; experience_years: number | null; has_video: boolean; stage: Stage; interview_at: Date | null;
      interview_time_zone: string | null; probation_started_at: Date | null; contract_at: Date | null; rejected_at: Date | null; created_at: Date;
      teacher_id: string | null; stage_entered_at: Date; teaching_audience: TeachingAudience | null;
    }>>`
      SELECT id::text AS id, name, subject, experience_years::float8 AS experience_years, has_video, stage, interview_at, interview_time_zone,
             probation_started_at, contract_at, rejected_at, created_at, teacher_id::text AS teacher_id, stage_entered_at, teaching_audience
        FROM chat.teacher_application
       WHERE organization_id = ${g.org}::uuid AND circle = 'teacher'
         AND (${subject}::text IS NULL OR subject = ${subject})
         AND (${audience}::text IS NULL OR teaching_audience IN (${audience}, 'both'))
         AND (${search}::text IS NULL OR name ILIKE ${search} OR email ILIKE ${search} OR whatsapp ILIKE ${search})
       ORDER BY created_at DESC LIMIT 1000`;
    const counts: Record<string, number> = Object.fromEntries(STAGES.map((s) => [s, 0]));
    for (const r of rows) counts[r.stage] = (counts[r.stage] ?? 0) + 1;
    const now = new Date();
    const items = rows
      .filter((r) => !stage || r.stage === stage)
      .map((r) => ({
        id: r.id,
        name: r.name,
        subject: r.subject,
        subjectName: { ar: nameOf(subjects, r.subject, 'ar'), en: nameOf(subjects, r.subject, 'en') },
        teachingAudience: r.teaching_audience,
        experienceYears: r.experience_years,
        hasVideo: r.has_video,
        stage: r.stage,
        stageLabel: STAGE_LABEL_AR[r.stage],
        interviewAt: r.interview_at?.toISOString() ?? null,
        interviewTimeZone: r.interview_time_zone,
        daysInProbation: r.probation_started_at ? daysBetween(r.probation_started_at, r.contract_at ?? r.rejected_at ?? now) : null,
        inProbation: r.stage === 'probation',
        hasAccount: r.teacher_id !== null,
        createdAt: r.created_at.toISOString(),
      }));
    return { items, counts, total: rows.length, canManage: g.isManager, subjects: subjects.map((x) => ({ key: x.key, nameAr: x.nameAr, nameEn: x.nameEn })) };
  }

  // ------------------------------------------------------------ one applicant

  private async load(g: ApplicationAccess, id: string): Promise<AppRow> {
    if (!UUID.test(id)) throw notFound();
    const [a] = await this.prisma.$queryRaw<AppRow[]>`
      SELECT id::text AS id, name, email, whatsapp, subject, country, experience_years::float8 AS experience_years, has_video, answers, stage, stage_entered_at,
             interview_at, interview_time_zone, meeting_link, teacher_id::text AS teacher_id, planned_teacher_id::text AS planned_teacher_id,
             probation_started_at, contract_at, rejected_from_stage, rejected_at, visible_reason, internal_reason, disable_pending, created_at, token, teaching_audience
        FROM chat.teacher_application WHERE id = ${id}::uuid AND organization_id = ${g.org}::uuid AND circle = 'teacher'`;
    if (!a) throw notFound();
    return a;
  }

  async detail(actorId: string, id: string) {
    const g = await this.gateOrHolder(actorId, id);
    const a = await this.load(g, id);
    const { evaluation, meeting } = await loadEvaluation(this.prisma, a.id);
    const texts = await loadTexts(this.prisma, g.org);
    const events = await this.prisma.$queryRaw<Array<{ id: string; kind: string; from_stage: string | null; to_stage: string | null; actor_id: string | null; actor_name: string | null; body: string | null; created_at: Date }>>`
      SELECT e.id::text AS id, e.kind, e.from_stage, e.to_stage, e.actor_id::text AS actor_id, s.name AS actor_name, e.body, e.created_at
        FROM chat.teacher_application_event e LEFT JOIN chat.staff s ON s.id = e.actor_id
       WHERE e.application_id = ${a.id}::uuid ORDER BY e.created_at ASC, e.id ASC`;
    const messages = await this.prisma.$queryRaw<Array<{ id: string; stage: string; body: string; edited: boolean; emailed_at: Date | null; email_failed: boolean; created_at: Date; created_by_name: string | null }>>`
      SELECT m.id::text AS id, m.stage, m.body, m.edited, m.emailed_at, m.email_failed, m.created_at, s.name AS created_by_name
        FROM chat.teacher_application_message m LEFT JOIN chat.staff s ON s.id = m.created_by
       WHERE m.application_id = ${a.id}::uuid ORDER BY m.created_at DESC`;
    const fileRows = await this.prisma.$queryRaw<Array<{ id: string; question_key: string; kind: string; mime_type: string; byte_size: number; original_name: string | null }>>`
      SELECT id::text AS id, question_key, kind, mime_type, byte_size::float8 AS byte_size, original_name
        FROM chat.teacher_application_file WHERE application_id = ${a.id}::uuid AND status = 'ready' ORDER BY created_at`;
    const current = messages.find((m) => m.stage === a.stage) ?? null;
    const baseText = current?.body ?? renderStageMessage({ stage: a.stage, name: a.name, texts, interviewAt: a.interview_at, timeZone: a.interview_time_zone, visibleReason: a.visible_reason });
    const track = trackingUrl(a.token);
    const out = outgoingText({ message: baseText, stage: a.stage, subject: a.subject, audience: a.teaching_audience, texts, meetingLink: a.meeting_link, trackingUrl: track });
    const moves = (g.role === 'holder' ? [] : movesFrom(a.stage, g.isManager)).map((to) => ({
      to,
      label: STAGE_LABEL_AR[to],
      needsInterview: INTERVIEW_STAGES.includes(to),
      createsAccount: ACCOUNT_STAGES.includes(to) && a.teacher_id === null,
      isRejection: to === 'rejected',
      needsDisableChoice: to === 'rejected' && a.teacher_id !== null,
      managerOnly: moveRule(a.stage, to) === 'manager',
    }));
    const now = new Date();
    return {
      id: a.id,
      name: a.name,
      email: a.email,
      whatsapp: a.whatsapp,
      subject: a.subject,
      subjectName: { ar: nameOf(await loadSubjects(this.prisma, g.org), a.subject, 'ar'), en: nameOf(await loadSubjects(this.prisma, g.org), a.subject, 'en') },
      teachingAudience: a.teaching_audience,
      country: a.country,
      experienceYears: a.experience_years,
      stage: a.stage,
      stageLabel: STAGE_LABEL_AR[a.stage],
      stageEnteredAt: a.stage_entered_at.toISOString(),
      createdAt: a.created_at.toISOString(),
      interview: a.interview_at && a.interview_time_zone
        ? { at: a.interview_at.toISOString(), timeZone: a.interview_time_zone, meetingLink: a.meeting_link, display: formatInterview(a.interview_at, a.interview_time_zone) }
        : null,
      teacherId: a.teacher_id,
      hasAccount: a.teacher_id !== null,
      disablePending: a.disable_pending,
      daysInProbation: a.probation_started_at ? daysBetween(a.probation_started_at, a.contract_at ?? a.rejected_at ?? now) : null,
      rejection: a.stage === 'rejected'
        ? { fromStage: a.rejected_from_stage, at: a.rejected_at?.toISOString() ?? null, visibleReason: a.visible_reason, internalReason: a.internal_reason }
        : null,
      // The answers exactly as submitted, each with the question wording it was asked under.
      answers: a.answers,
      files: fileRows.map((f) => ({ id: f.id, questionKey: f.question_key, kind: f.kind, mimeType: f.mime_type, byteSize: Number(f.byte_size), name: f.original_name })),
      history: events.filter((e) => e.kind !== 'note').map((e) => ({ id: e.id, kind: e.kind, fromStage: e.from_stage, toStage: e.to_stage, by: e.actor_name, body: e.body, at: e.created_at.toISOString() })),
      notes: events.filter((e) => e.kind === 'note').map((e) => ({ id: e.id, by: e.actor_name, body: e.body, at: e.created_at.toISOString() })).reverse(),
      message: current
        ? { id: current.id, stage: current.stage, body: current.body, edited: current.edited, emailed: current.emailed_at !== null, emailFailed: current.email_failed, at: current.created_at.toISOString(), by: current.created_by_name }
        : null,
      sentMessages: messages.map((m) => ({ id: m.id, stage: m.stage, edited: m.edited, emailed: m.emailed_at !== null, at: m.created_at.toISOString(), by: m.created_by_name })),
      outgoingText: out,
      whatsappUrl: whatsappLink(a.whatsapp, out),
      trackingUrl: track,
      moves,
      // PD-95: what the owner reads before the management meeting, and who holds it.
      evaluation,
      meeting: { ...meeting, held: a.stage === 'management_meeting', canAssign: g.role === 'super_admin' && a.stage === 'management_meeting',
        canNote: a.stage === 'management_meeting' && (g.role === 'super_admin' || g.role === 'holder') },
      can: g.role === 'holder'
        ? { move: false, manage: false, note: false, editMessage: false, evaluate: false }
        : { move: moves.length > 0, manage: g.isManager, note: true, editMessage: true, evaluate: g.isManager },
      mailAvailable: this.mail.available,
    };
  }

  async fileUrl(actorId: string, id: string, fileId: string) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    if (!UUID.test(fileId)) throw notFound();
    const [f] = await this.prisma.$queryRaw<Array<{ object_key: string; mime_type: string; original_name: string | null }>>`
      SELECT object_key, mime_type, original_name FROM chat.teacher_application_file WHERE id = ${fileId}::uuid AND application_id = ${a.id}::uuid AND status = 'ready'`;
    if (!f) throw notFound();
    return { url: await this.storage.signedReadUrl(f.object_key, READ_TTL_SECONDS), mimeType: f.mime_type, name: f.original_name, expiresInSeconds: READ_TTL_SECONDS };
  }

  async byTeacher(actorId: string, teacherId: string) {
    const g = await this.gate(actorId);
    if (!UUID.test(teacherId)) throw notFound();
    const [r] = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id::text AS id FROM chat.teacher_application WHERE teacher_id = ${teacherId}::uuid AND organization_id = ${g.org}::uuid AND circle = 'teacher'`;
    if (!r) throw notFound();
    return { id: r.id };
  }

  async addNote(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const note = text('body', body.body, 2000, true)!;
    await this.prisma.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'note', ${g.actor.actorId}::uuid, ${note})`;
    return this.detail(actorId, id);
  }

  // ------------------------------------------------------------ stage moves

  /**
   * POST /teacher-applications/:id/stage
   * { to, interviewAt?, timeZone?, meetingLink?, messageOverride?, visibleReason?, internalReason?, disableAccount?, sendEmail? }
   */
  async move(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const to = typeof body.to === 'string' && (STAGES as readonly string[]).includes(body.to) ? (body.to as Stage) : null;
    if (!to) throw validation('to', 'مرحلة غير صحيحة');
    const who = moveRule(a.stage, to);
    if (who === null) throw conflict('لا يمكن الانتقال من هذه المرحلة إلى المرحلة المطلوبة', { from: a.stage, to });
    if (who === 'manager') this.requireManager(g, to === 'rejected' ? 'الرفض' : to === 'contract' ? 'تأكيد التعاقد' : 'قبول المتقدم');

    let interviewAt: Date | null = a.interview_at;
    let timeZone = a.interview_time_zone;
    let meetingLink = a.meeting_link;
    if (INTERVIEW_STAGES.includes(to)) {
      ({ interviewAt, timeZone, meetingLink } = this.readInterview(body, null));
    }
    const visibleReason = to === 'rejected' ? text('visibleReason', body.visibleReason, 500) : null;
    const internalReason = to === 'rejected' ? text('internalReason', body.internalReason, 1000) : null;
    let disableAccount = false;
    if (to === 'rejected' && a.teacher_id) {
      if (typeof body.disableAccount !== 'boolean') {
        throw conflict('للمتقدم حساب معلم. هل تريد تعطيله؟ أكّد قرارك.', { needsDisableConfirmation: true, teacherId: a.teacher_id });
      }
      disableAccount = body.disableAccount;
    }
    const override = text('messageOverride', body.messageOverride, 4000);

    // 1. The account, through the existing add-teacher flow (idempotent by the planned id: a retry makes no second teacher).
    let account: { teacherId: string; signIn: string; firstLogin?: Record<string, unknown> } | null = null;
    let teacherId = a.teacher_id;
    if (ACCOUNT_STAGES.includes(to) && !teacherId) {
      try {
        const r = (await this.onboarding.add(actorId, {
          id: a.planned_teacher_id,
          name: a.name,
          email: a.email,
          phone: /^\+?\d{7,15}$/.test(a.whatsapp) ? a.whatsapp : undefined,
          teachingMarket: a.country ? a.country.slice(0, 80) : undefined,
          note: 'created from a teacher application',
          confirmSimilarName: true,
        })) as { teacher: { id: string }; signIn: string; firstLogin?: Record<string, unknown> };
        teacherId = r.teacher.id;
        account = { teacherId, signIn: r.signIn, firstLogin: r.firstLogin };
      } catch (e) {
        if (e instanceof CommError) throw conflict(`تعذر إنشاء حساب المعلم: ${e.message}`, { account: true, code: e.code });
        throw e;
      }
      await this.files.updatePersonal(actorId, teacherId, { subject: a.subject, reason: 'subject from the teacher application' }).catch((e) => this.log.warn(`subject not set on the new teacher's file: ${(e as Error).name}`));
    }

    // 2. A rejected applicant whose account exists: switch it off through the existing offboarding, before anything changes.
    let accountDisabled = false;
    if (disableAccount && teacherId) {
      await this.onboarding.offboard(actorId, teacherId, { reason: 'application rejected', cancelOpenLessons: true });
      accountDisabled = true;
    }

    const texts = await loadTexts(this.prisma, g.org);
    const messageBody = override ?? renderStageMessage({ stage: to, name: a.name, texts, interviewAt, timeZone, visibleReason });
    const messageId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE chat.teacher_application SET
               stage = ${to}, stage_entered_at = now(),
               interview_at = ${interviewAt}, interview_time_zone = ${timeZone}, meeting_link = ${meetingLink},
               teacher_id = ${teacherId}::uuid,
               probation_started_at = CASE WHEN ${to} = 'probation' THEN now() ELSE probation_started_at END,
               contract_at = CASE WHEN ${to} = 'contract' THEN now() ELSE contract_at END,
               rejected_from_stage = CASE WHEN ${to} = 'rejected' THEN ${a.stage} ELSE rejected_from_stage END,
               rejected_at = CASE WHEN ${to} = 'rejected' THEN now() ELSE rejected_at END,
               visible_reason = CASE WHEN ${to} = 'rejected' THEN ${visibleReason} ELSE visible_reason END,
               internal_reason = CASE WHEN ${to} = 'rejected' THEN ${internalReason} ELSE internal_reason END,
               disable_pending = ${to === 'rejected' && teacherId !== null && !accountDisabled}
         WHERE id = ${a.id}::uuid AND stage = ${a.stage}`;
      if (n !== 1) throw conflict('تغيّرت حالة الطلب. حدّث الصفحة وحاول مرة أخرى.');
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, from_stage, to_stage, actor_id) VALUES (${a.id}::uuid, 'stage', ${a.stage}, ${to}, ${g.actor.actorId}::uuid)`;
      if (account) await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'account_created', ${g.actor.actorId}::uuid, 'تم إنشاء حساب المعلم')`;
      if (accountDisabled) await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'account_disabled', ${g.actor.actorId}::uuid, 'تم تعطيل حساب المعلم بعد الرفض')`;
      // PD-95: a stage with no saved text yet (a seed slot) has no automatic message: nothing empty is stored or sent.
      if (messageBody.trim()) await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, edited, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${to}, ${messageBody}, ${override !== null}, ${g.actor.actorId}::uuid)`;
    });

    const emailed = body.sendEmail === false || !messageBody.trim() ? null : await this.deliver(a, to, messageId, messageBody, texts, interviewAt, meetingLink);
    if (teacherId && !accountDisabled && to !== 'rejected') await this.notifyTeacher(teacherId, a.id, messageId, to);
    const view = await this.detail(actorId, id);
    return { ...view, emailed, account };
  }

  private readInterview(body: Record<string, unknown>, fallback: AppRow | null) {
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

  /** PATCH :id/interview: a new time or link in an interview stage; the message is written again and sent. */
  async updateInterview(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    if (!INTERVIEW_STAGES.includes(a.stage)) throw conflict('الموعد يُحدد في مرحلة الانترفيو فقط');
    const { interviewAt, timeZone, meetingLink } = this.readInterview(body, a);
    const texts = await loadTexts(this.prisma, g.org);
    const messageBody = renderStageMessage({ stage: a.stage, name: a.name, texts, interviewAt, timeZone });
    const messageId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE chat.teacher_application SET interview_at = ${interviewAt}, interview_time_zone = ${timeZone}, meeting_link = ${meetingLink} WHERE id = ${a.id}::uuid`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'interview', ${g.actor.actorId}::uuid, ${`الموعد: ${formatInterview(interviewAt, timeZone)}`})`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${a.stage}, ${messageBody}, ${g.actor.actorId}::uuid)`;
    });
    if (body.sendEmail !== false) await this.deliver(a, a.stage, messageId, messageBody, texts, interviewAt, meetingLink);
    return this.detail(actorId, id);
  }

  /** PUT :id/message { body, sendEmail? }: this applicant's own wording for the current stage; the saved text is untouched. */
  async editMessage(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const newBody = text('body', body.body, 4000, true)!;
    const messageId = randomUUID();
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO chat.teacher_application_message (id, application_id, stage, body, edited, created_by) VALUES (${messageId}::uuid, ${a.id}::uuid, ${a.stage}, ${newBody}, true, ${g.actor.actorId}::uuid)`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'message_edited', ${g.actor.actorId}::uuid, 'تعديل رسالة المتقدم')`;
    });
    if (body.sendEmail === true) {
      const texts = await loadTexts(this.prisma, g.org);
      await this.deliver(a, a.stage, messageId, newBody, texts, a.interview_at, a.meeting_link);
    }
    return this.detail(actorId, id);
  }

  /** POST :id/message/send: the current message by e-mail again. */
  async resend(actorId: string, id: string) {
    const g = await this.gate(actorId);
    const a = await this.load(g, id);
    const [m] = await this.prisma.$queryRaw<Array<{ id: string; body: string }>>`
      SELECT id::text AS id, body FROM chat.teacher_application_message WHERE application_id = ${a.id}::uuid AND stage = ${a.stage} ORDER BY created_at DESC LIMIT 1`;
    if (!m) throw notFound();
    const texts = await loadTexts(this.prisma, g.org);
    const emailed = await this.deliver(a, a.stage, m.id, m.body, texts, a.interview_at, a.meeting_link);
    await this.prisma.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'message_sent', ${g.actor.actorId}::uuid, ${emailed ? 'أُعيد إرسال الرسالة بالبريد' : 'تعذر إرسال البريد'})`;
    return { ...(await this.detail(actorId, id)), emailed };
  }

  /** POST :id/disable-account: the manager confirms switching off the account of an applicant rejected after it existed. */
  async confirmDisable(actorId: string, id: string) {
    const g = await this.gate(actorId);
    this.requireManager(g, 'تعطيل الحساب');
    const a = await this.load(g, id);
    if (a.stage !== 'rejected' || !a.teacher_id || !a.disable_pending) throw conflict('لا يوجد حساب ينتظر التعطيل');
    await this.onboarding.offboard(actorId, a.teacher_id, { reason: 'application rejected', cancelOpenLessons: true });
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE chat.teacher_application SET disable_pending = false WHERE id = ${a.id}::uuid`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, actor_id, body) VALUES (${a.id}::uuid, 'account_disabled', ${g.actor.actorId}::uuid, 'تم تعطيل حساب المعلم بعد الرفض')`;
    });
    return this.detail(actorId, id);
  }

  private async deliver(a: AppRow, stage: Stage, messageId: string, message: string, texts: Texts, interviewAt: Date | null, meetingLink: string | null): Promise<boolean> {
    void interviewAt;
    const url = trackingUrl(a.token);
    const out = outgoingText({ message, stage, subject: a.subject, audience: a.teaching_audience, texts, meetingLink, trackingUrl: url });
    const sent = await this.mail.send(a.email, 'جَوِّد | تحديث على طلب انضمامك', out, `${a.id}:${stage}`);
    await this.prisma.$executeRaw`UPDATE chat.teacher_application_message SET emailed_at = CASE WHEN ${sent} THEN now() ELSE emailed_at END, email_failed = ${!sent} WHERE id = ${messageId}::uuid`;
    return sent;
  }

  private async notifyTeacher(teacherId: string, applicationId: string, messageId: string, stage: Stage): Promise<void> {
    try {
      await this.notifications.schedule({
        dedupeKey: `teacher-application:${applicationId}:${messageId}`,
        templateKey: 'teacher_application_stage',
        eventType: 'teacher_application_stage',
        recipientId: teacherId,
        priority: 'normal',
        variables: { message: `طلبك الآن: ${STAGE_LABEL_AR[stage]}` },
        scheduledAt: new Date(),
      });
    } catch (e) {
      this.log.warn(`stage notification not scheduled: ${(e as Error).name}`);
    }
  }

  // --------------------------------------------------- the form and the texts

  /**
   * `subject` (PD-98) picks one subject's form; without it this is the general teachers' form, as before.
   * Each subject's questions are rows of their own, so what is changed here never reaches another form.
   */
  async form(actorId: string, subjectRaw?: unknown) {
    const g = await this.gate(actorId);
    const subject = await readSubject(this.prisma, g.org, subjectRaw);
    const base = await formAdmin.form(this.prisma, g.org, [subject ? subjectAudience(subject) : 'teacher']);
    // the subject question is answered by the link itself in a subject's form, so it is not an editable row there
    return { subject, questions: subject ? base.questions.filter((q) => q.key !== 'subject') : base.questions };
  }

  /** GET form/subjects: every subject with its direct link(s) and how many questions its form has (PD-99: the names too). */
  async subjectForms(actorId: string) {
    const g = await this.gate(actorId);
    const base = applyBaseUrl();
    const subjects = await loadSubjects(this.prisma, g.org);
    const rows = await Promise.all(subjects.map(async (s) => {
      const qs = (await loadQuestions(this.prisma, g.org, false, [subjectAudience(s.key)])).filter((q) => q.key !== 'subject');
      const path = `/apply/subjects/${s.key}`;
      // Quran, Arabic and Islamic Studies also have two ready links with the Arabs / non-Arabs answer already chosen
      const audienceLinks = AUDIENCE_SUBJECTS.includes(s.key)
        ? (['arabs', 'non_arabs'] as const).map((a) => ({ audience: a, path: `${path}/${AUDIENCE_LINK[a]}`, url: base ? `${base}${path}/${AUDIENCE_LINK[a]}` : null }))
        : [];
      return { subject: s.key, nameAr: s.nameAr, nameEn: s.nameEn, builtin: s.builtin, path, url: base ? `${base}${path}` : null, questionCount: qs.length, audienceLinks };
    }));
    return { subjects: rows, general: { path: '/apply', url: base ? `${base}/apply` : null } };
  }

  /** POST form/subjects { nameAr, nameEn }: adds a subject; its link and its form (a copy of the general form) exist at once. */
  async createSubject(actorId: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    await addSubject(this.prisma, g.org, body);
    return this.subjectForms(actorId);
  }

  private async subjectOfQuestion(org: string, id: string): Promise<Subject | null> {
    const rows = await this.prisma.$queryRaw<Array<{ audience: string }>>`
      SELECT audience FROM chat.teacher_application_question WHERE id::text = ${id} AND organization_id = ${org}::uuid`;
    const a = rows[0]?.audience ?? '';
    return a.startsWith('teacher_') ? a.slice('teacher_'.length) : null;
  }

  /** The audiences of the teachers' forms: the general one and one per subject. */
  private async teacherAudiences(org: string): Promise<FormAudience[]> {
    return ['teacher', ...(await loadSubjects(this.prisma, org)).map((s) => subjectAudience(s.key))];
  }

  async createQuestion(actorId: string, body: Record<string, unknown>, subjectRaw?: unknown) {
    const g = await this.gate(actorId);
    const subject = await readSubject(this.prisma, g.org, subjectRaw);
    await formAdmin.createQuestion(this.prisma, g.org, subject ? subjectAudience(subject) : 'teacher', body);
    return this.form(actorId, subject);
  }

  async updateQuestion(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    await formAdmin.updateQuestion(this.prisma, g.org, await this.teacherAudiences(g.org), id, body);
    return this.form(actorId, await this.subjectOfQuestion(g.org, id));
  }

  async removeQuestion(actorId: string, id: string) {
    const g = await this.gate(actorId);
    const subject = await this.subjectOfQuestion(g.org, id);
    await formAdmin.removeQuestion(this.prisma, g.org, await this.teacherAudiences(g.org), id);
    return this.form(actorId, subject);
  }

  /** { order: [{ id, step }] } in the new order, every active question of that one form. */
  async reorder(actorId: string, body: Record<string, unknown>, subjectRaw?: unknown) {
    const g = await this.gate(actorId);
    const subject = await readSubject(this.prisma, g.org, subjectRaw);
    await formAdmin.reorder(this.prisma, g.org, [subject ? subjectAudience(subject) : 'teacher'], body);
    return this.form(actorId, subject);
  }

  // ------------------------------------------- PD-95: the management meeting (لقاء الإدارة) and what the owner reads before it

  /** PUT :id/evaluation { opinion?, trainingRating?, trainingNote? }: the Teachers manager's (or the owner's). */
  async saveEvaluation(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireManager(g, 'رأي المدير وتقييم التدريب');
    const a = await this.load(g, id);
    await saveEvaluation(this.prisma, a.id, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  /** PUT :id/meeting/assignee { staffId | null }: the owner hands the meeting to someone else. */
  async assignMeeting(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'تحديد من يعقد لقاء الإدارة');
    const a = await this.load(g, id);
    if (a.stage !== 'management_meeting') throw conflict('الطلب ليس في مرحلة لقاء الإدارة');
    await assignMeeting(this.prisma, g.org, a.id, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  /** PUT :id/meeting/note { note }: the owner's, or the holder's. */
  async saveMeetingNote(actorId: string, id: string, body: Record<string, unknown>) {
    const g = await this.gateOrHolder(actorId, id);
    if (g.role !== 'super_admin' && g.role !== 'holder') throw denied('ملاحظة لقاء الإدارة: المالك أو من كُلّف باللقاء');
    const a = await this.load(g, id);
    await saveMeetingNote(this.prisma, a.id, a.stage, g.actor.actorId, body);
    return this.detail(actorId, id);
  }

  /** GET meeting/assignees: the active staff the owner may hand the meeting to (owner only). */
  async meetingAssignees(actorId: string) {
    const g = await this.gate(actorId);
    this.requireOwner(g, 'قائمة الفريق');
    const rows = await this.prisma.$queryRaw<Array<{ id: string; name: string; role: string }>>`
      SELECT id::text AS id, name, role FROM chat.staff WHERE organization_id = ${g.org}::uuid AND is_active AND role <> ${StaffRole.SUPER_ADMIN} ORDER BY name`;
    return { items: rows };
  }

  async texts(actorId: string) {
    const g = await this.gate(actorId);
    const texts = await loadTexts(this.prisma, g.org);
    const meta: Array<{ key: string; label: string; hint?: string }> = [
      { key: 'stage.received', label: 'في انتظار المراجعة', hint: '{الاسم}' },
      { key: 'stage.first_interview', label: 'الانترفيو الأول', hint: '{الاسم} {الموعد}' },
      { key: 'stage.second_interview', label: 'الانترفيو الثاني', hint: '{الاسم} {الموعد}' },
      { key: 'stage.training', label: 'تحت التدريب', hint: '{الاسم}' },
      { key: 'stage.management_meeting', label: 'لقاء الإدارة (اختياري)', hint: '{الاسم}' },
      { key: 'stage.probation', label: 'تحت الاختبار', hint: '{الاسم}' },
      { key: 'stage.contract', label: 'تم التعاقد', hint: '{الاسم}' },
      { key: 'stage.rejected', label: 'لم يتم القبول', hint: '{الاسم} {الملاحظة}' },
      { key: 'stage.rejected.note', label: 'ملاحظة الرفض (تظهر فقط إذا كُتب سبب للمتقدم)', hint: '{السبب}' },
      // one per subject, under its Arabic name (PD-99: the twelve built-in subjects and the ones staff add)
      ...(await loadSubjects(this.prisma, g.org)).map((x) => ({ key: `trial.${x.key}`, label: `تعليمات الحصة التجريبية: ${x.nameAr}` })),
      { key: 'trial.all', label: 'تُضاف لكل المواد' },
      { key: 'trial.dialect', label: 'تُضاف لكل المواد ما عدا الإنجليزية (اللهجة الخليجية أو الفصحى فقط)' },
      { key: 'trial.non_arabs', label: 'القرآن والعربية والتربية الإسلامية: لمن يدرّس غير العرب (بدل شرط اللهجة)' },
      { key: 'trial.both', label: 'القرآن والعربية والتربية الإسلامية: لمن يدرّس العرب وغير العرب (تُضاف بعد شرط اللهجة)' },
    ];
    return { texts: meta.map((m) => ({ ...m, body: texts[m.key] ?? '' })) };
  }

  async saveText(actorId: string, key: string, body: Record<string, unknown>) {
    const g = await this.gate(actorId);
    const { texts } = await this.texts(actorId);
    if (!texts.some((t) => t.key === key)) throw notFound();
    await formAdmin.saveTextRow(this.prisma, g.org, g.actor.actorId, key, body);
    return this.texts(actorId);
  }
}
