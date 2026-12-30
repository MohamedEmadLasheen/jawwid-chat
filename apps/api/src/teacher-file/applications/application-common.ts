import { createHash, randomBytes } from 'node:crypto';
import { CommError, CommErrorCode } from '../../platform/errors';
import { PrismaService } from '../../platform/prisma.service';
import type { QuestionCondition, QuestionKind, QuestionRow } from './application-answers';
import type { Texts } from './application-messages';
import type { Audience } from './hiring-catalog';
import { SUBJECTS, type Subject } from './application-stages';
import { HIRING_RENAMES_V3, HIRING_DEPARTMENTS, HIRING_JOBS, HIRING_QUESTIONS, HIRING_TASK_SEEDS, HIRING_TEXT_SEEDS, SEED_MARKER_KEY, taskBody } from './hiring-catalog';

/** PD-92 shared helpers: the organization, the form rows, the saved texts, the tracking token. */

export function newTrackingToken(): string {
  return randomBytes(24).toString('base64url');
}
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
export function hashIp(ip: string | undefined): string | null {
  return ip ? createHash('sha256').update(`apply-ip:${ip}`).digest('hex').slice(0, 24) : null;
}

export function validation(field: string, message: string): CommError {
  return new CommError(CommErrorCode.VALIDATION, message, 400, { field });
}
export function notFound(): CommError {
  return new CommError(CommErrorCode.TEACHER_APPLICATION_NOT_FOUND, 'application not found', 404);
}
export function conflict(message: string, detail?: Record<string, unknown>): CommError {
  return new CommError(CommErrorCode.TEACHER_APPLICATION_CONFLICT, message, 409, detail);
}
export function denied(message = 'teacher applications are for the Teachers department and the super admin'): CommError {
  return new CommError(CommErrorCode.TEACHER_APPLICATION_DENIED, message, 403);
}

/** The base URL of the public application pages (no trailing slash), or null when none is configured. */
export function applyBaseUrl(): string | null {
  const fromEnv = (process.env.APPLY_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  const env = (process.env.APP_ENV ?? '').trim();
  return env === 'local' || env === 'test' || env === 'ci' ? 'http://localhost:5174' : null;
}
export function trackingUrl(token: string): string | null {
  const base = applyBaseUrl();
  return base ? `${base}/apply/status/${token}` : null;
}

/**
 * Chat is one organization today; the public page belongs to it (chat.default_organization_id()). `APPLY_ORGANIZATION_ID`
 * names another one (a tenant, or a test).
 */
export async function publicOrganizationId(prisma: PrismaService): Promise<string> {
  const named = (process.env.APPLY_ORGANIZATION_ID ?? '').trim();
  const rows = named
    ? await prisma.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM chat.organization WHERE id = ${named}::uuid`
    : await prisma.$queryRaw<Array<{ id: string }>>`SELECT o.id::text AS id FROM chat.organization o WHERE o.id = chat.default_organization_id()`;
  if (!rows[0]) throw new CommError(CommErrorCode.TEACHER_APPLICATION_NOT_FOUND, 'no organization', 404);
  return rows[0].id;
}

export async function ensureDefaults(prisma: PrismaService, org: string): Promise<void> {
  const [row] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.teacher_application_question WHERE organization_id = ${org}::uuid AND audience = 'teacher'`;
  if ((row?.n ?? 0) === 0) await prisma.$executeRaw`SELECT chat.seed_teacher_application_defaults(${org}::uuid)`;
}

interface QRaw {
  id: string; key: string; step: number; kind: QuestionKind; label_ar: string; help_ar: string | null; label_en: string | null; help_en: string | null;
  options: Array<{ value: string; label: string }>; required: boolean; locked: boolean; sort_order: number; archived: boolean;
  audience: Audience; condition: QuestionCondition | null;
}
const toRow = (r: QRaw): QuestionRow => ({
  id: r.id, key: r.key, step: r.step, kind: r.kind, labelAr: r.label_ar, helpAr: r.help_ar, labelEn: r.label_en, helpEn: r.help_en,
  options: r.options ?? [], required: r.required, locked: r.locked, sortOrder: r.sort_order, condition: r.condition ?? null,
});

export type SubjectAudience = `teacher_${Subject}`;
export type FormAudience = 'teacher' | 'staff' | 'marketing' | 'manager' | SubjectAudience;

/** PD-98: each teaching subject has its own form rows (audience `teacher_<subject>`), copied from the general teachers' form. */
export const subjectAudience = (s: Subject): SubjectAudience => `teacher_${s}`;
export const SUBJECT_AUDIENCES: readonly SubjectAudience[] = SUBJECTS.map(subjectAudience);
export const isSubjectAudience = (a: string): a is SubjectAudience => (SUBJECT_AUDIENCES as readonly string[]).includes(a);
/** A request's subject, or null when none was given; a value that is not one of the five is a validation error. */
export function readSubject(raw: unknown): Subject | null {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'string' && (SUBJECTS as readonly string[]).includes(raw)) return raw as Subject;
  throw validation('subject', 'مادة غير صحيحة');
}

