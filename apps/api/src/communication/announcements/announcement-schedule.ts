import { CommError, CommErrorCode } from '../../platform/errors';
import { ACADEMY_ZONE } from '../../platform/time-zone';

/**
 * PD-72 phase 4: the pure rules of a scheduled announcement. No database, no clock (the caller passes `now`):
 * unit-tested on their own (test/unit/announcements).
 *
 * Quiet hours of an announcement are FIXED: 00:00 up to (not including) 08:00 in the recipient's local time.
 * A recipient's own stricter window is still applied afterwards by the notification pipeline at emit time.
 */
export const QUIET_END_MINUTE = 8 * 60;
/** A scheduled moment must be at least this far ahead of the save. */
export const MIN_LEAD_MS = 5 * 60_000;
/** ... and at most this far (180 days). */
export const MAX_AHEAD_MS = 180 * 24 * 3_600_000;
/** A fire within this long after a recipient's due instant is on time: it keeps the exact due instant. */
export const ON_TIME_GRACE_MS = 2 * 60_000;
export const FALLBACK_ZONE = ACADEMY_ZONE;

export type ScheduleMode = 'now' | 'at' | 'local';

export interface ScheduleInput {
  mode: ScheduleMode;
  /** mode 'at': the instant. */
  at?: Date;
  /** mode 'local': the chosen local date and time. */
  localDate?: string;
  localTime?: string;
  acceptQuietShift: boolean;
}

const bad = (why: string) => new CommError(CommErrorCode.ANNOUNCEMENT_SCHEDULE_INVALID, `schedule: ${why}`, 400);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** An ISO instant must carry its offset (Z or +hh:mm): a bare local time is ambiguous. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** `{ mode, at?, localDate?, localTime?, acceptQuietShift? }`; absent = send now. Unknown fields are refused. */
export function parseSchedule(raw: unknown): ScheduleInput {
  if (raw === undefined || raw === null) return { mode: 'now', acceptQuietShift: false };
  if (!isObject(raw)) throw bad('must be an object');
  for (const k of Object.keys(raw)) {
    if (!['mode', 'at', 'localDate', 'localTime', 'acceptQuietShift'].includes(k)) throw bad(`unknown field "${k}"`);
  }
  const mode = raw.mode;
  if (mode !== 'now' && mode !== 'at' && mode !== 'local') throw bad('mode must be now, at or local');
  const accept = raw.acceptQuietShift;
  if (accept !== undefined && typeof accept !== 'boolean') throw bad('acceptQuietShift must be true or false');
  const acceptQuietShift = accept === true;
  if (mode === 'now') {
    if (raw.at !== undefined || raw.localDate !== undefined || raw.localTime !== undefined) throw bad('mode now takes no date or time');
    return { mode, acceptQuietShift };
  }
  if (mode === 'at') {
    if (raw.localDate !== undefined || raw.localTime !== undefined) throw bad('mode at takes "at" only');
    if (typeof raw.at !== 'string' || !INSTANT.test(raw.at)) throw bad('"at" must be an ISO time with its offset, e.g. 2026-12-20T18:00:00+02:00');
    const at = new Date(raw.at);
    if (Number.isNaN(at.getTime())) throw bad('"at" is not a real time');
    return { mode, at, acceptQuietShift };
  }
  if (raw.at !== undefined) throw bad('mode local takes localDate and localTime only');
  const m = typeof raw.localDate === 'string' ? DATE.exec(raw.localDate) : null;
  if (!m || !isRealDate(Number(m[1]), Number(m[2]), Number(m[3]))) throw bad('"localDate" must be a real date as YYYY-MM-DD');
  if (typeof raw.localTime !== 'string' || !TIME.test(raw.localTime)) throw bad('"localTime" must be HH:mm (24 hours)');
  return { mode, localDate: raw.localDate as string, localTime: raw.localTime, acceptQuietShift };
}

