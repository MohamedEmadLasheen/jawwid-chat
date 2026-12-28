import type { GroupAlert, GroupDetail, GroupMember, GroupSlot, PriceKind } from './api'

/** The rules the group page draws, kept apart from the screen so they are tested on their own. */

/**
 * The mark beside a student's price: "منحة" (grant) or "عرض" (offer) for a reduced or zero price. The server states
 * the kind; a price below the group's own that arrives unmarked is still marked here (zero is a grant, a cut is an
 * offer), so a lower price is never shown as if it were the full one.
 */
export function priceMark(m: Pick<GroupMember, 'priceKind' | 'priceMinor'>, groupPriceMinor: number): Exclude<PriceKind, 'normal'> | null {
  if (m.priceKind === 'grant' || m.priceKind === 'offer') return m.priceKind
  if (m.priceMinor < groupPriceMinor) return m.priceMinor === 0 ? 'grant' : 'offer'
  return null
}

/** One student left (or the server says so): the responsible supervisor decides; nothing is moved automatically. */
export function hasSingleStudentAlert(g: Pick<GroupDetail, 'members' | 'alerts' | 'closed'>): boolean {
  if (g.closed) return false
  if (g.alerts.some((a: GroupAlert) => a.kind === 'single_student')) return true
  return g.members.length === 1
}

/** The group has room for one more student (no maximum means no limit). */
export function hasRoom(g: Pick<GroupDetail, 'maxStudents' | 'members'>): boolean {
  return g.maxStudents == null || g.members.length < g.maxStudents
}

/** The minutes of a day as "5:30 م" / "5:30 PM" on the 12-hour clock. */
export function minuteLabel(minute: number, locale: 'ar' | 'en'): string {
  const h24 = Math.floor(minute / 60) % 24
  const m = minute % 60
  const h = h24 % 12 === 0 ? 12 : h24 % 12
  const suffix = h24 < 12 ? (locale === 'ar' ? 'ص' : 'AM') : locale === 'ar' ? 'م' : 'PM'
  return `${h}:${String(m).padStart(2, '0')} ${suffix}`
}

/** "HH:MM" from a time input to minutes of the day (null when it is not a time). */
export function minuteOf(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm)
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return v >= 0 && v < 1440 ? v : null
}

export function hhmmOf(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
}

/** Slots in the order a week reads (the academy's week starts on Saturday). */
export function sortSlots(slots: GroupSlot[]): GroupSlot[] {
  const order = (d: number) => (d + 1) % 7
  return [...slots].sort((a, b) => order(a.weekday) - order(b.weekday) || a.startMinute - b.startMinute)
}

/** A price typed as a decimal ("150.5") to minor units; null when it is not a non-negative amount. */
export function toMinor(text: string): number | null {
  const t = text.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100)
}
