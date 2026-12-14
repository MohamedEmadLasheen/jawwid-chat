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

function bothLanguages(raw: unknown, field: 'title' | 'body', max: number): { ar: string; en: string } {
  if (!isObject(raw)) throw badMessage(`"${field}" needs both ar and en`);
  for (const k of Object.keys(raw)) if (k !== 'ar' && k !== 'en') throw badMessage(`"${field}" has an unknown language "${k}"`);
  const out = { ar: '', en: '' };
  for (const lang of ['ar', 'en'] as const) {
    const v = raw[lang];
    if (typeof v !== 'string') throw badMessage(`"${field}.${lang}" is required`);
    const text = v.trim();
    const length = [...text].length;
    if (length < 1) throw badMessage(`"${field}.${lang}" is required`);
    if (length > max) throw badMessage(`"${field}.${lang}" is at most ${max} characters`);
    out[lang] = text;
  }
  return out;
}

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
  return { title: bothLanguages(raw.title, 'title', TITLE_MAX), body: bothLanguages(raw.body, 'body', BODY_MAX), linkKind };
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

/** The language a recipient is written to: their own, else Arabic (the academy's primary). */
export function textFor(message: AnnouncementMessage, locale: string | null | undefined): { title: string; body: string } {
  const lang = locale === 'en' ? 'en' : 'ar';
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