function isRealDate(y: number, mo: number, d: number): boolean {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** Local-time mode with a chosen time inside 00:00-07:59: refused (400 COMM.ANNOUNCEMENT_QUIET_HOURS). */
export function assertLocalTimeNotQuiet(localTime: string): void {
  const [h, mi] = localTime.split(':').map(Number) as [number, number];
  if (h * 60 + mi < QUIET_END_MINUTE) {
    throw new CommError(
      CommErrorCode.ANNOUNCEMENT_QUIET_HOURS,
      'announcements are never delivered between 00:00 and 08:00 in the recipient\'s local time; choose 08:00 or later',
      400,
    );
  }
}

/** The instant must be 5 minutes to 180 days ahead of `now`. */
export function assertWithinWindow(at: Date, now: Date): void {
  const ahead = at.getTime() - now.getTime();
  if (ahead < MIN_LEAD_MS) throw bad('the time must be at least 5 minutes from now');
  if (ahead > MAX_AHEAD_MS) throw bad('the time must be within 180 days from now');
}

// ---------------------------------------------------------------------------
// Time zones (Intl only, no fixed offsets, DST safe)
// ---------------------------------------------------------------------------

interface Fields { y: number; mo: number; d: number; h: number; mi: number; s: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
function fieldsIn(at: Date, zone: string): Fields {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute), s: Number(p.second) };
}

/** True when this is a zone Intl knows. */
export function isKnownZone(zone: string): boolean {
  try {
    fieldsIn(new Date(0), zone);
    return true;
  } catch {
    return false;
  }
}

/** The zone to use for a recipient: their own when valid, else Cairo. */
export function zoneOrFallback(zone: string | null | undefined): { zone: string; fallback: boolean } {
  return zone && isKnownZone(zone) ? { zone, fallback: false } : { zone: FALLBACK_ZONE, fallback: true };
}

/** Offset of `zone` from UTC at `at`, in ms (whole seconds). */
function offsetMs(at: Date, zone: string): number {
  const f = fieldsIn(at, zone);
  return Date.UTC(f.y, f.mo - 1, f.d, f.h, f.mi, f.s) - Math.floor(at.getTime() / 1000) * 1000;
}

/** Minutes since local midnight of `at` in `zone`. */
export function localMinutes(at: Date, zone: string): number {
  const f = fieldsIn(at, zone);
  return f.h * 60 + f.mi;
}

/** The local calendar date ('YYYY-MM-DD') of `at` in `zone`. */
export function localDateOf(at: Date, zone: string): string {
  const f = fieldsIn(at, zone);
  return `${String(f.y).padStart(4, '0')}-${String(f.mo).padStart(2, '0')}-${String(f.d).padStart(2, '0')}`;
}

/**
 * The instant at which the wall clock of `zone` reads `date` `time`. DST safe: a time that does not exist (spring-forward gap)
 * lands just after the gap; a time that happens twice (autumn fold) takes the first.
 */
export function zonedInstant(date: string, time: string, zone: string): Date {
  const m = DATE.exec(date)!;
  const [h, mi] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), h, mi, 0);
  // The offsets in force a day before and a day after the wall time bracket any transition near it.
  const oa = offsetMs(new Date(wall - 86_400_000), zone);
  const ob = offsetMs(new Date(wall + 86_400_000), zone);
  const valid = [oa, ob].map((o) => wall - o).filter((t, i) => offsetMs(new Date(t), zone) === [oa, ob][i]);
  // Both valid = the clock repeats (autumn): the first. None = the clock skips (spring): just after the gap.
  const t = valid.length > 0 ? Math.min(...valid) : wall - oa;
  return new Date(t);
}

/** True when `at` is inside 00:00-07:59 of `zone`. */
export function isQuietLocal(at: Date, zone: string): boolean {
  return localMinutes(at, zone) < QUIET_END_MINUTE;
}

/** `at`, or 08:00 local of the same local day when `at` is inside the quiet hours. */
export function outOfQuiet(at: Date, zone: string): { at: Date; shifted: boolean } {
  if (!isQuietLocal(at, zone)) return { at, shifted: false };
  return { at: zonedInstant(localDateOf(at, zone), '08:00', zone), shifted: true };
}

// ---------------------------------------------------------------------------
// Delivery plan
// ---------------------------------------------------------------------------

export interface PlanInput {
  mode: ScheduleMode;
  sendAt: Date | null;
  localDate: string | null;
  localTime: string | null;
  /** The moment the plan is made (the fire time, or the save time for a preview). */
  now: Date;
}

