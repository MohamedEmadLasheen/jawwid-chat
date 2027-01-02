import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../platform/prisma.service';
import { ApplicantNotices } from './applicant-notices';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../../communication/attachments/object-storage';
import { LoginRateLimiter } from '../../platform/auth/login-rate-limit';
import { CommError, CommErrorCode } from '../../platform/errors';
import { issueApplyToken, readApplyToken, APPLY_MIN_FILL_MS } from './application-form-token';
import {
  AnswerError, buildAnswers, sniffMatches, uploadKindOf, UPLOAD_LIMITS, UPLOADS_FOR, MAX_FILES_PER_QUESTION, MAX_LINKS_PER_QUESTION,
  type UploadRef,
} from './application-answers';
import { STAGES, STAGE_LABEL_AR, HIRING_STAGE_LABEL_AR, trackFor, type HiringLevel, type Stage, type Subject } from './application-stages';
import { HIRE_PREFIX, formatInterview, outgoingText, renderStageMessage, trialInstructions } from './application-messages';
import { ApplicationMailer } from './application-mail';
import {
  audiencesForJob, conflict, ensureDefaults, ensureHiringDefaults, hashIp, JOB_CLOSED_MESSAGE, loadJobBySlug, loadJobs, loadQuestions, loadTexts,
  newTrackingToken, notFound, publicOrganizationId, readSubject, subjectAudience, trackingUrl, validation, type FormAudience, type JobRow,
} from './application-common';
import { HIRING_STEPS } from './hiring-catalog';
import { loadSubjects, nameOf, type SubjectRow, type TeachingAudience } from './application-subjects';
import { CLOSED_EN, DEPT_EN, HIRING_STEPS_EN, JOB_EN, Lang, OPTIONS_EN, STAGE_EN, STAFF_Q_EN, STEPS_EN, TEACHER_Q_EN, langOf } from './application-english';

const UPLOAD_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_PENDING_DRAFTS = 3000;
const MAX_SUBMISSIONS_PER_TASK = 10;
const MAX_TASK_TEXT = 8000;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;

export const STEPS = [
  { step: 1, title: 'بياناتك' },
  { step: 2, title: 'خبرتك ومؤهلاتك' },
  { step: 3, title: 'أسلوبك في التدريس' },
  { step: 4, title: 'وقت عملك' },
] as const;

/**
 * PD-92: the public side. No account: the form token, the limiter, the honeypot and the upload checks stand in for one.
 * What the applicant can ever read back is their own tracking page (an unguessable token) and nothing else.
 */
