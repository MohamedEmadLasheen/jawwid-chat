import type { Stage, Subject } from './application-stages';
import { AUDIENCE_SUBJECTS, type TeachingAudience } from './application-subjects';

/**
 * PD-92: the text the applicant reads at each stage. The saved texts (chat.teacher_application_text) hold the owner's
 * wording with {الاسم} (the first name), {الموعد} (the interview, in the interview's own time zone), {السبب} and
 * {الملاحظة} (the optional visible-reason paragraph, empty when no reason was written).
 */
export type Texts = Record<string, string>;

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * The zone's name as the applicant reads it. Cairo is the academy's own clock (owner, 2026-12-29): "بتوقيت القاهرة", never the
 * system's long name for it ("توقيت شرق أوروبا الرسمي"). Any other zone keeps its own long name.
 */
export function zoneLabel(at: Date, timeZone: string): string {
  if (timeZone === 'Africa/Cairo' || timeZone === 'Egypt') return 'بتوقيت القاهرة';
  const long = new Intl.DateTimeFormat('ar-u-nu-latn', { timeZone, timeZoneName: 'long' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value;
  return long ?? timeZone;
}

/** "الأحد، 3 يناير 2027 في 8:00 م بتوقيت القاهرة" in the interview's own zone; Latin digits so a phone's font never breaks them. */
export function formatInterview(at: Date, timeZone: string): string {
  const when = new Intl.DateTimeFormat('ar-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(at);
  return `${when} ${zoneLabel(at, timeZone)}`;
}

/** PD-95: the staff-hiring circle keeps its own saved texts in the same table, under this prefix (`hire.stage.received`, ...). */
export const HIRE_PREFIX = 'hire.';

export interface RenderInput {
  stage: Stage;
  name: string;
  texts: Texts;
  /** '' for the teacher circle, HIRE_PREFIX for staff hiring. */
  prefix?: string;
  interviewAt?: Date | null;
  timeZone?: string | null;
  visibleReason?: string | null;
  /** PD-96: {الوظيفة} (the job's title) and {التسليم} (the practical task's due date, formatted), staff hiring only. */
  jobTitle?: string | null;
  taskDue?: string | null;
}

export function renderStageMessage(input: RenderInput): string {
  const prefix = input.prefix ?? '';
  const template = input.texts[`${prefix}stage.${input.stage}`] ?? '';
  const when = input.interviewAt && input.timeZone ? formatInterview(input.interviewAt, input.timeZone) : '';
  const reason = (input.visibleReason ?? '').trim();
  const note = reason ? (input.texts[`${prefix}stage.rejected.note`] ?? '').replaceAll('{السبب}', reason) : '';
  return template
    .replaceAll('{الاسم}', firstName(input.name))
    .replaceAll('{الموعد}', when)
    .replaceAll('{الملاحظة}', note)
    .replaceAll('{الوظيفة}', input.jobTitle ?? '')
    .replaceAll('{التسليم}', input.taskDue ?? '')
    .trim();
}

/**
 * The trial lesson instructions sent with the first interview: the subject's, the all-subjects one, and the language rule.
 * The rule is the dialect one (Khaliji or Fusha only; not for English). PD-99: for Quran, Arabic and Islamic Studies a teacher
 * who teaches non-Arabs gives the lesson in English instead of that rule; one who teaches both keeps it and is told that part of
 * the lesson is in English.
 */
export function trialInstructions(texts: Texts, subject: Subject, audience: TeachingAudience | null = null): string {
  const byAudience = AUDIENCE_SUBJECTS.includes(subject) ? audience : null;
  const language =
    subject === 'english' ? [] :
    byAudience === 'non_arabs' ? [texts['trial.non_arabs']] :
    byAudience === 'both' ? [texts['trial.dialect'], texts['trial.both']] :
    [texts['trial.dialect']];
  const parts = [texts[`trial.${subject}`], texts['trial.all'], ...language];
  return parts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join('\n');
}

/** What goes out by e-mail and WhatsApp: the message, then (first interview) the instructions and the meeting link. */
export function outgoingText(opts: {
  message: string;
  stage: Stage;
  subject: Subject | null;
  /** PD-99: the teacher's Arabs / non-Arabs answer (Quran, Arabic, Islamic Studies). */
  audience?: TeachingAudience | null;
  texts: Texts;
  meetingLink?: string | null;
  trackingUrl?: string | null;
  /** PD-95: the practical tasks sent with the first interview (staff hiring), with their due date already formatted. */
  tasks?: Array<{ body: string }>;
  taskDue?: string | null;
}): string {
  const out = opts.message.trim() ? [opts.message] : [];
  if (opts.stage === 'first_interview' && opts.subject) {
    const t = trialInstructions(opts.texts, opts.subject, opts.audience ?? null);
    if (t) out.push(`تفاصيل الحصة التجريبية:\n${t}`);
  }
  if (opts.tasks?.length) {
    const due = opts.taskDue ? ` (آخر موعد للتسليم: ${opts.taskDue})` : '';
    opts.tasks.forEach((t, i) => out.push(`${opts.tasks!.length > 1 ? `المهمة العملية ${i + 1}` : 'المهمة العملية'}${due}:\n${t.body}`));
  }
  if ((opts.stage === 'first_interview' || opts.stage === 'second_interview') && opts.meetingLink) out.push(`رابط اللقاء: ${opts.meetingLink}`);
  if (opts.trackingUrl) out.push(`تابع طلبك من هنا: ${opts.trackingUrl}`);
  return out.join('\n\n');
}

/** wa.me link with the text ready; digits only (a leading 00 or + is dropped). */
export function whatsappLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
