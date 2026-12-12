import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ACADEMY_ZONE, academyWallClockToIso, clock12In, isoToAcademyWallClock, zoneLabel } from '@/core/time/academyTime'
import { dayPartOf, type DayPart } from '@/shared/components/SlotPicker'
import '@/shared/components/slot-picker.css'
import './trial-time-picker.css'

/**
 * The trial desk's time picker. A teacher's time is flexible: a start is closed only when the teacher already has a
 * lesson overlapping it. So:
 *   - every day is a button and every day can be chosen -- a day with no lessons is fully open, and any day further
 *     out can be reached with the date box;
 *   - the day's times are all shown; a closed one is greyed and says WHY (it overlaps the lesson at 10:00-10:30);
 *   - the teacher's lessons of the day are listed, so the person booking sees what closes a time;
 *   - any exact minute can be typed (the grid is only a convenience), and is checked against the same lessons.
 * The server re-checks on save; the database's no-double-booking rule has the last word.
 */

type Pair = { en: string; ar: string }

export interface TrialDayDto {
  date: string
  dayOff: boolean
  usualHours: Array<{ start: string; end: string }>
  busy: Array<{ startsAt: string; endsAt: string; kind: string }>
  times: Array<{ startsAt: string; free: boolean }>
}

export const PICKER_COPY = {
  day: { en: 'Day', ar: 'اليوم' },
  otherDay: { en: 'Another day', ar: 'يوم آخر' },
  morning: { en: 'Morning', ar: 'الصباح' },
  afternoon: { en: 'Afternoon', ar: 'بعد الظهر' },
  evening: { en: 'Evening', ar: 'المساء' },
  loading: { en: 'Loading the teacher’s times…', ar: 'جارٍ تحميل أوقات المعلم…' },
  allOpen: { en: 'No lessons this day: every time is open.', ar: 'لا توجد حصص في هذا اليوم: كل الأوقات متاحة.' },
  booked: { en: 'Already booked this day', ar: 'محجوز بالفعل في هذا اليوم' },
  bookedItem: { en: '{from}–{to} ({kind})', ar: '{from}–{to} ({kind})' },
  kindTrial: { en: 'trial', ar: 'حصة تجريبية' },
  kindLesson: { en: 'lesson', ar: 'حصة' },
  closedWhy: { en: 'Closed: overlaps the lesson at {from}–{to}', ar: 'مغلق: يتداخل مع حصة {from}–{to}' },
  exact: { en: 'Or type the exact start time', ar: 'أو اكتب وقت البدء بالدقيقة' },
  exactClosed: { en: 'That time overlaps the lesson at {from}–{to}. Choose a time that does not.', ar: 'هذا الوقت يتداخل مع حصة {from}–{to}. اختر وقتًا لا يتداخل.' },
  exactPast: { en: 'That time has already passed.', ar: 'هذا الوقت فات.' },
  usualHours: { en: 'Usual hours on record: {hours}. They do not limit booking.', ar: 'ساعات العمل المسجّلة: {hours}. لا تقيّد الحجز.' },
  dayOff: { en: 'Marked as a day off. It does not limit booking.', ar: 'مسجّل كيوم إجازة. لا يقيّد الحجز.' },
  empty: { en: 'No times left on this day (it has passed).', ar: 'لا توجد أوقات متبقية في هذا اليوم (انتهى اليوم).' },
} satisfies Record<string, Pair>

const PARTS: DayPart[] = ['morning', 'afternoon', 'evening']

/** "Mon 14 Dec" / "الاثنين ١٤ ديسمبر" from a calendar day (YYYY-MM-DD) -- always a real date. */
export function dayLabel(date: string, locale: 'ar' | 'en'): string {
  const at = new Date(`${date}T12:00:00Z`)
  if (Number.isNaN(at.getTime())) return date
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at)
}

