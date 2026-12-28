import { createHash, randomBytes } from 'node:crypto';
import { CommError, CommErrorCode } from '../../platform/errors';
import { PrismaService } from '../../platform/prisma.service';
import type { QuestionKind, QuestionRow } from './application-answers';
import type { Texts } from './application-messages';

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
  const [row] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM chat.teacher_application_question WHERE organization_id = ${org}::uuid`;
  if ((row?.n ?? 0) === 0) await prisma.$executeRaw`SELECT chat.seed_teacher_application_defaults(${org}::uuid)`;
}

interface QRaw {
  id: string; key: string; step: number; kind: QuestionKind; label_ar: string; help_ar: string | null;
  options: Array<{ value: string; label: string }>; required: boolean; locked: boolean; sort_order: number; archived: boolean;
}
const toRow = (r: QRaw): QuestionRow => ({
  id: r.id, key: r.key, step: r.step, kind: r.kind, labelAr: r.label_ar, helpAr: r.help_ar,
  options: r.options ?? [], required: r.required, locked: r.locked, sortOrder: r.sort_order,
});

export async function loadQuestions(prisma: PrismaService, org: string, includeArchived = false): Promise<Array<QuestionRow & { archived: boolean }>> {
  await ensureDefaults(prisma, org);
  const rows = await prisma.$queryRaw<QRaw[]>`
    SELECT id::text AS id, key, step::int AS step, kind, label_ar, help_ar, options, required, locked, sort_order,
           (archived_at IS NOT NULL) AS archived
      FROM chat.teacher_application_question
     WHERE organization_id = ${org}::uuid AND (${includeArchived} OR archived_at IS NULL)
     ORDER BY step, sort_order, created_at`;
  return rows.map((r) => ({ ...toRow(r), archived: r.archived }));
}

export async function loadTexts(prisma: PrismaService, org: string): Promise<Texts> {
  await ensureDefaults(prisma, org);
  const rows = await prisma.$queryRaw<Array<{ key: string; body_ar: string }>>`
    SELECT key, body_ar FROM chat.teacher_application_text WHERE organization_id = ${org}::uuid`;
  return Object.fromEntries(rows.map((r) => [r.key, r.body_ar]));
}
