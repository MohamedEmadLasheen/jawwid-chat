import { useI18n } from '@/core/i18n/I18nProvider'
import { withSubject } from '@/features/subjects/copy'
import { ACADEMY_ZONE, clock12In } from '@/core/time/academyTime'
import { Badge } from '@/shared/components/Badge'
import { Icon } from '@/shared/components/Icon'
import type { CalendarDay, CalendarLesson, CalendarTeacher } from './api'
import { CATEGORY_LABEL, KIND_LABEL, S, dayLabel, groupLabel, hoursOf, joinList, notTaught, percentOf, statusOf, studentsCount, useScheduleText } from './copy'
import { dayOfLesson } from './issues'
import { swatchClass } from './palette'
import { minuteOfDay } from './viewState'

/**
 * The lesson block's shared pieces: what a lesson says (name, marks, spoken label) and how it is drawn. A lesson
 * says its state by shape, never by hue alone (the hue is the supervisor's, PD-38):
 *   booked        a solid fill with an edge at its start
 *   trial         a dashed edge all round
 *   make-up       a small mark after the name
 *   paused        muted, with a pause mark
 *   moved away / called off   muted, its time struck through
 *   payment hold  an urgent edge
 *   over          greyed text
 *   outside working hours   a dark dot
 *   clash         an orange ring
 *   needs a substitute (teacher on leave)   a ghost: dashed urgent outline
 * The day itself is DayBoard (teachers by half-hours, one scroller); the phone week is PhoneWeek and the week and
 * month are Board. Every time is on the 12-hour clock (clock12In / hour12Label).
 */

/** The narrowest an hour may be: a half-hour lesson keeps room for its name and its start. */
export const DAY_HOUR_PX = 96

/** The hours shown: the earliest working hour (or lesson) to the latest end plus 30 minutes. */
export function hourRange(days: CalendarDay[], lessons: CalendarLesson[]): { lo: number; hi: number } {
  let lo = Infinity
  let hi = -Infinity
  const see = (from: string, to: string, day: string) => {
    lo = Math.min(lo, minuteOfDay(from, day))
    hi = Math.max(hi, minuteOfDay(to, day))
  }
  for (const d of days) for (const [a, b] of [...d.shift, ...d.work]) see(a, b, d.day)
  for (const l of lessons) see(l.startsAt, l.endsAt, dayOfLesson(l))
  // Nothing to place: the academy's usual afternoon and evening.
  if (!Number.isFinite(lo)) return { lo: 12 * 60, hi: 21 * 60 }
  return { lo: Math.floor(lo / 60) * 60, hi: Math.min(1440, Math.ceil((hi + 30) / 30) * 30) }
}

type Tx = ReturnType<typeof useScheduleText>

/** PD-94: a group (or course) lesson: ONE block for all its students, drawn in its own shape and colour. */
export function isGroupLesson(l: CalendarLesson): boolean {
  return l.kind === 'group' || (!l.anonymous && !!l.group)
}

/** A group lesson's name and student count; null for any other lesson. */
export function groupOf(l: CalendarLesson): { name: string; count: number } | null {
  if (l.anonymous || !isGroupLesson(l)) return null
  if (l.group && typeof l.group === 'object') return { name: l.group.name, count: l.group.studentCount }
  return l.groupName != null ? { name: l.groupName, count: l.studentCount ?? 0 } : null
}

export function lessonName(l: CalendarLesson, tx: Tx, locale: 'ar' | 'en' = tx({ en: 'en', ar: 'ar' }) as 'ar' | 'en'): string {
  if (l.anonymous) return tx(S.booked)
  const g = groupOf(l)
  if (g) return groupLabel(g.name, g.count, locale)
  return withSubject(l.learner?.name ?? l.prospect?.name ?? tx(S.booked), l.subject)
}

/** The name a narrow block has room for: the first name ("Abd al-", "Abu" keep the word after them). */
export function shortName(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length < 2) return name
  const joined = /^(عبد|عبدال|أبو|ابو|abd|abu|el|al)$/i.test(parts[0]!) ? 2 : 1
  return parts.slice(0, joined).join(' ')
}

