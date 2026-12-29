import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../platform/prisma.service';
import { conflict, loadQuestions, loadTexts, notFound, validation, type FormAudience } from './application-common';
import { QUESTION_KINDS } from './application-answers';

/**
 * The form editor and the saved-text editor, shared by the two circles (PD-92 teachers, PD-95 staff hiring). Who may call
 * them is decided by each circle's service; these only touch the rows of the audiences they are given.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const text = (field: string, v: unknown, max: number, required = false): string | null => {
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

export function readQuestion(body: Record<string, unknown>, existing: { locked: boolean; kind: string; key: string } | null) {
  const kind = typeof body.kind === 'string' && (QUESTION_KINDS as readonly string[]).includes(body.kind) ? body.kind : null;
  if (!kind) throw validation('kind', 'نوع السؤال غير صحيح');
  const step = Number(body.step);
  if (!Number.isInteger(step) || step < 1 || step > 4) throw validation('step', 'الخطوة من 1 إلى 4');
  const label = text('label', body.label, 300, true)!;
  const help = text('help', body.help, 300);
  const labelEn = text('labelEn', body.labelEn, 300);
  const helpEn = text('helpEn', body.helpEn, 300);
  let required = body.required === true;
  let options: Array<{ value: string; label: string }> = [];
  if (kind === 'choice' || kind === 'multichoice') {
    const raw = Array.isArray(body.options) ? body.options : [];
    options = raw.map((o, i) => {
      const lab = typeof o === 'string' ? o : (o as { label?: unknown })?.label;
      const val = typeof o === 'string' ? `o${i + 1}` : String((o as { value?: unknown })?.value ?? `o${i + 1}`);
      if (typeof lab !== 'string' || !lab.trim() || lab.length > 120) throw validation('options', 'خيار غير صحيح');
      return { value: val.slice(0, 60), label: lab.trim() };
    });
    if (options.length < 2 || options.length > 20) throw validation('options', 'أضف من خيارين إلى 20 خيارًا');
    if (new Set(options.map((o) => o.value)).size !== options.length) throw validation('options', 'خيارات مكررة');
  }
  if (existing?.locked) {
    // name, whatsapp, email, subject: the wording and the step may change; being asked, being required and the kind may not.
    if (kind !== existing.kind) throw conflict('نوع هذا السؤال الأساسي لا يتغير');
    required = true;
  }
  return { kind, step, label, help, labelEn, helpEn, required, options };
}

export async function form(prisma: PrismaService, org: string, audiences: readonly FormAudience[]) {
  return { questions: await loadQuestions(prisma, org, false, audiences) };
}

export async function createQuestion(prisma: PrismaService, org: string, audience: FormAudience, body: Record<string, unknown>) {
  const parsed = readQuestion(body, null);
  const key = `q_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const [last] = await prisma.$queryRaw<Array<{ m: number | null }>>`
    SELECT max(sort_order)::int AS m FROM chat.teacher_application_question WHERE organization_id = ${org}::uuid AND audience = ${audience} AND step = ${parsed.step}`;
  await prisma.$executeRaw`
    INSERT INTO chat.teacher_application_question (organization_id, audience, key, step, kind, label_ar, help_ar, label_en, help_en, options, required, sort_order)
    VALUES (${org}::uuid, ${audience}, ${key}, ${parsed.step}, ${parsed.kind}, ${parsed.label}, ${parsed.help}, ${parsed.labelEn}, ${parsed.helpEn}, ${JSON.stringify(parsed.options)}::jsonb, ${parsed.required}, ${(last?.m ?? 0) + 10})`;
}

export async function updateQuestion(prisma: PrismaService, org: string, audiences: readonly FormAudience[], id: string, body: Record<string, unknown>) {
  if (!UUID.test(id)) throw notFound();
  const list = [...audiences];
  const [q] = await prisma.$queryRaw<Array<{ key: string; locked: boolean; kind: string; step: number; label_ar: string; help_ar: string | null; label_en: string | null; help_en: string | null; options: unknown; required: boolean; audience: string }>>`
    SELECT key, locked, kind, step::int AS step, label_ar, help_ar, label_en, help_en, options, required, audience FROM chat.teacher_application_question
     WHERE id = ${id}::uuid AND organization_id = ${org}::uuid AND audience = ANY(${list}::text[]) AND archived_at IS NULL`;
  if (!q) throw notFound();
  // The five subjects are the trial texts' keys: their values never change (the wording of the question may).
  const merged: Record<string, unknown> = { kind: q.kind, step: q.step, label: q.label_ar, help: q.help_ar, labelEn: q.label_en, helpEn: q.help_en, options: q.options, required: q.required, ...body };
  if (q.key === 'subject' && q.audience === 'teacher') merged.options = q.options;
  const parsed = readQuestion(merged, q);
  await prisma.$executeRaw`
    UPDATE chat.teacher_application_question SET step = ${parsed.step}, kind = ${parsed.kind}, label_ar = ${parsed.label}, help_ar = ${parsed.help}, label_en = ${parsed.labelEn}, help_en = ${parsed.helpEn},
           options = ${JSON.stringify(parsed.options)}::jsonb, required = ${parsed.required} WHERE id = ${id}::uuid`;
}

export async function removeQuestion(prisma: PrismaService, org: string, audiences: readonly FormAudience[], id: string) {
  if (!UUID.test(id)) throw notFound();
  const list = [...audiences];
  const [q] = await prisma.$queryRaw<Array<{ locked: boolean }>>`
    SELECT locked FROM chat.teacher_application_question WHERE id = ${id}::uuid AND organization_id = ${org}::uuid AND audience = ANY(${list}::text[]) AND archived_at IS NULL`;
  if (!q) throw notFound();
  if (q.locked) throw conflict('هذا السؤال أساسي ولا يمكن حذفه');
  // Archived, never deleted: old applications keep the wording they were asked under.
  await prisma.$executeRaw`UPDATE chat.teacher_application_question SET archived_at = now() WHERE id = ${id}::uuid`;
}

/** { order: [{ id, step }] } in the new order, every active question of the audiences. */
export async function reorder(prisma: PrismaService, org: string, audiences: readonly FormAudience[], body: Record<string, unknown>) {
  const order = Array.isArray(body.order) ? (body.order as Array<{ id?: unknown; step?: unknown }>) : null;
  if (!order || order.length === 0 || order.length > 200) throw validation('order', 'ترتيب غير صحيح');
  const list = [...audiences];
  await prisma.$transaction(async (tx) => {
    let i = 0;
    for (const o of order) {
      const step = Number(o.step);
      if (typeof o.id !== 'string' || !UUID.test(o.id) || !Number.isInteger(step) || step < 1 || step > 4) throw validation('order', 'ترتيب غير صحيح');
      i += 10;
      await tx.$executeRaw`UPDATE chat.teacher_application_question SET step = ${step}, sort_order = ${i} WHERE id = ${o.id}::uuid AND organization_id = ${org}::uuid AND audience = ANY(${list}::text[]) AND archived_at IS NULL`;
    }
  });
}

export async function saveTextRow(prisma: PrismaService, org: string, actorId: string, key: string, body: Record<string, unknown>) {
  const value = text('body', body.body, 4000, true)!;
  await prisma.$executeRaw`
    INSERT INTO chat.teacher_application_text (organization_id, key, body_ar, updated_by) VALUES (${org}::uuid, ${key}, ${value}, ${actorId}::uuid)
    ON CONFLICT (organization_id, key) DO UPDATE SET body_ar = EXCLUDED.body_ar, updated_by = EXCLUDED.updated_by, updated_at = now()`;
}

export async function textsWithMeta(prisma: PrismaService, org: string, meta: ReadonlyArray<{ key: string; label: string; hint?: string }>) {
  const texts = await loadTexts(prisma, org);
  return { texts: meta.map((m) => ({ ...m, body: texts[m.key] ?? '' })) };
}
