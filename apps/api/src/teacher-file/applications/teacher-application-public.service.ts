import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../platform/prisma.service';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../../communication/attachments/object-storage';
import { LoginRateLimiter } from '../../platform/auth/login-rate-limit';
import { CommError, CommErrorCode } from '../../platform/errors';
import { issueApplyToken, readApplyToken, APPLY_MIN_FILL_MS } from './application-form-token';
import {
  AnswerError, buildAnswers, sniffMatches, uploadKindOf, UPLOAD_LIMITS, MAX_FILES_PER_QUESTION,
  type UploadRef,
} from './application-answers';
import { STAGES, STAGE_LABEL_AR, TRACK, SUBJECTS, type Stage, type Subject } from './application-stages';
import { outgoingText, renderStageMessage, trialInstructions } from './application-messages';
import { ApplicationMailer } from './application-mail';
import { conflict, ensureDefaults, hashIp, loadQuestions, loadTexts, newTrackingToken, notFound, publicOrganizationId, trackingUrl, validation } from './application-common';

const UPLOAD_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_PENDING_DRAFTS = 3000;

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
  ) {}

  async form() {
    const org = await publicOrganizationId(this.prisma);
    const questions = await loadQuestions(this.prisma, org);
    return {
      formToken: issueApplyToken(),
      minFillMs: APPLY_MIN_FILL_MS,
      steps: STEPS,
      questions: questions.map((q) => ({
        id: q.id, key: q.key, step: q.step, kind: q.kind, label: q.labelAr, help: q.helpAr, options: q.options,
        required: q.required, locked: q.locked,
      })),
      limits: {
        image: { mimes: UPLOAD_LIMITS.image.mimes, maxBytes: UPLOAD_LIMITS.image.maxBytes },
        file: { mimes: UPLOAD_LIMITS.file.mimes, maxBytes: UPLOAD_LIMITS.file.maxBytes },
        video: { mimes: UPLOAD_LIMITS.video.mimes, maxBytes: UPLOAD_LIMITS.video.maxBytes },
        maxFilesPerQuestion: MAX_FILES_PER_QUESTION,
      },
    };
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
    if (!kind) throw validation('mimeType', 'نوع الملف غير مدعوم. المسموح: صور وPDF وفيديو MP4 أو MOV أو WebM');
    if (!Number.isFinite(byteSize) || byteSize <= 0) throw validation('byteSize', 'حجم الملف غير صحيح');
    if (byteSize > UPLOAD_LIMITS[kind].maxBytes) throw validation('byteSize', `الملف أكبر من الحد المسموح (${Math.round(UPLOAD_LIMITS[kind].maxBytes / 1048576)} ميجابايت)`);
    const org = await publicOrganizationId(this.prisma);
    const questions = await loadQuestions(this.prisma, org);
    const q = questions.find((x) => x.key === questionKey);
    if (!q || (q.kind !== 'files' && q.kind !== 'video')) throw validation('questionKey', 'سؤال غير صحيح');
    if ((q.kind === 'video') !== (kind === 'video')) throw validation('mimeType', 'نوع الملف لا يناسب هذا السؤال');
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
    const [row] = await this.prisma.$queryRaw<Array<{ object_key: string; kind: 'image' | 'file' | 'video'; byte_size: number; status: string; expired: boolean }>>`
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
    const questions = await loadQuestions(this.prisma, org);
    const wanted = new Set<string>();
    for (const q of questions) {
      const v = answers[q.key] as { uploadIds?: unknown } | undefined;
      if ((q.kind === 'files' || q.kind === 'video') && v && Array.isArray(v.uploadIds)) v.uploadIds.forEach((x) => wanted.add(String(x)));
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
      built = buildAnswers(questions, answers, uploads);
    } catch (e) {
      if (e instanceof AnswerError) {
        throw new CommError(CommErrorCode.VALIDATION, e.message, 400, { field: e.field, fields: (e as unknown as { all?: unknown }).all });
      }
      throw e;
    }

    const token = newTrackingToken();
    const texts = await loadTexts(this.prisma, org);
    const message = renderStageMessage({ stage: 'received', name: built.core.name, texts });
    const applicationId = randomUUID();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO chat.teacher_application (id, organization_id, token, name, email, whatsapp, subject, country, experience_years, has_video, answers, submit_ip_hash)
          VALUES (${applicationId}::uuid, ${org}::uuid, ${token}, ${built.core.name}, ${built.core.email}, ${built.core.whatsapp}, ${built.core.subject},
                  ${built.core.country}, ${built.core.experienceYears},
                  ${built.stored.some((a) => a.kind === 'video')}, ${JSON.stringify(built.stored)}::jsonb, ${hashIp(ip)})`;
        if (built.usedUploadIds.length) {
          const n = await tx.$executeRaw`
            UPDATE chat.teacher_application_file f SET application_id = ${applicationId}::uuid
             WHERE f.id = ANY(${built.usedUploadIds}::uuid[]) AND f.application_id IS NULL`;
          if (n !== built.usedUploadIds.length) throw conflict('الملفات لم تعد متاحة، أعد رفعها');
        }
        await tx.$executeRaw`INSERT INTO chat.teacher_application_event (application_id, kind, to_stage, body) VALUES (${applicationId}::uuid, 'submitted', 'received', 'تقديم الطلب')`;
        await tx.$executeRaw`INSERT INTO chat.teacher_application_message (application_id, stage, body) VALUES (${applicationId}::uuid, 'received', ${message})`;
      });
    } catch (e) {
      const code = (e as { code?: string; meta?: { code?: string } })?.meta?.code ?? (e as { code?: string })?.code;
      if (String((e as Error).message).includes('teacher_application_open_email_uq') || code === '23505') {
        throw conflict('يوجد طلب مفتوح بهذا البريد الإلكتروني بالفعل. راجع بريدك لتجد رابط متابعة الطلب.');
      }
      throw e;
    }

    // The e-mail with the tracking link: after the commit, best effort (the page itself always works).
    const url = trackingUrl(token);
    void this.mail
      .send(built.core.email, 'جَوِّد | وصلنا طلبك', outgoingText({ message, stage: 'received', subject: built.core.subject, texts, trackingUrl: url }), `${applicationId}:received`)
      .then((sent) =>
        this.prisma.$executeRaw`UPDATE chat.teacher_application_message SET emailed_at = CASE WHEN ${sent} THEN now() END, email_failed = ${!sent}
                                WHERE application_id = ${applicationId}::uuid AND stage = 'received'`,
      )
      .catch((e) => this.log.warn(`received e-mail bookkeeping failed: ${(e as Error).name}`));
    return { ok: true, trackingToken: token, trackingPath: `/apply/status/${token}` };
  }

  /**
   * GET /apply/status/:token. Only this application's own, applicant-safe fields: never the internal reason, the notes,
   * the history's actors, other applicants, or the teacher account.
   */
  async status(token: string) {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound();
    const [a] = await this.prisma.$queryRaw<Array<{
      id: string; organization_id: string; name: string; subject: Subject; stage: Stage; stage_entered_at: Date; created_at: Date;
      interview_at: Date | null; interview_time_zone: string | null; meeting_link: string | null; visible_reason: string | null; rejected_from_stage: string | null;
    }>>`
      SELECT id::text AS id, organization_id::text AS organization_id, name, subject, stage, stage_entered_at, created_at, interview_at, interview_time_zone,
             meeting_link, visible_reason, rejected_from_stage
        FROM chat.teacher_application WHERE token = ${token}`;
    if (!a) throw notFound();
    const [m] = await this.prisma.$queryRaw<Array<{ body: string; created_at: Date; stage: string }>>`
      SELECT body, created_at, stage FROM chat.teacher_application_message WHERE application_id = ${a.id}::uuid AND stage = ${a.stage}
       ORDER BY created_at DESC LIMIT 1`;
    const history = await this.prisma.$queryRaw<Array<{ to_stage: string; created_at: Date }>>`
      SELECT to_stage, created_at FROM chat.teacher_application_event
       WHERE application_id = ${a.id}::uuid AND kind IN ('submitted', 'stage') ORDER BY created_at ASC`;
    const texts = await loadTexts(this.prisma, a.organization_id);
    const reached = new Map<string, Date>();
    for (const h of history) if (!reached.has(h.to_stage)) reached.set(h.to_stage, h.created_at);
    const rejected = a.stage === 'rejected';
    const currentIndex = rejected ? TRACK.indexOf((a.rejected_from_stage as Stage) ?? 'received') : TRACK.indexOf(a.stage);
    const showInterview = a.stage === 'first_interview' || a.stage === 'second_interview';
    return {
      name: a.name,
      subject: a.subject,
      submittedAt: a.created_at.toISOString(),
      stage: a.stage,
      stageLabel: STAGE_LABEL_AR[a.stage],
      rejected,
      stages: TRACK.map((s, i) => ({
        key: s,
        label: STAGE_LABEL_AR[s],
        state: rejected ? (i <= currentIndex ? 'done' : 'upcoming') : i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'upcoming',
        reachedAt: reached.get(s)?.toISOString() ?? null,
      })),
      message: m ? { body: m.body, at: m.created_at.toISOString() } : null,
      interview: showInterview && a.interview_at && a.interview_time_zone
        ? { at: a.interview_at.toISOString(), timeZone: a.interview_time_zone, meetingLink: a.meeting_link }
        : null,
      trialInstructions: a.stage === 'first_interview' ? trialInstructions(texts, a.subject) : null,
      // The applicant's own reason (written for them), never the management-only one.
      visibleReason: rejected ? a.visible_reason : null,
    };
  }
}

export { STAGES, SUBJECTS };
