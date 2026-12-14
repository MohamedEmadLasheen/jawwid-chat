import { CommError, CommErrorCode } from '../../platform/errors';
import type { ActionKind } from '../notifications/notification-catalog';
import { parseSegmentFilter, type StorySegmentFilter } from '../stories/story-audience.resolver';

/**
 * PD-72: the pure rules of an announcement -- what a request may say, and how the live numbers are counted.
 * No database, no clock: unit-tested on their own (test/unit/announcements).
 */

export const TITLE_MAX = 80;
export const BODY_MAX = 300;

/** A link kind (what the contract names) and the existing ActionKind it opens. Never a URL. */
export const LINK_KINDS = {
  none: null,
  open_payments: 'view_payments',
  view_lesson: 'view_lesson',
  open_stories: 'open_stories',
  open_calls: 'open_calls',
} as const satisfies Record<string, ActionKind | null>;
export type AnnouncementLinkKind = keyof typeof LINK_KINDS;

export interface AnnouncementMessage {
  title: { ar: string; en: string };
  body: { ar: string; en: string };
  linkKind: AnnouncementLinkKind;
}

const badMessage = (why: string) => new CommError(CommErrorCode.ANNOUNCEMENT_MESSAGE_INVALID, `message: ${why}`, 400);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

type Lang = 'ar' | 'en';

/** One field in both languages; a language may be left out (absent, null or blank = not written). */
function fieldTexts(raw: unknown, field: 'title' | 'body', max: number): { ar: string; en: string } {
  if (raw === undefined || raw === null) return { ar: '', en: '' };
  if (!isObject(raw)) throw badMessage(`"${field}" must be an object with ar and/or en`);
  for (const k of Object.keys(raw)) if (k !== 'ar' && k !== 'en') throw badMessage(`"${field}" has an unknown language "${k}"`);
  const out = { ar: '', en: '' };
  for (const lang of ['ar', 'en'] as const) {
    const v = raw[lang];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string') throw badMessage(`"${field}.${lang}" must be text`);
    const text = v.trim();
    if ([...text].length > max) throw badMessage(`"${field}.${lang}" is at most ${max} characters`);
    out[lang] = text;
  }
  return out;
}

/** True when this language has any text. */
export const isWritten = (message: Pick<AnnouncementMessage, 'title' | 'body'>, lang: Lang): boolean =>
  message.title[lang].length > 0 || message.body[lang].length > 0;

export function parseMessage(raw: unknown): AnnouncementMessage {
  if (!isObject(raw)) throw badMessage('a message object is required');
  for (const k of Object.keys(raw)) if (!['title', 'body', 'link'].includes(k)) throw badMessage(`unknown field "${k}"`);
  let linkKind: AnnouncementLinkKind = 'none';
  if (raw.link !== undefined && raw.link !== null) {
    if (!isObject(raw.link)) throw badMessage('"link" must be an object with a kind');
    for (const k of Object.keys(raw.link)) if (k !== 'kind') throw badMessage(`"link" has an unknown field "${k}" (a link is a typed kind, never a URL)`);
    const kind = raw.link.kind;
    if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(LINK_KINDS, kind)) throw badMessage('unknown link kind');
    linkKind = kind as AnnouncementLinkKind;
  }
  const message: AnnouncementMessage = { title: fieldTexts(raw.title, 'title', TITLE_MAX), body: fieldTexts(raw.body, 'body', BODY_MAX), linkKind };
  // A language is written whole (title and body) or left out; at least one is written.
  let written = 0;
  for (const lang of ['ar', 'en'] as const) {
    if (!isWritten(message, lang)) continue;
    written += 1;
    if (!message.title[lang]) throw badMessage(`"title.${lang}" is required when ${lang} is written`);
    if (!message.body[lang]) throw badMessage(`"body.${lang}" is required when ${lang} is written`);
  }
  if (written === 0) throw badMessage('write the message in Arabic, English or both');
  return message;
}

/** The Stories segment filter, with this feature's error code. Exactly `parseSegmentFilter`'s rules. */
export function parseAudience(raw: unknown): StorySegmentFilter {
  try {
    return parseSegmentFilter(raw);
  } catch (e) {
    if (e instanceof CommError && e.code === CommErrorCode.STORY_AUDIENCE_INVALID) {
      throw new CommError(CommErrorCode.ANNOUNCEMENT_AUDIENCE_INVALID, e.message, 400);
    }
    throw e;
  }
}

export function parseIdempotencyKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(raw.trim())) {
    throw new CommError(CommErrorCode.ANNOUNCEMENT_KEY_INVALID, 'idempotencyKey: 8 to 128 characters of letters, digits, . _ : -', 400);
  }
  return raw.trim();
}

/**
 * The language a recipient is written to: their own when the message has it, else the one language it has
 * (a message in one language goes to everyone in that language). Someone with no known locale gets Arabic first.
 */
export function textFor(message: AnnouncementMessage, locale: string | null | undefined): { title: string; body: string } {
  const own: Lang = locale === 'en' ? 'en' : 'ar';
  const lang: Lang = isWritten(message, own) ? own : own === 'ar' ? 'en' : 'ar';
  return { title: message.title[lang], body: message.body[lang] };
}

export interface EstimateCounts {
  matched: number;
  reachable: number;
  optedIn: number;
  willReceive: number;
  inboxOnly: number;
  excluded: { noDevice: number; optedOut: number; unknownCountry?: number; unknownPlan?: number };
  families: number;
}

/**
 * matched -> reachable (a device) -> optedIn (announcement push not off) -> willReceive.
 * `optedOut` counts the reachable people who switched announcement push off, so
 * matched = willReceive + noDevice + optedOut always holds. A locked category cannot be switched off.
 */
export function countEstimate(input: {
  matchedIds: readonly string[];
  withDevice: ReadonlySet<string>;
  pushOff: ReadonlySet<string>;
  families: number;
  unknownCountry?: number;
  unknownPlan?: number;
}): EstimateCounts {
  const matched = input.matchedIds.length;
  const reachableIds = input.matchedIds.filter((id) => input.withDevice.has(id));
  const optedInIds = reachableIds.filter((id) => !input.pushOff.has(id));
  const excluded: EstimateCounts['excluded'] = {
    noDevice: matched - reachableIds.length,
    optedOut: reachableIds.length - optedInIds.length,
  };
  if (input.unknownCountry !== undefined) excluded.unknownCountry = input.unknownCountry;
  if (input.unknownPlan !== undefined) excluded.unknownPlan = input.unknownPlan;
  return {
    matched,
    reachable: reachableIds.length,
    optedIn: optedInIds.length,
    willReceive: optedInIds.length,
    inboxOnly: matched - optedInIds.length,
    excluded,
    families: input.families,
  };
}