/** PD-95: the audiences whose questions make up a job's form: everyone's, marketing's samples, a manager's extra questions. */
export function audiencesForJob(job: { department_key: string; level: 'employee' | 'manager' }): FormAudience[] {
  const out: FormAudience[] = ['staff'];
  if (job.level === 'manager') out.push('manager');
  else if (job.department_key === 'marketing') out.push('marketing');
  return out;
}

export async function loadQuestions(
  prisma: PrismaService, org: string, includeArchived = false, audiences: readonly FormAudience[] = ['teacher'],
): Promise<Array<QuestionRow & { archived: boolean; audience: FormAudience }>> {
  if (audiences.includes('teacher') || audiences.some(isSubjectAudience)) await ensureDefaults(prisma, org);
  if (audiences.some(isSubjectAudience)) await prisma.$executeRaw`SELECT chat.seed_teacher_subject_forms(${org}::uuid)`;
  if (audiences.some((a) => a === 'staff' || a === 'marketing' || a === 'manager')) await ensureHiringDefaults(prisma, org);
  const list = [...audiences];
  const rows = await prisma.$queryRaw<QRaw[]>`
    SELECT id::text AS id, key, step::int AS step, kind, label_ar, help_ar, label_en, help_en, options, required, locked, sort_order,
           (archived_at IS NOT NULL) AS archived, audience, condition
      FROM chat.teacher_application_question
     WHERE organization_id = ${org}::uuid AND audience = ANY(${list}::text[]) AND (${includeArchived} OR archived_at IS NULL)
     ORDER BY step, sort_order, created_at`;
  return rows.map((r) => ({ ...toRow(r), archived: r.archived, audience: r.audience as FormAudience }));
}

export async function loadTexts(prisma: PrismaService, org: string): Promise<Texts> {
  await ensureDefaults(prisma, org);
  const rows = await prisma.$queryRaw<Array<{ key: string; body_ar: string }>>`
    SELECT key, body_ar FROM chat.teacher_application_text WHERE organization_id = ${org}::uuid`;
  return Object.fromEntries(rows.map((r) => [r.key, r.body_ar]));
}


/**
 * PD-95: the first time an organization is asked about staff hiring, it gets the departments, the jobs, the form, the saved
 * task texts and the saved messages from hiring-catalog.ts. Insert-if-missing on every natural key, so it is safe to run
 * twice and never overwrites what management edited or archived. A marker row says it is done.
 */
