import type { Stage, Subject } from './application-stages';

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

/** "الأحد، 3 يناير 2027 في 8:00 م توقيت …" in the interview's own zone; Latin digits so a phone's font never breaks them. */
export function formatInterview(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('ar-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'long',
  }).format(at);
}

export interface RenderInput {
  stage: Stage;
  name: string;
  texts: Texts;
  interviewAt?: Date | null;
  timeZone?: string | null;
  visibleReason?: string | null;
}

export function renderStageMessage(input: RenderInput): string {
  const template = input.texts[`stage.${input.stage}`] ?? '';
  const when = input.interviewAt && input.timeZone ? formatInterview(input.interviewAt, input.timeZone) : '';
  const reason = (input.visibleReason ?? '').trim();
  const note = reason ? (input.texts['stage.rejected.note'] ?? '').replaceAll('{السبب}', reason) : '';
  return template
    .replaceAll('{الاسم}', firstName(input.name))
    .replaceAll('{الموعد}', when)
    .replaceAll('{الملاحظة}', note);
}

/** The trial lesson instructions sent with the first interview: the subject's, the all-subjects one, and the dialect rule (not English). */
export function trialInstructions(texts: Texts, subject: Subject): string {
  const parts = [texts[`trial.${subject}`], texts['trial.all'], subject === 'english' ? '' : texts['trial.dialect']];
  return parts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join('\n');
}

/** What goes out by e-mail and WhatsApp: the message, then (first interview) the instructions and the meeting link. */
export function outgoingText(opts: {
  message: string;
  stage: Stage;
  subject: Subject;
  texts: Texts;
  meetingLink?: string | null;
  trackingUrl?: string | null;
}): string {
  const out = [opts.message];
  if (opts.stage === 'first_interview') {
    const t = trialInstructions(opts.texts, opts.subject);
    if (t) out.push(`تفاصيل الحصة التجريبية:\n${t}`);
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