@Injectable()
export class TeacherApplicationPublicService {
  private readonly log = new Logger('TeacherApplicationPublic');

  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: LoginRateLimiter,
    private readonly mail: ApplicationMailer,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    // Management app: a new applicant -> that department's manager / the teachers' team. Optional: a hand-built service is unchanged.
    @Optional() private readonly applicantNotices?: ApplicantNotices,
  ) {}

  private limits() {
    return {
      image: { mimes: UPLOAD_LIMITS.image.mimes, maxBytes: UPLOAD_LIMITS.image.maxBytes },
      file: { mimes: UPLOAD_LIMITS.file.mimes, maxBytes: UPLOAD_LIMITS.file.maxBytes },
      video: { mimes: UPLOAD_LIMITS.video.mimes, maxBytes: UPLOAD_LIMITS.video.maxBytes },
      audio: { mimes: UPLOAD_LIMITS.audio.mimes, maxBytes: UPLOAD_LIMITS.audio.maxBytes },
      maxFilesPerQuestion: MAX_FILES_PER_QUESTION,
    };
  }

  private jobView(j: JobRow, lang: Lang = 'ar') {
    const en = lang === 'en';
    return {
      slug: j.slug,
      title: en ? (j.title_en?.trim() || JOB_EN[j.slug] || j.title_ar) : j.title_ar,
      department: j.department_key,
      departmentLabel: en ? (j.department_label_en?.trim() || DEPT_EN[j.department_key] || j.department_label) : j.department_label,
      level: j.level,
      open: j.is_open,
    };
  }

  /** GET /apply/jobs: the OPEN jobs, nothing else (a closed job is not listed anywhere). */
  async jobs(langRaw?: unknown) {
    const lang = langOf(langRaw);
    const org = await publicOrganizationId(this.prisma);
    const jobs = (await loadJobs(this.prisma, org)).filter((j) => j.is_open);
    return { jobs: jobs.map((j) => this.jobView(j, lang)) };
  }

  /**
   * GET /apply/form (teachers) and GET /apply/form?job=<slug> (staff hiring). A closed job answers `{ job: { open: false },
   * closedMessage }` and no questions; an unknown slug is a 404.
   */
  async form(jobSlug?: unknown, langRaw?: unknown, subjectRaw?: unknown) {
    const lang = langOf(langRaw);
    const en = lang === 'en';
    const org = await publicOrganizationId(this.prisma);
    let job: JobRow | null = null;
    if (typeof jobSlug === 'string' && jobSlug) {
      job = await loadJobBySlug(this.prisma, org, jobSlug);
      if (!job) throw notFound();
      if (!job.is_open) return { job: this.jobView(job, lang), closed: true, closedMessage: en ? CLOSED_EN : JOB_CLOSED_MESSAGE };
    }
    const subject = await this.subjectOf(org, job, subjectRaw);
    const subjects = await loadSubjects(this.prisma, org);
    const questions = (await loadQuestions(this.prisma, org, false, this.audiences(job, subject)))
      .filter((q) => !(subject && q.key === 'subject')); // PD-98: the link already chose the subject, so it is not asked
    return {
      formToken: issueApplyToken(),
      minFillMs: APPLY_MIN_FILL_MS,
      steps: en ? (job ? HIRING_STEPS : STEPS).map((s) => ({ step: s.step, title: (job ? HIRING_STEPS_EN : STEPS_EN)[s.step] ?? s.title })) : job ? HIRING_STEPS : STEPS,
      job: job ? this.jobView(job, lang) : null,
      subject: subject ? { value: subject, label: nameOf(subjects, subject, lang) } : null,
      closed: false,
      questions: questions.map((q) => ({
        id: q.id, key: q.key, step: q.step, kind: q.kind, ...this.questionText(q, lang, !!job), options: this.optionsFor(q, lang, subjects),
        required: q.required, locked: q.locked, condition: q.condition ?? null,
      })),
      limits: this.limits(),
    };
  }

  /** PD-98: `subject` names one of the five subject forms; it never goes with a staff job. */
  private async subjectOf(org: string, job: JobRow | null, raw: unknown): Promise<Subject | null> {
    const subject = await readSubject(this.prisma, org, raw);
    if (subject && job) throw validation('subject', 'مادة غير صحيحة');
    return subject;
  }

  private audiences(job: JobRow | null, subject: Subject | null): FormAudience[] {
    return job ? audiencesForJob(job) : subject ? [subjectAudience(subject)] : ['teacher'];
  }

  /** The wording of a question: the English staff typed, else the seeded English, else the Arabic (never blank). */
  private questionText(q: { key: string; labelAr: string; helpAr: string | null; labelEn?: string | null; helpEn?: string | null }, lang: Lang, staff: boolean) {
    if (lang !== 'en') return { label: q.labelAr, help: q.helpAr };
    const seed = (staff ? STAFF_Q_EN : TEACHER_Q_EN)[q.key];
    return { label: q.labelEn?.trim() || seed?.label || q.labelAr, help: q.helpEn?.trim() || (q.helpEn === null || q.helpEn === undefined ? seed?.help : undefined) || q.helpAr };
  }

  /** The choices of a question in the form's language. The subject choice always reads the subjects' current names (PD-99). */
  private optionsFor(q: { key: string; options: Array<{ value: string; label: string }> }, lang: Lang, subjects: readonly SubjectRow[]) {
    if (q.key === 'subject') return (q.options ?? []).map((o) => ({ ...o, label: nameOf(subjects, o.value, lang) }));
    if (lang !== 'en') return q.options;
    const map = OPTIONS_EN[q.key];
    return (q.options ?? []).map((o) => ({ ...o, label: map?.[o.value] ?? o.label }));
  }

  /** The job named by a request body, only when it is open. */
  private async openJob(org: string, slug: unknown): Promise<JobRow | null> {
    if (typeof slug !== 'string' || !slug) return null;
    const job = await loadJobBySlug(this.prisma, org, slug);
    if (!job) throw validation('job', 'وظيفة غير صحيحة');
    if (!job.is_open) throw conflict(JOB_CLOSED_MESSAGE, { closed: true });
    return job;
  }

  private requireToken(token: unknown): number {
    const at = readApplyToken(token);
    if (at === null) throw new CommError(CommErrorCode.VALIDATION, 'انتهت صلاحية الصفحة، حدّثها وحاول مرة أخرى', 400, { field: 'formToken', expired: true });
    return at;
  }

  /** POST /apply/uploads: a signed, size- and type-bound PUT for one file. */
  async mintUpload(body: Record<string, unknown>, ip: string | undefined) {
    this.requireToken(body.formToken);
    const nonce = String(body.formToken).split('.')[1] ?? '';
    await this.limiter.reserve(`apply-upload:${nonce}`, ip);
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : '';
    const byteSize = typeof body.byteSize === 'number' ? Math.floor(body.byteSize) : NaN;
    const questionKey = typeof body.questionKey === 'string' ? body.questionKey : '';
    const name = typeof body.fileName === 'string' ? body.fileName.replace(/[\u0000-\u001f\\/]/g, '').slice(0, 160) : null;
    const kind = uploadKindOf(mimeType);
    if (!kind) throw validation('mimeType', 'نوع الملف غير مدعوم. المسموح: صور وPDF وفيديو MP4 أو MOV أو WebM وملفات صوتية');
    if (!Number.isFinite(byteSize) || byteSize <= 0) throw validation('byteSize', 'حجم الملف غير صحيح');
    if (byteSize > UPLOAD_LIMITS[kind].maxBytes) throw validation('byteSize', `الملف أكبر من الحد المسموح (${Math.round(UPLOAD_LIMITS[kind].maxBytes / 1048576)} ميجابايت)`);
    const org = await publicOrganizationId(this.prisma);
    const job = await this.openJob(org, body.job);
    const subject = await this.subjectOf(org, job, body.subject);
    const questions = await loadQuestions(this.prisma, org, false, this.audiences(job, subject));
    const q = questions.find((x) => x.key === questionKey);
    if (!q || (q.kind !== 'files' && q.kind !== 'video' && q.kind !== 'audio')) throw validation('questionKey', 'سؤال غير صحيح');
    if (!UPLOADS_FOR[q.kind].includes(kind)) throw validation('mimeType', 'نوع الملف لا يناسب هذا السؤال');
    const [pending] = await this.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.teacher_application_file WHERE application_id IS NULL AND status = 'pending' AND upload_expires_at > now()`;
    if ((pending?.n ?? 0) > MAX_PENDING_DRAFTS) throw new CommError(CommErrorCode.VALIDATION, 'الخدمة مشغولة الآن، حاول بعد قليل', 429);
    const grant = await this.storage.authorizeUpload({ prefix: 'teacher-applications/drafts', mimeType, byteSize });
    const id = randomUUID();
    const expires = new Date(Date.now() + UPLOAD_TTL_MS);
    await this.prisma.$executeRaw`
      INSERT INTO chat.teacher_application_file (id, organization_id, question_key, kind, object_key, mime_type, byte_size, original_name, upload_expires_at)
      VALUES (${id}::uuid, ${org}::uuid, ${questionKey}, ${kind}, ${grant.objectKey}, ${mimeType}, ${byteSize}, ${name}, ${expires})`;
    return { uploadId: id, uploadUrl: grant.uploadUrl, method: grant.method, headers: grant.headers, expiresAt: grant.expiresAt };
  }

  /** POST /apply/uploads/:id/complete: looks at the stored bytes themselves, not at what the browser declared. */
  async completeUpload(uploadId: string, body: Record<string, unknown>) {
    this.requireToken(body.formToken);
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw notFound();
    const [row] = await this.prisma.$queryRaw<Array<{ object_key: string; kind: 'image' | 'file' | 'video' | 'audio'; byte_size: number; status: string; expired: boolean }>>`
      SELECT object_key, kind, byte_size::float8 AS byte_size, status, (upload_expires_at < now()) AS expired
        FROM chat.teacher_application_file WHERE id = ${uploadId}::uuid AND application_id IS NULL`;
    if (!row || row.expired) throw notFound();
    if (row.status === 'ready') return { ok: true };
    const head = await this.storage.readHead(row.object_key, 32);
    const bad = !head || head.byteSize !== Number(row.byte_size) || !sniffMatches(row.kind, head.head);
    if (bad) {
      if (head) await this.storage.delete(row.object_key).catch(() => undefined);
      await this.prisma.$executeRaw`DELETE FROM chat.teacher_application_file WHERE id = ${uploadId}::uuid AND application_id IS NULL`;
      throw validation('file', head ? 'الملف ليس من النوع الذي اخترته' : 'لم يكتمل رفع الملف، أعد المحاولة');
    }
    await this.prisma.$executeRaw`UPDATE chat.teacher_application_file SET status = 'ready' WHERE id = ${uploadId}::uuid`;
    return { ok: true };
  }

  /** DELETE /apply/uploads/:id: the applicant removes a file they added before submitting. */
  async removeUpload(uploadId: string, formToken: unknown) {
    this.requireToken(formToken);
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) return { ok: true };
    const [row] = await this.prisma.$queryRaw<Array<{ object_key: string }>>`
      DELETE FROM chat.teacher_application_file WHERE id = ${uploadId}::uuid AND application_id IS NULL RETURNING object_key`;
    if (row) await this.storage.delete(row.object_key).catch(() => undefined);
    return { ok: true };
  }

  /** POST /apply */
  async submit(body: Record<string, unknown>, ip: string | undefined) {
    const issuedAt = this.requireToken(body.formToken);
    // The honeypot: a person never fills the hidden field. A robot gets the same friendly answer and nothing is stored.
    if (typeof body.website === 'string' && body.website.trim() !== '') {
      return { ok: true, trackingToken: newTrackingToken(), trackingPath: null };
    }
    if (Date.now() - issuedAt < APPLY_MIN_FILL_MS) throw new CommError(CommErrorCode.VALIDATION, 'أرسلت الطلب بسرعة كبيرة، حاول مرة أخرى', 429);
    const answers = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers) ? (body.answers as Record<string, unknown>) : {};
    const emailForLimit = typeof answers.email === 'string' ? answers.email : '';
    await this.limiter.reserve(`apply-submit:${emailForLimit.trim().toLowerCase()}`, ip);

    const org = await publicOrganizationId(this.prisma);
    await ensureDefaults(this.prisma, org);
    const job = await this.openJob(org, body.job);
    const circle = job ? 'hiring' : 'teacher';
    const subject = await this.subjectOf(org, job, body.subject);
    const subjects = await loadSubjects(this.prisma, org);
    const questions = await loadQuestions(this.prisma, org, false, this.audiences(job, subject));
    // PD-98: on a subject's own link the subject is the link's, whatever the body says.
    if (subject) answers.subject = subject;
    const wanted = new Set<string>();
    for (const q of questions) {
      const v = answers[q.key] as { uploadIds?: unknown } | undefined;
      if ((q.kind === 'files' || q.kind === 'video' || q.kind === 'audio') && v && Array.isArray(v.uploadIds)) v.uploadIds.forEach((x) => wanted.add(String(x)));
    }
    const ids = [...wanted].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const rows = ids.length
      ? await this.prisma.$queryRaw<Array<{ id: string; kind: UploadRef['kind']; original_name: string | null; mime_type: string; byte_size: number }>>`
          SELECT id::text AS id, kind, original_name, mime_type, byte_size::float8 AS byte_size FROM chat.teacher_application_file
           WHERE id = ANY(${ids}::uuid[]) AND application_id IS NULL AND status = 'ready'`
      : [];
    const uploads = new Map<string, UploadRef>(rows.map((r) => [r.id, { id: r.id, kind: r.kind, originalName: r.original_name, mimeType: r.mime_type, byteSize: Number(r.byte_size) }]));

    let built;
    try {
      built = buildAnswers(questions, answers, uploads, circle, subjects.map((x) => x.key));
    } catch (e) {
      if (e instanceof AnswerError) {
        throw new CommError(CommErrorCode.VALIDATION, e.message, 400, { field: e.field, fields: (e as unknown as { all?: unknown }).all });
      }
      throw e;
    }

    const token = newTrackingToken();
    const texts = await loadTexts(this.prisma, org);
    const message = renderStageMessage({ stage: 'received', name: built.core.name, texts, prefix: job ? HIRE_PREFIX : '', jobTitle: job?.title_ar ?? null });
    const applicationId = randomUUID();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO chat.teacher_application (id, organization_id, token, name, email, whatsapp, subject, country, experience_years, has_video, answers, submit_ip_hash, circle, job_id, teaching_audience)
          VALUES (${applicationId}::uuid, ${org}::uuid, ${token}, ${built.core.name}, ${built.core.email}, ${built.core.whatsapp}, ${built.core.subject},
                  ${built.core.country}, ${built.core.experienceYears},
                  ${built.stored.some((a) => a.kind === 'video')}, ${JSON.stringify(built.stored)}::jsonb, ${hashIp(ip)}, ${circle}, ${job ? job.id : null}::uuid, ${built.core.audience})`;
        if (built.usedUploadIds.length) {
          const n = await tx.$executeRaw`
            UPDATE chat.teacher_application_file f SET application_id = ${applicationId}::uuid
             WHERE f.id = ANY(${built.usedUploadIds}::uuid[]) AND f.application_id IS NULL`;
          if (n !== built.usedUploadIds.length) throw conflict('الملفات لم تعد متاحة، أعد رفعها');
        }
        await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, to_stage, body) VALUES (${applicationId}::uuid, 'submitted', 'received', 'تقديم الطلب')`;
        if (message.trim()) await tx.$executeRaw`INSERT INTO chat.teacher_application_message (application_id, stage, body) VALUES (${applicationId}::uuid, 'received', ${message})`;
      });
    } catch (e) {
      const code = (e as { code?: string; meta?: { code?: string } })?.meta?.code ?? (e as { code?: string })?.code;
      if (String((e as Error).message).includes('teacher_application_open_email_uq') || code === '23505') {
        throw conflict('يوجد طلب مفتوح بهذا البريد الإلكتروني بالفعل. راجع بريدك لتجد رابط متابعة الطلب.');
      }
      throw e;
    }

    // The people who handle it are told once, after the commit (never the applicant's name or answers).
    if (this.applicantNotices) void this.applicantNotices.arrived(applicationId);

    // The e-mail with the tracking link: after the commit, best effort (the page itself always works).
    const url = trackingUrl(token);
    void this.mail
      .send(built.core.email, 'جَوِّد | وصلنا طلبك', outgoingText({ message, stage: 'received', subject: built.core.subject, audience: built.core.audience, texts, trackingUrl: url }), `${applicationId}:received`)
      .then((sent) =>
        this.prisma.$executeRaw`UPDATE chat.teacher_application_message SET emailed_at = CASE WHEN ${sent} THEN now() END, email_failed = ${!sent}
                                WHERE application_id = ${applicationId}::uuid AND stage = 'received'`,
      )
      .catch((e) => this.log.warn(`received e-mail bookkeeping failed: ${(e as Error).name}`));
    return { ok: true, trackingToken: token, trackingPath: `/apply/status/${token}` };
  }

  /**
   * GET /apply/status/:token. Only this application's own, applicant-safe fields: never the internal reason, the notes,
   * the history's actors, the department manager's opinion, the training rating, other applicants, or the teacher account.
   */
  async status(token: string, langRaw?: unknown) {
    const lang = langOf(langRaw);
    if (!TOKEN_RE.test(token)) throw notFound();
    const a = await this.loadByToken(token);
    const [m] = await this.prisma.$queryRaw<Array<{ body: string; created_at: Date; stage: string }>>`
      SELECT body, created_at, stage FROM chat.teacher_application_message WHERE application_id = ${a.id}::uuid AND stage = ${a.stage}
       ORDER BY created_at DESC LIMIT 1`;
    const history = await this.prisma.$queryRaw<Array<{ to_stage: string; created_at: Date }>>`
      SELECT to_stage, created_at FROM chat.teacher_application_event
       WHERE application_id = ${a.id}::uuid AND kind IN ('submitted', 'stage') ORDER BY created_at ASC`;
    const texts = await loadTexts(this.prisma, a.organization_id);
    const reached = new Map<string, Date>();
    for (const h of history) if (!reached.has(h.to_stage)) reached.set(h.to_stage, h.created_at);
    const hiring = a.circle === 'hiring';
    const labels: Record<string, string> = lang === 'en' ? { ...(hiring ? HIRING_STAGE_LABEL_AR : STAGE_LABEL_AR), ...STAGE_EN } : hiring ? HIRING_STAGE_LABEL_AR : STAGE_LABEL_AR;
    const rejected = a.stage === 'rejected';
    const track = trackFor(a.circle, a.level, reached.has('management_meeting') || a.stage === 'management_meeting' || a.rejected_from_stage === 'management_meeting',
      reached.has('second_interview') || a.stage === 'second_interview' || a.rejected_from_stage === 'second_interview');
    const at = rejected ? ((a.rejected_from_stage as Stage) ?? 'received') : a.stage;
    // A stage that is skipped (no second interview, no training) is "done" once a later one is reached; the index decides.
    const currentIndex = Math.max(0, track.indexOf(at));
    const showInterview = a.stage === 'first_interview' || a.stage === 'second_interview';
    return {
      kind: a.circle,
      name: a.name,
      subject: a.subject,
      subjectName: a.subject ? nameOf(await loadSubjects(this.prisma, a.organization_id), a.subject, lang) : null,
      teachingAudience: a.teaching_audience,
      jobTitle: lang === 'en' ? (a.job_title_en?.trim() || (a.job_slug ? JOB_EN[a.job_slug] : undefined) || a.job_title) : a.job_title,
      submittedAt: a.created_at.toISOString(),
      stage: a.stage,
      stageLabel: labels[a.stage],
      rejected,
      stages: track.map((s, i) => ({
        key: s,
        label: labels[s],
        state: rejected ? (i <= currentIndex ? 'done' : 'upcoming') : i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'upcoming',
        reachedAt: reached.get(s)?.toISOString() ?? null,
      })),
      message: m ? { body: m.body, at: m.created_at.toISOString() } : null,
      interview: showInterview && a.interview_at && a.interview_time_zone
        ? { at: a.interview_at.toISOString(), timeZone: a.interview_time_zone, meetingLink: a.meeting_link }
        : null,
      trialInstructions: !hiring && a.subject && a.stage === 'first_interview' ? trialInstructions(texts, a.subject, a.teaching_audience) : null,
      tasks: hiring ? await this.tasksView(a.id, !rejected && a.stage !== 'contract') : [],
      limits: hiring ? this.limits() : null,
      // The applicant's own reason (written for them), never the management-only one.
      visibleReason: rejected ? a.visible_reason : null,
    };
  }

  private async loadByToken(token: string) {
    const [a] = await this.prisma.$queryRaw<Array<{
      id: string; organization_id: string; name: string; subject: Subject | null; stage: Stage; stage_entered_at: Date; created_at: Date;
      interview_at: Date | null; interview_time_zone: string | null; meeting_link: string | null; visible_reason: string | null; rejected_from_stage: string | null;
      circle: 'teacher' | 'hiring'; teaching_audience: TeachingAudience | null; level: HiringLevel | null; job_title: string | null; job_title_en: string | null; job_slug: string | null;
    }>>`
      SELECT a.id::text AS id, a.organization_id::text AS organization_id, a.name, a.subject, a.stage, a.stage_entered_at, a.created_at, a.interview_at,
             a.interview_time_zone, a.meeting_link, a.visible_reason, a.rejected_from_stage, a.circle, a.teaching_audience, j.level AS level, j.title_ar AS job_title, j.title_en AS job_title_en, j.slug AS job_slug
        FROM chat.teacher_application a LEFT JOIN chat.hiring_job j ON j.id = a.job_id WHERE a.token = ${token}`;
    if (!a) throw notFound();
    return a;
  }

  /** The practical tasks this applicant was sent, with their own answers (never anybody else's). */
  private async tasksView(applicationId: string, canSubmit: boolean) {
    const tasks = await this.prisma.$queryRaw<Array<{ id: string; body: string; due_at: Date; created_at: Date }>>`
      SELECT id::text AS id, body, due_at, created_at FROM chat.hiring_application_task WHERE application_id = ${applicationId}::uuid ORDER BY created_at, id`;
    if (!tasks.length) return [];
    const subs = await this.prisma.$queryRaw<Array<{ id: string; application_task_id: string; body: string | null; links: unknown; file_ids: unknown; late: boolean; created_at: Date }>>`
      SELECT id::text AS id, application_task_id::text AS application_task_id, body, links, file_ids, late, created_at
        FROM chat.hiring_task_submission WHERE application_id = ${applicationId}::uuid ORDER BY created_at, id`;
    const files = await this.prisma.$queryRaw<Array<{ id: string; kind: string; original_name: string | null; mime_type: string; byte_size: number }>>`
      SELECT id::text AS id, kind, original_name, mime_type, byte_size::float8 AS byte_size FROM chat.teacher_application_file
       WHERE application_id = ${applicationId}::uuid AND status = 'ready' AND question_key LIKE 'task:%'`;
    const byId = new Map(files.map((f) => [f.id, f]));
    const now = Date.now();
    return tasks.map((t) => ({
      id: t.id,
      body: t.body,
      dueAt: t.due_at.toISOString(),
      overdue: t.due_at.getTime() < now,
      canSubmit,
      submissions: subs
        .filter((x) => x.application_task_id === t.id)
        .map((x) => ({
          id: x.id,
          text: x.body,
          links: (x.links as string[]) ?? [],
          files: ((x.file_ids as string[]) ?? []).map((id) => byId.get(id)).filter((f): f is NonNullable<typeof f> => !!f)
            .map((f) => ({ id: f.id, kind: f.kind, name: f.original_name, mimeType: f.mime_type, byteSize: Number(f.byte_size) })),
          late: x.late,
          at: x.created_at.toISOString(),
        })),
    }));
  }

  /** The application behind a tracking link, only when it is a hiring one that was sent a task and is still open. */
  private async taskApplication(token: string) {
    if (!TOKEN_RE.test(token)) throw notFound();
    const a = await this.loadByToken(token);
    if (a.circle !== 'hiring') throw notFound();
    if (a.stage === 'rejected' || a.stage === 'contract') throw conflict('لا يمكن إرسال إجابة على هذه المرحلة');
    return a;
  }

  /** POST /apply/status/:token/uploads: a signed PUT for a file that answers a practical task (voice, document, image, video). */
  async mintTaskUpload(token: string, body: Record<string, unknown>, ip: string | undefined) {
    const a = await this.taskApplication(token);
    await this.limiter.reserve(`apply-task-upload:${token.slice(0, 16)}`, ip);
    const [has] = await this.prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.hiring_application_task WHERE application_id = ${a.id}::uuid`;
    if (!has?.n) throw conflict('لا توجد مهمة لهذا الطلب');
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : '';
    const byteSize = typeof body.byteSize === 'number' ? Math.floor(body.byteSize) : NaN;
    const name = typeof body.fileName === 'string' ? body.fileName.replace(/[\u0000-\u001f\\/]/g, '').slice(0, 160) : null;
    const kind = uploadKindOf(mimeType);
    if (!kind) throw validation('mimeType', 'نوع الملف غير مدعوم. المسموح: صور وPDF وفيديو وملفات صوتية');
    if (!Number.isFinite(byteSize) || byteSize <= 0) throw validation('byteSize', 'حجم الملف غير صحيح');
    if (byteSize > UPLOAD_LIMITS[kind].maxBytes) throw validation('byteSize', `الملف أكبر من الحد المسموح (${Math.round(UPLOAD_LIMITS[kind].maxBytes / 1048576)} ميجابايت)`);
    const [pending] = await this.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.teacher_application_file WHERE application_id = ${a.id}::uuid AND question_key = 'task' AND status = 'pending' AND upload_expires_at > now()`;
    if ((pending?.n ?? 0) >= 20) throw new CommError(CommErrorCode.VALIDATION, 'كثير من الملفات قيد الرفع، حاول بعد قليل', 429);
    const grant = await this.storage.authorizeUpload({ prefix: `teacher-applications/${a.id}`, mimeType, byteSize });
    const id = randomUUID();
    const expires = new Date(Date.now() + UPLOAD_TTL_MS);
    await this.prisma.$executeRaw`
      INSERT INTO chat.teacher_application_file (id, organization_id, application_id, question_key, kind, object_key, mime_type, byte_size, original_name, upload_expires_at)
      VALUES (${id}::uuid, ${a.organization_id}::uuid, ${a.id}::uuid, 'task', ${kind}, ${grant.objectKey}, ${mimeType}, ${byteSize}, ${name}, ${expires})`;
    return { uploadId: id, uploadUrl: grant.uploadUrl, method: grant.method, headers: grant.headers, expiresAt: grant.expiresAt };
  }

  /** POST /apply/status/:token/uploads/:id/complete: looks at the stored bytes themselves. */
  async completeTaskUpload(token: string, uploadId: string) {
    const a = await this.taskApplication(token);
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw notFound();
    const [row] = await this.prisma.$queryRaw<Array<{ object_key: string; kind: 'image' | 'file' | 'video' | 'audio'; byte_size: number; status: string; expired: boolean }>>`
      SELECT object_key, kind, byte_size::float8 AS byte_size, status, (upload_expires_at < now()) AS expired
        FROM chat.teacher_application_file WHERE id = ${uploadId}::uuid AND application_id = ${a.id}::uuid AND question_key = 'task'`;
    if (!row || row.expired) throw notFound();
    if (row.status === 'ready') return { ok: true };
    const head = await this.storage.readHead(row.object_key, 32);
    const bad = !head || head.byteSize !== Number(row.byte_size) || !sniffMatches(row.kind, head.head);
    if (bad) {
      if (head) await this.storage.delete(row.object_key).catch(() => undefined);
      await this.prisma.$executeRaw`DELETE FROM chat.teacher_application_file WHERE id = ${uploadId}::uuid AND application_id = ${a.id}::uuid`;
      throw validation('file', head ? 'الملف ليس من النوع الذي اخترته' : 'لم يكتمل رفع الملف، أعد المحاولة');
    }
    await this.prisma.$executeRaw`UPDATE chat.teacher_application_file SET status = 'ready' WHERE id = ${uploadId}::uuid`;
    return { ok: true };
  }

  /** POST /apply/status/:token/tasks/:taskId/submissions { text?, links?, uploadIds? }: text, voice, files or links; at least one. */
  async submitTask(token: string, taskId: string, body: Record<string, unknown>, ip: string | undefined) {
    const a = await this.taskApplication(token);
    await this.limiter.reserve(`apply-task-submit:${token.slice(0, 16)}`, ip);
    if (!/^[0-9a-f-]{36}$/i.test(taskId)) throw notFound();
    const [task] = await this.prisma.$queryRaw<Array<{ id: string; due_at: Date }>>`
      SELECT id::text AS id, due_at FROM chat.hiring_application_task WHERE id = ${taskId}::uuid AND application_id = ${a.id}::uuid`;
    if (!task) throw notFound();
    const text = typeof body.text === 'string' ? body.text.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '') : '';
    if (text.length > MAX_TASK_TEXT) throw validation('text', 'الإجابة أطول من المسموح');
    const links = (Array.isArray(body.links) ? body.links : []).map((l) => {
      let u: URL;
      try { u = new URL(String(l).trim()); } catch { throw validation('links', 'الرابط غير صحيح'); }
      if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.toString().length > 500) throw validation('links', 'الرابط غير صحيح');
      return u.toString();
    });
    if (links.length > MAX_LINKS_PER_QUESTION) throw validation('links', 'عدد الروابط أكبر من المسموح');
    const ids = [...new Set((Array.isArray(body.uploadIds) ? body.uploadIds : []).map(String))].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    if (ids.length > MAX_FILES_PER_QUESTION) throw validation('uploadIds', 'عدد الملفات أكبر من المسموح');
    if (!text && !links.length && !ids.length) throw validation('text', 'اكتب إجابتك أو أرفق ملفًا أو رابطًا');
    const [count] = await this.prisma.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM chat.hiring_task_submission WHERE application_task_id = ${task.id}::uuid`;
    if ((count?.n ?? 0) >= MAX_SUBMISSIONS_PER_TASK) throw conflict('وصلت إلى الحد الأقصى من الإجابات لهذه المهمة');
    const late = task.due_at.getTime() < Date.now();
    await this.prisma.$transaction(async (tx) => {
      if (ids.length) {
        const n = await tx.$executeRaw`
          UPDATE chat.teacher_application_file SET question_key = ${`task:${task.id}`}
           WHERE id = ANY(${ids}::uuid[]) AND application_id = ${a.id}::uuid AND status = 'ready' AND question_key = 'task'`;
        if (n !== ids.length) throw conflict('الملفات لم تعد متاحة، أعد رفعها');
      }
      await tx.$executeRaw`
        INSERT INTO chat.hiring_task_submission (application_id, application_task_id, body, links, file_ids, late)
        VALUES (${a.id}::uuid, ${task.id}::uuid, ${text || null}, ${JSON.stringify(links)}::jsonb, ${JSON.stringify(ids)}::jsonb, ${late})`;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, body) VALUES (${a.id}::uuid, 'task_submitted', ${late ? 'تسليم المهمة بعد الموعد' : 'تسليم المهمة'})`;
    });
    return this.status(token);
  }
}

export { STAGES, formatInterview };