/** "5:30": a start for a narrow block, the hour and minutes only (the axis says morning or evening). */
export function clockShort(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: ACADEMY_ZONE, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso))
  const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${pick('hour')}:${pick('minute')}`
}

/** "1:00 PM – 2:00 PM", on the academy's clock. */
export function lessonTime(l: { startsAt: string; endsAt: string }, locale: 'ar' | 'en'): string {
  return `${clock12In(l.startsAt, ACADEMY_ZONE, locale)} – ${clock12In(l.endsAt, ACADEMY_ZONE, locale)}`
}

/** "Back 22 Dec": on a paused lesson, the day the student returns (null when there is none or the viewer may not know). */
export function backLabel(l: CalendarLesson, tx: Tx, locale: 'ar' | 'en'): string | null {
  if (l.anonymous || l.status !== 'paused' || !l.pause?.returnOn) return null
  return tx(S.backOn, { date: dayLabel(l.pause.returnOn, locale, { day: 'numeric', month: 'short' }) })
}

/**
 * The marks on a lesson, as icons: paused (pause), make-up (history), payment hold (lock) and the blue "returning"
 * badge. Status is never colour alone: each is a shape.
 */
export function LessonMarks({ l, size = 12 }: { l: CalendarLesson; size?: number }) {
  const returning = !l.anonymous && !!l.returning
  const group = isGroupLesson(l)
  const any = group || l.status === 'paused' || l.kind === 'makeup' || (!l.anonymous && l.suspendedFor === 'payment') || returning
  if (!any) return null
  return (
    <span className="sc-lesson__marks" aria-hidden="true">
      {group && <Icon name="users" size={size} />}
      {l.status === 'paused' && <Icon name="pause" size={size} />}
      {l.kind === 'makeup' && <Icon name="history" size={size} />}
      {!l.anonymous && l.suspendedFor === 'payment' && <Icon name="lock" size={size} />}
      {returning && <span className="sc-return"><Icon name="userCheck" size={size - 1} /></span>}
    </span>
  )
}

/** What a lesson block says to a screen reader and in its tooltip: who, when, its state. */
export function lessonLabel(
  l: CalendarLesson,
  tx: Tx,
  locale: 'ar' | 'en',
  miss = false,
  flags: { clash?: boolean; uncovered?: boolean } = {},
): string {
  const parts = [lessonName(l, tx, locale), lessonTime(l, locale), tx(statusOf(l))]
  if (isGroupLesson(l)) parts.push(tx(S.groupLesson))
  if (l.kind === 'makeup') parts.push(tx(KIND_LABEL.makeup))
  if (!l.anonymous && l.suspendedFor === 'payment') parts.push(tx(S.paymentHold))
  const back = backLabel(l, tx, locale)
  if (back) parts.push(back)
  if (!l.anonymous && l.returning) parts.push(tx(S.returning))
  if (l.outsideShift) parts.push(tx(S.outsideMark))
  if (flags.clash) parts.push(tx(S.clash))
  if (flags.clash && !l.anonymous && l.studentClash) parts.push(tx(S.studentClash))
  if (flags.uncovered) parts.push(tx(S.needsSubstitute))
  if (miss) parts.push(tx(S.otherBooking))
  return joinList(parts, locale)
}

/** The classes that draw a lesson's state as a shape. */
export function lessonClasses(l: CalendarLesson, o: { miss: boolean; past: boolean; clash: boolean; uncovered: boolean }): string {
  return [
    'sc-lesson',
    // A group lesson wears its own colour (sc-lesson--group), never a supervisor's.
    o.miss ? 'sc-c-none sc-lesson--other' : isGroupLesson(l) ? 'sc-c-group' : swatchClass(l.colorKey),
    isGroupLesson(l) ? 'sc-lesson--group' : '',
    `sc-lesson--${l.status}`,
    l.kind === 'makeup' ? 'sc-lesson--makeup' : '',
    notTaught(l) ? 'sc-lesson--not-taught' : '',
    l.outsideShift ? 'sc-lesson--outside' : '',
    !l.anonymous && l.suspendedFor === 'payment' ? 'sc-lesson--held' : '',
    o.past ? 'sc-lesson--past' : '',
    o.clash ? 'sc-lesson--clash' : '',
    o.uncovered ? 'sc-lesson--ghost' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function TeacherHead({
  t,
  absent,
  onLeave,
  uncovered = 0,
  outsideDays = 0,
}: {
  t: CalendarTeacher
  absent?: boolean
  onLeave?: boolean
  /** Lessons in the teacher's leave that need a substitute: one red count, here. */
  uncovered?: number
  /** The week: days with lessons outside working hours, said once for the teacher. */
  outsideDays?: number
}) {
  const tx = useScheduleText()
  const { locale, number } = useI18n()
  const shift = t.category === 'full_shift' || t.category === 'part_shift'
  return (
    <div className="sc-row__head" role="rowheader">
      <span className="sc-row__name" dir="auto">{t.name}</span>
      <span className="sc-row__sub">
        {absent || onLeave ? (
          <Badge tone="neutral">{tx(S.onLeave)}</Badge>
        ) : outsideDays > 0 ? null : shift ? (
          tx(CATEGORY_LABEL[t.category])
        ) : (
          // "0 h booked" on every idle row is noise: the hours are said only when there are some.
          t.totals.bookedMinutes > 0
            ? joinList([tx(CATEGORY_LABEL[t.category]), tx(S.hourlyBooked, { h: hoursOf(t.totals.bookedMinutes, locale) })], locale)
            : tx(CATEGORY_LABEL[t.category])
        )}
        {uncovered > 0 && (
          <span className="count count--urgent" title={tx(S.withoutTeacher, { n: number(uncovered) })}>
            {number(uncovered)}
            <span className="sr-only"> {tx(S.withoutTeacher, { n: '' })}</span>
          </span>
        )}
        {outsideDays > 0 && <span className="sc-mark sc-mark--outside">{tx(S.outsideDays, { n: number(outsideDays) })}</span>}
      </span>
      {t.category === 'unset' && (
        <span className="sc-nohours" role="note">
          <Icon name="alert" size={14} />
          {tx(S.noHoursWarn)}
        </span>
      )}
      <span className="sc-row__figure" title={tx(S.utilization)}>{shift ? percentOf(t.utilization, locale) : '—'}</span>
    </div>
  )
}

export function lessonsByTeacherDay(lessons: CalendarLesson[]): Map<string, CalendarLesson[]> {
  const out = new Map<string, CalendarLesson[]>()
  for (const l of lessons) {
    const k = `${l.teacherId}|${dayOfLesson(l)}`
    const list = out.get(k)
    if (list) list.push(l)
    else out.set(k, [l])
  }
  return out
}

/** The count alone ("6 طلاب"), for a narrow block that has no room for the group's name. */
export function groupCountLabel(l: CalendarLesson, locale: 'ar' | 'en'): string | null {
  const g = groupOf(l)
  return g ? studentsCount(g.count, locale) : null
}