export function TrialTimePicker({
  days,
  onFrom,
  value,
  onChange,
  loading,
  duration,
  label,
  zone = ACADEMY_ZONE,
}: {
  days: TrialDayDto[]
  onFrom: (date: string) => void
  value: string | null
  onChange: (iso: string) => void
  loading: boolean
  /** The trial's length in minutes: a start is closed when [start, start + length) overlaps a lesson. */
  duration: number
  /** The picker's accessible name. */
  label: string
  zone?: string
}) {
  const { locale } = useI18n()
  const tx = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  const id = useId()
  const [picked, setPicked] = useState<string | null>(null)
  const chosenDay = value ? isoToAcademyWallClock(value, zone).date : null
  const active = picked && days.some((d) => d.date === picked) ? picked : chosenDay && days.some((d) => d.date === chosenDay) ? chosenDay : days[0]?.date ?? null
  const day = days.find((d) => d.date === active) ?? null
  const clock = (iso: string) => clock12In(iso, zone, locale)
  const kindName = (kind: string) => tx(kind === 'trial' ? PICKER_COPY.kindTrial : PICKER_COPY.kindLesson)
  const closedBy = (iso: string, minutes: number) => {
    const start = new Date(iso).getTime()
    return day?.busy.find((b) => start < new Date(b.endsAt).getTime() && start + minutes * 60_000 > new Date(b.startsAt).getTime()) ?? null
  }
  const [exact, setExact] = useState('')
  const exactIso = day && /^\d{2}:\d{2}$/.test(exact) ? academyWallClockToIso(day.date, exact, zone) : null
  if (loading) return <p className="ts-muted sp-wait" role="status">{tx(PICKER_COPY.loading)}</p>
  if (!day) return null

  return (
    <div className="sp ttp" role="group" aria-label={label}>
      <div className="sp-days" role="radiogroup" aria-label={tx(PICKER_COPY.day)}>
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            role="radio"
            aria-checked={d.date === active}
            className={`sp-chip sp-day${chosenDay === d.date ? ' sp-day--has-choice' : ''}`}
            data-day={d.date}
            onClick={() => { setPicked(d.date); setExact('') }}
          >
            {dayLabel(d.date, locale)}
          </button>
        ))}
      </div>
      <label className="ttp-other" htmlFor={`${id}-date`}>
        <span className="ts-muted">{tx(PICKER_COPY.otherDay)}</span>
        <input
          id={`${id}-date`}
          className="input"
          type="date"
          dir="ltr"
          value={active ?? ''}
          onChange={(e) => {
            if (!e.target.value) return
            setPicked(e.target.value)
            setExact('')
            if (!days.some((d) => d.date === e.target.value)) onFrom(e.target.value)
          }}
        />
      </label>

      {day.dayOff && <p className="ts-muted ttp-note">{tx(PICKER_COPY.dayOff)}</p>}
      {day.usualHours.length > 0 && (
        <p className="ts-muted ttp-note">
          {tx(PICKER_COPY.usualHours).replace('{hours}', day.usualHours.map((h) => `${h.start}–${h.end}`).join(' · '))}
        </p>
      )}

      <div className="ttp-busy">
        <span className="sp-part__title">{tx(PICKER_COPY.booked)}</span>
        {day.busy.length === 0 ? (
          <p className="ts-muted ttp-note">{tx(PICKER_COPY.allOpen)}</p>
        ) : (
          <ul className="ttp-busy__list">
            {day.busy.map((b) => (
              <li key={b.startsAt} dir="ltr">
                {tx(PICKER_COPY.bookedItem).replace('{from}', clock(b.startsAt)).replace('{to}', clock(b.endsAt)).replace('{kind}', kindName(b.kind))}
              </li>
            ))}
          </ul>
        )}
      </div>

      {day.times.length === 0 && <p className="ts-muted sp-empty">{tx(PICKER_COPY.empty)}</p>}
      {PARTS.map((part) => {
        const inPart = day.times.filter((t) => dayPartOf(clock24(t.startsAt, zone)) === part)
        if (inPart.length === 0) return null
        return (
          <div className="sp-part" key={part}>
            <span className="sp-part__title">{tx(PICKER_COPY[part])}</span>
            <div className="sp-times" role="radiogroup" aria-label={tx(PICKER_COPY[part])}>
              {inPart.map((t) => {
                return (
                  <button
                    key={t.startsAt}
                    type="button"
                    role="radio"
                    aria-checked={t.startsAt === value}
                    aria-disabled={!t.free}
                    disabled={!t.free}
                    className={`sp-chip sp-time${t.free ? '' : ' ttp-closed'}`}
                    data-slot={t.startsAt}
                    title={t.free ? undefined : closedTitle(day, t.startsAt, duration, tx, clock)}
                    onClick={() => { setExact(''); onChange(t.startsAt) }}
                  >
                    <span dir="ltr">{clock(t.startsAt)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}

      <div className="field ttp-exact">
        <label className="field__label" htmlFor={`${id}-exact`}>{tx(PICKER_COPY.exact)}</label>
        <input
          id={`${id}-exact`}
          className="input"
          type="time"
          dir="ltr"
          value={exact}
          onChange={(e) => {
            setExact(e.target.value)
            const iso = academyWallClockToIso(day.date, e.target.value, zone)
            if (iso) onChange(iso)
          }}
        />
        {exactIso && (() => {
          if (new Date(exactIso).getTime() <= Date.now()) return <p className="field__error" role="alert">{tx(PICKER_COPY.exactPast)}</p>
          const hit = closedBy(exactIso, duration)
          return hit ? (
            <p className="field__error" role="alert">
              {tx(PICKER_COPY.exactClosed).replace('{from}', clock(hit.startsAt)).replace('{to}', clock(hit.endsAt))}
            </p>
          ) : null
        })()}
      </div>
      <p className="sp-zone">{locale === 'ar' ? `الأوقات ${zoneLabel(zone, locale)}` : `Times shown in ${zoneLabel(zone, locale)}`}</p>
    </div>
  )
}

function clock24(iso: string, zone: string): string {
  return isoToAcademyWallClock(iso, zone).time
}

function closedTitle(day: TrialDayDto, iso: string, minutes: number, tx: (p: Pair) => string, clock: (iso: string) => string): string {
  const start = new Date(iso).getTime()
  const hit = day.busy.find((b) => start < new Date(b.endsAt).getTime() && new Date(b.startsAt).getTime() < start + minutes * 60_000)
  return hit ? tx(PICKER_COPY.closedWhy).replace('{from}', clock(hit.startsAt)).replace('{to}', clock(hit.endsAt)) : tx(PICKER_COPY.booked)
}
