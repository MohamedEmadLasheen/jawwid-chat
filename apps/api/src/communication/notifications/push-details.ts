/**
 * PUSH DETAILS (owner, 2026-12-17): a push says who and what, in Arabic.
 *
 * Pure text composition: no database, no clock. `PushDetailsService` reads what a text needs at SEND time and calls these.
 * The TITLE of every push is «Jawwid» (owner, 2026-12-19), in Arabic pushes too; body texts keep the Arabic name «جَوِّد». Times are written in the RECEIVER's zone, 12-hour, with Western digits
 * ("3:00 م"), the way the owner's examples read.
 *
 * What is deliberately NOT here: report, complaint, feedback and child-safety notices keep their fixed texts (PD-57, PD-52,
 * PD-32): they name no reporter, subject or words by design. A person who explicitly turned names OFF gets the generic
 * Arabic text of every type (see `recipientAllowsDetails`).
 */
export const PUSH_BRAND = 'Jawwid';

export interface PushText {
  title: string;
  body: string;
}

const NBSP = /[\u00a0\u202f]/g;
const LOCALE = 'ar-EG-u-nu-latn';

/** "3:00 م" -- the clock time of an instant in a zone. */
export function clock12(at: Date, zone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(at)
    .replace(NBSP, ' ');
}

/** "الخميس 10 ديسمبر" -- the calendar day of an instant in a zone. */
export function day12(at: Date, zone: string): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' })
    .format(at)
    .replace(NBSP, ' ')
    .replace('، ', ' ');
}

/** A calendar day given as "2026-12-10" (no zone: it is a date, not an instant). */
export function isoDayLabel(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : day12(d, 'UTC');
}

/** Arabic count words: 1 رسالة, 2 رسالتان, 3-10 رسائل, 11+ رسالة. */
export function countWord(n: number, forms: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  return n >= 3 && n <= 10 ? `${n} ${forms.few}` : `${n} ${forms.many}`;
}

const NEW_MESSAGES = { one: 'رسالة جديدة', two: 'رسالتان جديدتان', few: 'رسائل جديدة', many: 'رسالة جديدة' };

/** Shortens on a code-point boundary, collapsing whitespace; the push is a preview, not the message. */
export function shorten(text: string, max = 140): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

// ---------------------------------------------------------------------------
// Chat messages
// ---------------------------------------------------------------------------

export interface MessageFacts {
  /** text | image | video | voice | file | card | system */
  type: string;
  body: string | null;
  /** PD-90: a picture message that is a sticker; the push says "ستيكر", whatever its text. */
  sticker?: boolean;
  /** The first attachment, when the message has one. */
  attachment?: { kind: string; originalName?: string | null; durationMs?: number | null } | null;
}

/** The first non-empty line of a text, shortened: a push shows where the message starts, not all of it. */
export function firstLine(text: string, max = 140): string {
  const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? '';
  return shorten(line, max);
}

/**
 * What the body of a chat push says about a message (owner, 2026-12-19): the FIRST LINE of a text message, or the plain
 * word for a kind of thing: صورة / فيديو / رسالة صوتية / ملف. A photo or video with a caption shows the caption's first line.
 */
export function messagePreview(m: MessageFacts): string {
  if (m.sticker) return 'ستيكر';
  const caption = m.body ? firstLine(m.body) : '';
  const kind = m.type === 'text' && m.attachment?.kind ? m.attachment.kind : m.type;
  switch (kind) {
    case 'image':
      return caption || 'صورة';
    case 'video':
      return caption || 'فيديو';
    case 'voice':
    case 'audio':
      return 'رسالة صوتية';
    case 'file':
      return caption || 'ملف';
    default:
      return caption || 'رسالة جديدة';
  }
}

/**
 * A chat message push: title = the sender (and the group, for a group chat), body = the text or its kind.
 * `unread` is how many messages this one push stands for (a burst is one push).
 */
export function composeMessagePush(x: { sender: string | null; group: string | null; message: MessageFacts; unread: number; mention?: boolean }): PushText {
  const who = x.sender ? shorten(x.sender, 60) : PUSH_BRAND;
  const title = x.sender && x.group ? `${who} · ${shorten(x.group, 60)}` : who;
  const preview = messagePreview(x.message);
  if (x.mention) return { title, body: x.sender ? `ذكرك: ${preview}` : preview };
  const body = x.unread > 1 ? `${countWord(x.unread, NEW_MESSAGES)}، آخرها: ${preview}` : preview;
  return { title, body };
}