export async function ensureHiringDefaults(prisma: PrismaService, org: string): Promise<void> {
  const [done] = await prisma.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM chat.teacher_application_text WHERE organization_id = ${org}::uuid AND key = ${SEED_MARKER_KEY}`;
  if ((done?.n ?? 0) > 0) return;
  await prisma.$transaction(async (tx) => {
    let i = 0;
    for (const d of HIRING_DEPARTMENTS) {
      i += 10;
      await tx.$executeRaw`
        INSERT INTO chat.hiring_department (organization_id, key, label_ar, department_kind, sort_order)
        VALUES (${org}::uuid, ${d.key}, ${d.label}, ${d.kind}, ${i}) ON CONFLICT (organization_id, key) DO NOTHING`;
    }
    i = 0;
    for (const j of HIRING_JOBS) {
      i += 10;
      await tx.$executeRaw`
        INSERT INTO chat.hiring_job (organization_id, slug, department_key, level, title_ar, is_open, sort_order)
        VALUES (${org}::uuid, ${j.slug}, ${j.department}, ${j.level}, ${j.title}, ${j.open}, ${i}) ON CONFLICT (organization_id, slug) DO NOTHING`;
    }
    for (const [slug, text] of Object.entries(HIRING_TASK_SEEDS)) {
      if (text === null) continue; // a seed slot: the owner's wording has not arrived
      await tx.$executeRaw`
        INSERT INTO chat.hiring_task (organization_id, job_id, seed_key, body_ar)
        SELECT ${org}::uuid, j.id, ${`seed:${slug}`}, ${taskBody(text)} FROM chat.hiring_job j WHERE j.organization_id = ${org}::uuid AND j.slug = ${slug}
        ON CONFLICT (organization_id, seed_key) DO NOTHING`;
    }
    for (const q of HIRING_QUESTIONS) {
      await tx.$executeRaw`
        INSERT INTO chat.teacher_application_question (organization_id, audience, key, step, kind, label_ar, help_ar, options, required, locked, sort_order, condition)
        VALUES (${org}::uuid, ${q.audience}, ${q.key}, ${q.step}, ${q.kind}, ${q.label}, ${q.help}, '[]'::jsonb, ${q.required}, ${q.locked === true}, ${q.sort},
                ${q.condition ? JSON.stringify(q.condition) : null}::jsonb)
        ON CONFLICT (organization_id, audience, key) DO NOTHING`;
    }
    for (const [key, body] of Object.entries(HIRING_TEXT_SEEDS)) {
      if (body === null) continue;
      await tx.$executeRaw`INSERT INTO chat.teacher_application_text (organization_id, key, body_ar) VALUES (${org}::uuid, ${key}, ${body}) ON CONFLICT (organization_id, key) DO NOTHING`;
    }
    // v3 renames: only a row that still has its old seed name.
    for (const r of HIRING_RENAMES_V3.jobs) {
      await tx.$executeRaw`UPDATE chat.hiring_job SET title_ar = ${r.to} WHERE organization_id = ${org}::uuid AND slug = ${r.slug} AND title_ar = ${r.from}`;
    }
    for (const r of HIRING_RENAMES_V3.departments) {
      await tx.$executeRaw`UPDATE chat.hiring_department SET label_ar = ${r.to} WHERE organization_id = ${org}::uuid AND key = ${r.key} AND label_ar = ${r.from}`;
    }
    for (const r of HIRING_RENAMES_V3.questions) {
      await tx.$executeRaw`UPDATE chat.teacher_application_question SET help_ar = ${r.to} WHERE organization_id = ${org}::uuid AND audience <> 'teacher' AND key = ${r.key} AND help_ar = ${r.from}`;
    }
    for (const r of HIRING_RENAMES_V3.texts) {
      await tx.$executeRaw`UPDATE chat.teacher_application_text SET body_ar = ${r.to} WHERE organization_id = ${org}::uuid AND key = ${r.key} AND body_ar = ${r.from}`;
    }
    await tx.$executeRaw`INSERT INTO chat.teacher_application_text (organization_id, key, body_ar) VALUES (${org}::uuid, ${SEED_MARKER_KEY}, 'seeded') ON CONFLICT (organization_id, key) DO NOTHING`;
  });
}

export interface JobRow {
  id: string; slug: string; department_key: string; department_label: string; level: 'employee' | 'manager'; title_ar: string; title_en: string | null; department_label_en: string | null; is_open: boolean; sort_order: number;
}
export async function loadJobs(prisma: PrismaService, org: string): Promise<JobRow[]> {
  await ensureHiringDefaults(prisma, org);
  return prisma.$queryRaw<JobRow[]>`
    SELECT j.id::text AS id, j.slug, j.department_key, d.label_ar AS department_label, d.label_en AS department_label_en, j.level, j.title_ar, j.title_en, j.is_open, j.sort_order
      FROM chat.hiring_job j JOIN chat.hiring_department d ON d.organization_id = j.organization_id AND d.key = j.department_key
     WHERE j.organization_id = ${org}::uuid ORDER BY d.sort_order, j.level, j.sort_order`;
}
export async function loadJobBySlug(prisma: PrismaService, org: string, slug: string): Promise<JobRow | null> {
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  return (await loadJobs(prisma, org)).find((j) => j.slug === slug) ?? null;
}

/** A closed job: the link answers with this wording (the owner's). */
export const JOB_CLOSED_MESSAGE = 'التقديم مقفول حاليًا';