export interface PlannedDelivery {
  /** The instant the item is scheduled at (before the recipient's own quiet hours, which the pipeline applies). */
  at: Date;
  zone: string;
  /** No known zone: Cairo used. */
  fallback: boolean;
  /** Moved to 08:00 local because the wanted moment was inside the quiet hours. */
  shifted: boolean;
  /** Local mode only: the chosen local time had already passed at `now`, so it goes as soon as allowed. */
  late: boolean;
}

/**
 * One recipient's delivery instant.
 *  - now:   `now` (the pipeline's own quiet hours apply; this module adds none).
 *  - at:    sendAt (or now when fired more than 2 minutes late), moved to 08:00 local if inside 00:00-07:59 local.
 *  - local: the chosen local date and time in the recipient's zone (unknown zone = Cairo). If that moment has already
 *           passed at `now` (fired late) it goes as soon as allowed: `now`, or 08:00 local when `now` is in the quiet hours.
 */
export function planDelivery(p: PlanInput, rawZone: string | null | undefined): PlannedDelivery {
  const { zone, fallback } = zoneOrFallback(rawZone);
  if (p.mode === 'now') return { at: p.now, zone, fallback, shifted: false, late: false };
  if (p.mode === 'at') {
    const onTime = p.now.getTime() - p.sendAt!.getTime() <= ON_TIME_GRACE_MS;
    const wanted = onTime ? p.sendAt! : p.now;
    const r = outOfQuiet(wanted, zone);
    return { at: r.at, zone, fallback, shifted: r.shifted, late: false };
  }
  const chosen = zonedInstant(p.localDate!, p.localTime!, zone);
  const late = p.now.getTime() - chosen.getTime() > ON_TIME_GRACE_MS;
  const r = outOfQuiet(late ? p.now : chosen, zone);
  return { at: r.at, zone, fallback, shifted: r.shifted, late };
}

/** The earliest delivery instant of a set of zones (mode local): when the worker has to fire. */
export function earliestLocalInstant(localDate: string, localTime: string, zones: Iterable<string | null | undefined>): Date {
  let best: Date | null = null;
  for (const z of zones) {
    const t = zonedInstant(localDate, localTime, zoneOrFallback(z).zone);
    if (!best || t < best) best = t;
  }
  return best ?? zonedInstant(localDate, localTime, FALLBACK_ZONE);
}

export interface ZoneBreakdown {
  /** Recipients per zone actually used (unknown ones counted under Africa/Cairo too). */
  perZone: Array<{ zone: string; recipients: number; fallback: number }>;
  /** Recipients with no known zone (delivered on Cairo time). */
  fallbackToCairo: number;
  /** Recipients moved to 08:00 local (mode at only; mode local refuses the quiet time). */
  quietShifted: number;
  /** Earliest and latest planned delivery instants (ISO) across the audience. */
  firstDeliveryAt: string | null;
  lastDeliveryAt: string | null;
}

/** Plans every recipient and counts them per zone, for the preview and for the save-time rules. */
export function summarize(p: PlanInput, zones: ReadonlyArray<string | null | undefined>): ZoneBreakdown {
  const per = new Map<string, { recipients: number; fallback: number }>();
  let fallbackToCairo = 0;
  let quietShifted = 0;
  let first: Date | null = null;
  let last: Date | null = null;
  for (const z of zones) {
    const d = planDelivery(p, z);
    const row = per.get(d.zone) ?? { recipients: 0, fallback: 0 };
    row.recipients += 1;
    if (d.fallback) {
      row.fallback += 1;
      fallbackToCairo += 1;
    }
    per.set(d.zone, row);
    if (d.shifted) quietShifted += 1;
    if (!first || d.at < first) first = d.at;
    if (!last || d.at > last) last = d.at;
  }
  return {
    perZone: [...per].map(([zone, v]) => ({ zone, ...v })).sort((a, b) => b.recipients - a.recipients || a.zone.localeCompare(b.zone)),
    fallbackToCairo,
    quietShifted,
    firstDeliveryAt: first ? first.toISOString() : null,
    lastDeliveryAt: last ? last.toISOString() : null,
  };
}