/** Several chats' worth of messages held into one push (quiet hours or the cap): counts only; the chats are in the app. */
export function composeHeldPush(count: number, chats: number): PushText {
  const msgs = countWord(count, NEW_MESSAGES);
  return { title: PUSH_BRAND, body: chats > 1 ? `لديك ${msgs} في ${chats} محادثات` : `لديك ${msgs}` };
}

/** A generic Arabic line for a message whose content may no longer be shown (deleted, hidden, moderated). */
export const GENERIC_MESSAGE_PUSH: PushText = { title: PUSH_BRAND, body: 'رسالة جديدة من جَوِّد' };

// ---------------------------------------------------------------------------
// Lesson cards (a lesson moved, scheduled, cancelled...) -- posted into the chat as a card message
// ---------------------------------------------------------------------------

export interface ZoneCtx {
  zone: string;
  /** The person's own zone is known; else the academy's, and the text says so. */
  own: boolean;
  /** "بتوقيت القاهرة", appended when the zone is not the person's own. */
  label: string;
}

function at(iso: unknown): Date | null {
  const d = typeof iso === 'string' ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function timeOnly(d: Date, z: ZoneCtx): string {
  return `${clock12(d, z.zone)}${z.own ? '' : ` (${z.label})`}`;
}

function when(d: Date, z: ZoneCtx): string {
  return `${day12(d, z.zone)} الساعة ${timeOnly(d, z)}`;
}

/** The card of a lesson change, as a push. Null for a card kind that has no better line than the generic one. */
export function composeCardPush(kind: string, payload: Record<string, unknown>, z: ZoneCtx): PushText | null {
  const child = text(payload.learnerName);
  const start = at(payload.startsAt);
  const previous = at(payload.previousStartsAt);
  const brand = (body: string): PushText => ({ title: PUSH_BRAND, body });
  switch (kind) {
    case 'lesson_moved':
      if (child && start && previous) {
        const sameDay = day12(start, z.zone) === day12(previous, z.zone);
        return brand(
          sameDay
            ? `تغيّر موعد حصة ${child} يوم ${day12(start, z.zone)}: من ${timeOnly(previous, z)} إلى ${timeOnly(start, z)}`
            : `تغيّر موعد حصة ${child}: من ${when(previous, z)} إلى ${when(start, z)}`,
        );
      }
      return child && start ? brand(`تغيّر موعد حصة ${child} إلى ${when(start, z)}`) : null;
    case 'lesson_scheduled':
      return child && start ? brand(`حصة جديدة لـ${child}: ${when(start, z)}`) : null;
    case 'lesson_cancelled':
      return child && start ? brand(`أُلغيت حصة ${child} (${when(start, z)})`) : null;
    case 'lesson_makeup_booked':
      return child && start ? brand(`حُجزت حصة تعويضية لـ${child}: ${when(start, z)}`) : null;
    case 'lesson_report':
      return child ? brand(`تقرير جديد عن حصة ${child}`) : null;
    default:
      return child ? brand(`تحديث جديد عن ${child}`) : null;
  }
}

// ---------------------------------------------------------------------------
// Everything else: notices keyed by their (base) template key
// ---------------------------------------------------------------------------

export interface NoticeFacts {
  /** The template key without `_named`, else the event type. */
  key: string;
  vars: Record<string, unknown>;
  zone: ZoneCtx;
  /** Looked up at send time for the types that carry only an id. */
  task?: { title: string | null } | null;
  caseTitle?: string | null;
  /** Missed call / connection lost: who. */
  callParty?: string | null;
  callIsGroup?: boolean;
}

/** `lesson_reminder_soon_named` -> `lesson_reminder_soon`; the generic template falls back to the event type. */
export function baseKey(templateKey: string, eventType: string): string {
  const k = templateKey.replace(/^inbox\./, '').replace(/_named$/, '');
  return k === 'generic' || k === '' || k === 'generic_push' ? eventType : k;
}

/** The notice's Arabic line, or null when the facts are not enough (the caller falls back to the plain Arabic template). */
export function composeNoticePush(f: NoticeFacts): PushText | null {
  const v = f.vars;
  const child = text(v.child) || text(v.learner);
  const start = at(v.startsAt);
  const brand = (body: string): PushText => ({ title: PUSH_BRAND, body });
  const amount = text(v.amount) ? `${text(v.amount)} ${text(v.currency)}`.trim() : '';
  switch (f.key) {
    // -- lessons ----------------------------------------------------------------
    case 'lesson_reminder_teacher':
      return child && start ? brand(`حصة مع ${child} الساعة ${timeOnly(start, f.zone)}`) : null;
    case 'lesson_reminder_soon':
      return child && start ? brand(`حصة ${child} بعد 30 دقيقة، الساعة ${timeOnly(start, f.zone)}`) : null;
    case 'lesson_reminder_tomorrow':
      return child && start ? brand(`حصة ${child} غدًا الساعة ${timeOnly(start, f.zone)}`) : null;
    case 'trial_reminder_owner':
      return child && start ? brand(`حصة تجريبية مع ${child} الساعة ${timeOnly(start, f.zone)}، بعد 30 دقيقة. تابع مع ولي الأمر.`) : null;
    case 'lesson_clock_shift':
      return start ? brand(`يتغيّر توقيت الساعة: من ${day12(start, f.zone.zone)} تبدأ الحصة الساعة ${timeOnly(start, f.zone)} بتوقيتك`) : null;
    case 'lesson_cancelled_parent':
      return child && start ? brand(`أُلغيت حصة ${child} يوم ${day12(start, f.zone.zone)} الساعة ${timeOnly(start, f.zone)}. تواصل مع المشرف للتفاصيل.`) : null;
    case 'lesson_cancelled_teacher':
      return child && start ? brand(`أُلغيت حصتك مع ${child} يوم ${day12(start, f.zone.zone)} الساعة ${timeOnly(start, f.zone)}`) : null;
    case 'lesson_absent_parent':
      return child ? brand(`غاب ${child} عن حصة اليوم. إن كان هناك عذر فأخبر المشرف.`) : null;
    case 'teacher_leave_parent':
      return child && text(v.date) ? brand(`معلم ${child} في إجازة (${text(v.date)}). سيتواصل معك المشرف لترتيب الحصة.`) : null;
    case 'report_digest':
      return text(v.count) ? brand(`تقارير لم تُرسل بعد: ${text(v.count)}${text(v.child) ? ` (${text(v.child)})` : ''}. افتح حصصك لإرسالها.`) : null;
    // -- packages and money -----------------------------------------------------
    case 'renewal_two_left':
      return child ? brand(`بقيت حصتان في باقة ${child}. تواصل مع المشرف للتجديد.`) : null;
    case 'renewal_low':
      return child ? brand(`اقتربت باقة ${child} من الانتهاء. تواصل مع المشرف للتجديد.`) : null;
    case 'package_last_lesson':
      return child ? brand(`بقيت حصة واحدة في باقة ${child}.${text(v.renew_by) ? ` جدّد قبل ${text(v.renew_by)} حتى لا تُغلق المجموعة.` : ' جدّد الباقة.'}`) : null;
    case 'subscription_grace':
      return child ? brand(`انتهت حصص باقة ${child}. المتبقي من حصص السماح: ${text(v.grace_left) || '—'}. جدّد الباقة.`) : null;
    case 'subscription_locked':
      return child ? brand(`توقّف حجز حصص جديدة لـ${child}${text(v.reason) ? `: ${text(v.reason)}` : ''}. جدّد الاشتراك من «الاشتراكات».`) : null;
    case 'subscription_unlocked':
      return child ? brand(`عاد حجز الحصص لـ${child}.`) : null;
    case 'subscription_renewal_requested':
      return child ? brand(`طلب ولي الأمر تجديد باقة ${child}.`) : null;
    case 'payment_d7':
    case 'payment_d3':
    case 'payment_d0':
    case 'payment_p3':
    case 'payment_p7':
    case 'payment_reminder':
      return amount && text(v.due_date) ? brand(`تذكير: دفعة ${amount} مستحقة في ${isoDayLabel(text(v.due_date))}`) : null;
    case 'payment_received':
      return amount ? brand(`وصلتنا دفعتك ${amount}${text(v.invoice_number) ? ` (فاتورة ${text(v.invoice_number)})` : ''}. شكرًا لك.`) : null;
    case 'payment_receipt_rejected':
      return amount ? brand(`رُفض إيصال الدفع بمبلغ ${amount}. افتح التطبيق لمعرفة السبب.`) : null;
    // -- calls ------------------------------------------------------------------
    case 'missed_call':
      return f.callParty ? brand(f.callIsGroup ? `مكالمة جماعية فائتة في ${f.callParty}` : `مكالمة فائتة من ${f.callParty}`) : null;
    case 'call_connection_lost':
      return f.callParty ? brand(`انتهت مكالمتك مع ${f.callParty} بسبب انقطاع الاتصال`) : null;
    // -- stories and announcements ----------------------------------------------
    case 'story_published':
      return text(v.story_title) ? { title: PUSH_BRAND, body: shorten(text(v.story_title)) } : null;
    case 'announcement_custom':
      return text(v.title) || text(v.body) ? { title: shorten(text(v.title) || PUSH_BRAND, 80), body: shorten(text(v.body), 200) } : null;
    // -- staff ------------------------------------------------------------------
    case 'cover_started':
      return text(v.supervisor) ? brand(`أنت تغطي عائلات ${text(v.supervisor)}${text(v.families) ? ` (${text(v.families)} عائلة)` : ''}.`) : null;
    case 'cover_ended':
      return text(v.cover) ? brand(`انتهت تغطية ${text(v.cover)} وعادت إليك عائلاتك.`) : null;
    case 'task_assigned':
      return brand(f.task?.title ? `أُسندت إليك مهمة: ${shorten(f.task.title, 100)}` : 'أُسندت إليك مهمة جديدة.');
    case 'task_returned':
      return brand(f.task?.title ? `أُعيدت إليك المهمة «${shorten(f.task.title, 100)}» مع توجيهات.` : 'أُعيدت إليك مهمة مع توجيهات.');
    case 'task_out_of_scope':
      return brand(f.task?.title ? `مهمة تنتظر قرارك: ${shorten(f.task.title, 100)}` : 'مهمة تنتظر قرارك.');
    case 'task_overdue':
      return brand(f.task?.title ? `تأخرت المهمة: ${shorten(f.task.title, 100)}` : 'إحدى مهامك متأخرة.');
    case 'task_overdue_decision':
      return brand(f.task?.title ? `تأخر قرارك في المهمة: ${shorten(f.task.title, 100)}` : 'مهمة تنتظر قرارك تأخرت.');
    case 'case_opened':
      return brand(f.caseTitle ? `حالة مُصعَّدة إليك: ${shorten(f.caseTitle, 100)}` : 'حالة مُصعَّدة إليك.');
    case 'case_assigned':
      return brand(f.caseTitle ? `أُسندت إليك حالة: ${shorten(f.caseTitle, 100)}` : 'أُسندت إليك حالة.');
    case 'case_due_soon':
      return brand(f.caseTitle ? `تستحق حالتك غدًا: ${shorten(f.caseTitle, 100)}` : 'تستحق إحدى حالاتك غدًا.');
    case 'teacher_added_unsupervised':
      return text(v.addedBy) && text(v.teacher) ? brand(`أضاف ${text(v.addedBy)} المعلم ${text(v.teacher)} بلا مشرف. أنت مسؤول عنه حتى يُعيَّن مشرف.`) : null;
    case 'teacher_duplicate_hidden':
      return text(v.addedBy) && text(v.name) && text(v.holder) ? brand(`حاول ${text(v.addedBy)} إضافة ${text(v.name)}، لكن بياناته مسجّلة في ملف ${text(v.holder)}.`) : null;
    case 'teacher_supervisor_left':
      return text(v.supervisor) ? brand(`لم يعد ${text(v.supervisor)} نشطًا وكان يشرف على ${text(v.teachers) || 'عدد من'} المعلمين. عيّن لهم مشرفًا جديدًا.`) : null;
    case 'whiteboard_retention_expiring':
      return text(v.teacher) && text(v.date) ? brand(`ستُحذف ${text(v.boards) || 'سبورات'} من سبورات ${text(v.teacher)} في ${text(v.date)}. انسخ ما تريد الاحتفاظ به.`) : null;
    case 'certificate_requested':
      return text(v.type) ? brand(`شهادة جديدة بانتظار التصميم: ${text(v.type)}${text(v.printed_name) ? ` — ${text(v.printed_name)}` : ''}`) : null;
    case 'certificate_returned':
      return text(v.type) ? brand(`أعاد المصمم الشهادة (${text(v.type)}${text(v.printed_name) ? ` — ${text(v.printed_name)}` : ''}) للتعديل`) : null;
    case 'certificate_uploaded':
      return text(v.type) ? brand(`تصميم الشهادة جاهز لمراجعتك: ${text(v.type)}${text(v.printed_name) ? ` — ${text(v.printed_name)}` : ''}`) : null;
    case 'certificate_suggestion_decided':
      return text(v.printed_name) ? brand(`تم البتّ في اقتراح الشهادة لـ${text(v.printed_name)}`) : null;
    case 'block_created_manager':
      return text(v.blocker_name) && text(v.blocked_name) ? brand(`حظر ${text(v.blocker_name)} المستخدم ${text(v.blocked_name)}. افتح البلاغات لمراجعة الحالة.`) : null;
    default:
      return null;
  }
}
