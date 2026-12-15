import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { fill, useText } from '@/features/admin/copy'
import { westernDigits } from '@/features/chat/chatView'
import type { CampaignSchedule, ScheduleInput, ScheduleMode } from './api'
import { A } from './copy'

/** Scheduling helpers (contract phase 4). The server is the authority on every rule; the client only explains early. */

export const MIN_AHEAD_MINUTES = 5
export const MAX_AHEAD_DAYS = 180

export interface ScheduleDraft {
  mode: ScheduleMode
  date: string
  time: string
  accept: boolean
}
export const NOW_SCHEDULE: ScheduleDraft = { mode: 'now', date: '', time: '', accept: false }

const pad = (n: number) => String(n).padStart(2, '0')

/** The admin's own zone: the zone a "date and time" entry means. */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** '2026-12-20' + '18:00' typed in the browser's zone -> '2026-12-20T18:00:00+02:00'. */
export function toIsoWithOffset(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null
  const d = new Date(`${date}T${time}:00`)
  if (Number.isNaN(d.getTime())) return null
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return `${date}T${time}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** An ISO moment back into the date and time inputs, in the browser's zone. */
export function fromIso(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { date: '', time: '' }
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}

export function draftFromSchedule(s: CampaignSchedule | null | undefined): ScheduleDraft {
  if (!s || s.mode === 'now') return NOW_SCHEDULE
  if (s.mode === 'at' && s.at) return { mode: 'at', ...fromIso(s.at), accept: Boolean(s.acceptQuietShift) }
  return { mode: 'local', date: s.localDate ?? '', time: s.localTime ?? '', accept: false }
}

/** Mode local: the fixed quiet window 00:00-07:59 is refused. */
export function inQuietHours(time: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(time)
  return m !== null && Number(m[1]) < 8
}

export type Timing = 'ok' | 'soon' | 'far'
/** Mode at only: the moment's distance from now. (Mode local is judged by the server, per zone.) */
export function atTiming(iso: string, now = Date.now()): Timing {
  const t = new Date(iso).getTime()
  if (t - now < MIN_AHEAD_MINUTES * 60_000) return 'soon'
  if (t - now > MAX_AHEAD_DAYS * 86_400_000) return 'far'
  return 'ok'
}

export interface Built {
  /** The schedule for the request: undefined = send now. */
  input: ScheduleInput | undefined
  complete: boolean
  quiet: boolean
  timing: Timing
}

/** acceptQuietShift is added only at send time, from the explicit checkbox. */
export function buildSchedule(d: ScheduleDraft, withAccept = false): Built {
  if (d.mode === 'now') return { input: undefined, complete: true, quiet: false, timing: 'ok' }
  if (d.mode === 'at') {
    const at = toIsoWithOffset(d.date, d.time)
    if (!at) return { input: undefined, complete: false, quiet: false, timing: 'ok' }
    return { input: { mode: 'at', at, ...(withAccept && d.accept ? { acceptQuietShift: true } : {}) }, complete: true, quiet: false, timing: atTiming(at) }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !/^\d{2}:\d{2}$/.test(d.time)) return { input: undefined, complete: false, quiet: false, timing: 'ok' }
  return { input: { mode: 'local', localDate: d.date, localTime: d.time }, complete: true, quiet: inQuietHours(d.time), timing: 'ok' }
}

export type ScheduleErrorKind = 'invalid' | 'quiet' | 'shift' | 'notScheduled' | 'notFound' | null
export function scheduleErrorKind(e: unknown): ScheduleErrorKind {
  if (!(e instanceof ApiError)) return null
  if (e.code.endsWith('ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED')) return 'shift'
  if (e.code.endsWith('ANNOUNCEMENT_QUIET_HOURS')) return 'quiet'
  if (e.code.endsWith('ANNOUNCEMENT_SCHEDULE_INVALID')) return 'invalid'
  if (e.code.endsWith('ANNOUNCEMENT_NOT_SCHEDULED')) return 'notScheduled'
  if (e.code.endsWith('ANNOUNCEMENT_NOT_FOUND') || e.status === 404) return 'notFound'
  return null
}

/** How many recipients the 409 says would be moved to 08:00. */
export function quietShiftedFrom(e: unknown): number {
  const d = e instanceof ApiError ? (e.detail as { quietShifted?: number } | null | undefined) : null
  return typeof d?.quietShifted === 'number' ? d.quietShifted : 0
}

/** '6:00 PM' / '18:00' for a wall-clock time, '20 Dec' for a date: no zone involved, so format as UTC. */
function useWallFormat() {
  const { locale } = useI18n()
  const tag = locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB'
  return {
    time: (hhmm: string) => westernDigits(new Intl.DateTimeFormat(locale === 'ar' ? tag : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`1970-01-01T${hhmm}:00Z`))),
    date: (ymd: string) => westernDigits(new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`))),
  }
}

/** One moment, with the viewer's own zone named (an admin reads it in the zone she typed it in). */
export function useMomentFormat() {
  const { locale } = useI18n()
  const tag = locale === 'ar' ? 'ar-u-nu-latn' : 'en-GB'
  return (iso: string) =>
    westernDigits(new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso)))
}

/** "6:00 PM in each recipient's own time zone on 20 Dec" or "20 Dec 2026, 6:00 PM GMT+2". */
export function useWhenText() {
  const tx = useText()
  const wall = useWallFormat()
  const moment = useMomentFormat()
  return (s: { mode: ScheduleMode; at?: string | null; localDate?: string | null; localTime?: string | null; fireAt?: string | null }): string => {
    if (s.mode === 'local' && s.localDate && s.localTime) return fill(tx(A.whenLocalLine), { time: wall.time(s.localTime), date: wall.date(s.localDate) })
    const iso = s.at ?? s.fireAt
    return iso ? moment(iso) : ''
  }
}

const ZONE_AR: Record<string, string> = {
  'Africa/Cairo': 'القاهرة', 'Asia/Dubai': 'دبي', 'Asia/Riyadh': 'الرياض', 'Asia/Kuwait': 'الكويت', 'Asia/Qatar': 'الدوحة',
  'Asia/Bahrain': 'المنامة', 'Asia/Muscat': 'مسقط', 'Asia/Baghdad': 'بغداد', 'Asia/Amman': 'عمّان', 'Asia/Beirut': 'بيروت',
  'Asia/Damascus': 'دمشق', 'Africa/Casablanca': 'الدار البيضاء', 'Africa/Tunis': 'تونس', 'Africa/Algiers': 'الجزائر',
  'Africa/Tripoli': 'طرابلس', 'Africa/Khartoum': 'الخرطوم', 'Europe/London': 'لندن', 'Europe/Paris': 'باريس', 'Europe/Berlin': 'برلين',
  'Europe/Istanbul': 'إسطنبول', 'Asia/Karachi': 'كراتشي', 'America/New_York': 'نيويورك', 'America/Toronto': 'تورنتو',
  'America/Chicago': 'شيكاغو', 'America/Los_Angeles': 'لوس أنجلوس', 'Australia/Sydney': 'سيدني', 'Asia/Kuala_Lumpur': 'كوالالمبور',
}
/** A zone's display name: a known Arabic city name in Arabic, else the IANA city ('Asia/Dubai' -> 'Dubai'). */
export function zoneName(zone: string, locale: 'ar' | 'en'): string {
  if (locale === 'ar' && ZONE_AR[zone]) return ZONE_AR[zone]!
  return zone.split('/').pop()!.replace(/_/g, ' ')
}
