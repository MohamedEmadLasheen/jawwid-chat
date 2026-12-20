import { ActorKind } from '../communication/contracts/vocab';

/**
 * CONTACT SHIELD (phase 1): the ONE place that holds the rules. Nothing in the
 * detector or the service hard-codes a number, a list or an Arabic text that is
 * also here.
 */

/** Per-organization mode. `off` is the default and means the shield does nothing at all. */
export const ShieldMode = { OFF: 'off', MONITOR: 'monitor', ENFORCE: 'enforce' } as const;
export type ShieldMode = (typeof ShieldMode)[keyof typeof ShieldMode];
export const SHIELD_FLAG_KEY = 'contact_shield';
export const parseShieldMode = (raw: unknown): ShieldMode =>
  raw === ShieldMode.MONITOR || raw === ShieldMode.ENFORCE ? raw : ShieldMode.OFF;

/**
 * Who is CHECKED (held in enforce): teachers, parents, students (students are contacts here).
 * Everyone else (staff of every role, the system) is never held; their findings are only logged.
 */
export const CHECKED_KINDS: ReadonlySet<string> = new Set([ActorKind.TEACHER, ActorKind.CONTACT]);

/** The allowlist every organization is seeded with (any formatting of the number). The lesson link is a setting, never here. */
export const SEEDED_ALLOWLIST = {
  emails: ['jawwidacademy@gmail.com', 'info@jawwid.com'],
  phones: ['+971563036730'],
} as const;

/** Cross-message window: the last N text messages of a sender in a conversation, within M minutes. */
export const CROSS_MESSAGE = { messages: 5, minutes: 10 } as const;

/** Repeats, per user, over a rolling window. */
export const REPEATS = {
  windowDays: 30,
  /** 2nd detection: an automatic warning and an alert to management. */
  warnAt: 2,
  /** 3rd detection: a task for the super admin. It never holds a plain message (owner, 2026-12-20). No suspension. */
  holdAllAt: 3,
  holdDays: 7,
} as const;

/** Staff are not woken between these hours (Africa/Cairo). Matches the notification pipeline's quiet hours. */
export const QUIET_HOURS_CAIRO = { from: 0, to: 8 } as const;

/** A rejected message has its detected spans redacted after this many days. */
export const REDACT_REJECTED_AFTER_DAYS = 90;

/** Hard ceiling on the text the detector scans (characters). The send limit is far lower. */
export const MAX_SCAN_CHARS = 20_000;

/** Fixed Arabic copy. The sender is never told WHAT was detected. */
export const SHIELD_TEXT = {
  heldNotice: 'الرسالة دي مستنية موافقة إدارة جَوِّد قبل ما توصل.',
  rejectedNotice: 'الرسالة ما اتبعتتش',
  rejectedWithWarning:
    'الرسالة ما اتبعتتش. تنبيه من إدارة جَوِّد: التواصل خارج جَوِّد (أرقام، إيميلات، روابط أو حسابات تواصل) غير مسموح، والتكرار يعرّض الحساب للمراجعة.',
  autoWarning:
    'تنبيه من إدارة جَوِّد: التواصل خارج جَوِّد (أرقام، إيميلات، روابط أو حسابات تواصل) غير مسموح. التكرار يؤدي إلى مراجعة الحساب.',
  heldAllNotice: 'رسائلك مستنية موافقة إدارة جَوِّد قبل ما توصل.',
  editRefused: 'التعديل ده مش متاح. لو محتاج تتواصل مع حد، كلّم إدارة جَوِّد.',
  profileRejected: 'الاسم أو النص ده مش مسموح فيه بيانات تواصل. شيلها وجرّب تاني.',
  lessonLinkLabel: 'رابط الحصة',
} as const;

/** Top-level domains that make a bare `name.tld` count as a link. Short on purpose: `3.30` and `e.g` are not links. */
export const LINK_TLDS = [
  'com', 'net', 'org', 'info', 'biz', 'edu', 'gov', 'io', 'co', 'app', 'dev', 'xyz', 'online', 'site', 'link',
  'live', 'tv', 'ly', 'gl', 'us', 'uk', 'ae', 'sa', 'eg', 'qa', 'kw', 'bh', 'om', 'jo', 'ca', 'de', 'fr', 'tk',
  'cc', 'ws', 'page', 'chat', 'me',
] as const;

/** Link shorteners and app domains that count as a link even without a TLD from the list (`t.me/x`). */
export const APP_DOMAINS = [
  'wa.me', 'whatsapp.com', 'whatsapp.net', 't.me', 'telegram.me', 'telegram.org', 'instagram.com', 'instagr.am', 'facebook.com',
  'fb.me', 'fb.com', 'm.me', 'messenger.com', 'snapchat.com', 'tiktok.com', 'zoom.us', 'zoom.com', 'meet.google.com',
  'skype.com', 'discord.gg', 'discord.com', 'signal.me', 'imo.im', 'botim.me',
] as const;
