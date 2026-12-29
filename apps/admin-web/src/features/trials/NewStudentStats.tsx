import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { FilterChips, type FilterOption } from '@/shared/components/FilterChips'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { ErrorState, LoadingState } from '@/shared/components/States'
import { journeyApi } from '@/features/journey/api'
import type { NewStudentCounts, NewStudentStatsDto } from './api'
import { trialKeys } from './api'
import { useNewStudentStats } from './hooks'
import { STATS } from './newStudentStatsCopy'
import { presetRange, signed, type DayRange, type RangePreset } from './newStudentStatsRange'
import './new-student-stats.css'

const TAGS = { ar: 'ar-EG-u-nu-latn', en: 'en-GB' } as const

/**
 * The numbers on top of "الطلاب الجدد": this month's new families and students,
 * one supervisor's, a chosen period against the one before it, and month by
 * month with a chart. A student counts once, in the month they joined (see
 * apps/api/src/new-students/new-students-stats.ts); students with no reliable
 * join day are shown apart, never in a month, and staff who may can set the day.
 * The server decides which families the viewer's numbers cover.
 */
export function NewStudentStats() {
  const { locale, number } = useI18n()
  const tx = (p: { en: string; ar: string }) => (locale === 'ar' ? p.ar : p.en)
  const [supervisorId, setSupervisorId] = useState('')
  const [preset, setPreset] = useState<RangePreset>('thisMonth')
  const [custom, setCustom] = useState<DayRange>({ from: '', to: '' })
  const [setting, setSetting] = useState<{ learnerId: string; name: string } | null>(null)
  // The academy's today, from the server's first answer: a quick range is worked out on it, never on this browser's clock.
  const [today, setToday] = useState<string | null>(null)

  const badCustom = preset === 'custom' && custom.from !== '' && custom.to !== '' && custom.from > custom.to
  const sent: DayRange =
    preset === 'thisMonth' || today === null
      ? preset === 'custom' && !badCustom && custom.from && custom.to ? custom : { from: '', to: '' }
      : preset === 'custom'
        ? badCustom || !custom.from || !custom.to ? { from: '', to: '' } : custom
        : presetRange(preset, today)

  const q = useNewStudentStats(sent.from, sent.to, supervisorId)
  const data = q.data
  useEffect(() => {
    if (data) setToday(data.today)
  }, [data])

  const presets: Array<FilterOption<RangePreset>> = [
    { value: 'thisMonth', label: tx(STATS.presetThisMonth) },
    { value: 'lastMonth', label: tx(STATS.presetLastMonth) },
    { value: 'last3Months', label: tx(STATS.presetLast3) },
    { value: 'thisYear', label: tx(STATS.presetThisYear) },
    { value: 'custom', label: tx(STATS.presetCustom) },
  ]
  const choosePreset = (next: RangePreset) => {
    // "Choose dates" starts from the period on screen, so one end can be moved.
    if (next === 'custom' && data) setCustom({ from: data.range.from, to: data.range.to })
    setPreset(next)
  }
  const supervisorOptions = useMemo(
    () => [{ value: '', label: tx(STATS.allSupervisors) }, ...(data?.supervisors ?? []).map((s) => ({ value: s.id, label: s.name }))],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data?.supervisors, locale],
  )

  const month = (m: string, short = false) =>
    new Intl.DateTimeFormat(TAGS[locale], short ? { month: 'short', year: '2-digit', timeZone: 'UTC' } : { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`))
  const day = (d: string) => new Intl.DateTimeFormat(TAGS[locale], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))
  const span = (r: DayRange) => `${day(r.from)} – ${day(r.to)}`

  return (
    <section className="sheet nss" aria-labelledby="nss-title">
      <header className="sheet__head">
        <h2 className="sheet__title" id="nss-title">{tx(STATS.title)}</h2>
      </header>

      <div className="nss__controls">
        <label className="nss__field nss__field--wide">
          <span className="field__label">{tx(STATS.supervisor)}</span>
          <SearchableSelect
            value={supervisorId}
            onValueChange={setSupervisorId}
            options={supervisorOptions}
            clearable={false}
            placeholder={tx(STATS.supervisorSearch)}
            aria-label={tx(STATS.supervisor)}
          />
        </label>
        <div className="nss__field nss__field--wide">
          <span className="field__label">{tx(STATS.period)}</span>
          <FilterChips options={presets} value={preset} onChange={choosePreset} label={tx(STATS.period)} />
        </div>
        {preset === 'custom' && (
          <div className="nss__dates">
            <label className="nss__field">
              <span className="field__label">{tx(STATS.from)}</span>
              <input className="input" type="date" dir="ltr" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            </label>
            <label className="nss__field">
              <span className="field__label">{tx(STATS.to)}</span>
              <input className="input" type="date" dir="ltr" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </label>
            {badCustom && <p className="field__error" role="alert">{tx(STATS.badRange)}</p>}
            {preset === 'custom' && !badCustom && (!custom.from || !custom.to) && <p className="nss__hint">{tx(STATS.needBoth)}</p>}
          </div>
        )}
      </div>

      {q.isLoading && !data ? (
        <LoadingState compact />
      ) : q.error ? (
        // A failed new question never leaves the old answer on screen as if it were the new one.
        <ErrorState error={q.error} onRetry={() => void q.refetch()} compact />
      ) : data ? (
        <div className={`nss__body${q.isPlaceholderData ? ' nss__body--stale' : ''}`} aria-busy={q.isFetching}>
          <ThisMonth data={data} tx={tx} number={number} />
          <Compare data={data} tx={tx} number={number} span={span} />
          <Monthly data={data} tx={tx} number={number} month={month} rtl={locale === 'ar'} />
          <Names data={data} tx={tx} day={day} />
          <Unknown data={data} tx={tx} number={number} onSet={(learnerId, name) => setSetting({ learnerId, name })} />
          <details className="nss__rule">
            <summary>{tx(STATS.ruleTitle)}</summary>
            <ul>
              <li>{tx(STATS.rule1)}</li>
              <li>{tx(STATS.rule2)}</li>
              <li>{tx(STATS.rule3)}</li>
              <li>{tx(STATS.rule4)}</li>
            </ul>
          </details>
        </div>
      ) : null}

      {setting && data && <SetJoinDateDialog target={setting} today={data.today} onClose={() => setSetting(null)} />}
    </section>
  )
}

type Tx = (p: { en: string; ar: string }) => string
type Num = (n: number) => string

/** Both numbers side by side: this month's new families and new students. */
function ThisMonth({ data, tx, number }: { data: NewStudentStatsDto; tx: Tx; number: Num }) {
  const tile = (label: string, now: number, last: number) => (
    <div className="nss-tile">
      <span className="nss-tile__label">{label}</span>
      <strong className="nss-tile__value">{number(now)}</strong>
      <span className="nss-tile__note">
        {tx(STATS.vsLastMonth)}: <bdi dir="ltr">{number(last)}</bdi> (<bdi dir="ltr">{signed(now - last)}</bdi>)
      </span>
    </div>
  )
  return (
    <div className="nss-block">
      <h3 className="nss-block__title">{tx(STATS.thisMonth)}</h3>
      <div className="nss-tiles">
        {tile(tx(STATS.families), data.thisMonth.families, data.lastMonth.families)}
        {tile(tx(STATS.students), data.thisMonth.students, data.lastMonth.students)}
      </div>
    </div>
  )
}

/** The chosen period against the period of the same length before it. */
function Compare({ data, tx, number, span }: { data: NewStudentStatsDto; tx: Tx; number: Num; span: (r: DayRange) => string }) {
  const row = (label: string, range: DayRange, c: NewStudentCounts) => (
    <tr>
      <th scope="row">
        {label}
        <span className="nss-table__sub">{span(range)}</span>
      </th>
      <td>{number(c.families)}</td>
      <td>{number(c.students)}</td>
    </tr>
  )
  return (
    <div className="nss-block">
      <h3 className="nss-block__title">{tx(STATS.compareTitle)}</h3>
      <div className="nss-scroll">
        <table className="nss-table">
          <thead>
            <tr>
              <th scope="col">{tx(STATS.period)}</th>
              <th scope="col">{tx(STATS.families)}</th>
              <th scope="col">{tx(STATS.students)}</th>
            </tr>
          </thead>
          <tbody>
            {row(tx(STATS.chosen), data.range, data.current)}
            {row(tx(STATS.before), data.previousRange, data.previous)}
            <tr className="nss-table__diff">
              <th scope="row">{tx(STATS.difference)}</th>
              <td><bdi dir="ltr">{signed(data.current.families - data.previous.families)}</bdi></td>
              <td><bdi dir="ltr">{signed(data.current.students - data.previous.students)}</bdi></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** The last months, as a chart and the table behind it (the table is the exact text of every bar). */
function Monthly({ data, tx, number, month, rtl }: { data: NewStudentStatsDto; tx: Tx; number: Num; month: (m: string, short?: boolean) => string; rtl: boolean }) {
  const rows = data.months
  return (
    <div className="nss-block">
      <h3 className="nss-block__title">{tx(STATS.monthsTitle)}</h3>
      <MonthChart months={rows} tx={tx} number={number} month={month} rtl={rtl} />
      <div className="nss-scroll">
        <table className="nss-table">
          <thead>
            <tr>
              <th scope="col">{tx(STATS.month)}</th>
              <th scope="col">{tx(STATS.families)}</th>
              <th scope="col">{tx(STATS.vsPrevMonth)}</th>
              <th scope="col">{tx(STATS.students)}</th>
              <th scope="col">{tx(STATS.vsPrevMonth)}</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((m, i, newestFirst) => {
              const before = newestFirst[i + 1]
              return (
                <tr key={m.month}>
                  <th scope="row">{month(m.month)}</th>
                  <td>{number(m.families)}</td>
                  <td>{before ? <bdi dir="ltr">{signed(m.families - before.families)}</bdi> : '—'}</td>
                  <td>{number(m.students)}</td>
                  <td>{before ? <bdi dir="ltr">{signed(m.students - before.students)}</bdi> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const COL = 52
const BAR = 18
const TOP = 18
const PLOT = 120
const FOOT = 26

/** Two bars a month (families, students) with their numbers on them. Time reads in the page's direction; the newest month is in view. */
function MonthChart({ months, tx, number, month, rtl }: { months: NewStudentStatsDto['months']; tx: Tx; number: Num; month: (m: string, short?: boolean) => string; rtl: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const ordered = rtl ? [...months].reverse() : months
  const max = Math.max(1, ...months.flatMap((m) => [m.families, m.students]))
  const width = ordered.length * COL
  const y = (v: number) => TOP + PLOT - (v / max) * PLOT
  useEffect(() => {
    const el = ref.current
    if (!el) return
    // The newest month is at the inline end of the time axis: the left edge when Arabic runs right to left.
    el.scrollLeft = rtl ? -(el.scrollWidth - el.clientWidth) : el.scrollWidth
  }, [rtl, months.length])
  const legendId = useId()
  return (
    <figure className="nss-chart">
      <div className="nss-chart__scroll" ref={ref} tabIndex={0} aria-label={tx(STATS.chartLabel)}>
        <svg className="nss-chart__svg" style={{ direction: 'ltr' }} width={width} height={TOP + PLOT + FOOT} viewBox={`0 0 ${width} ${TOP + PLOT + FOOT}`} role="img" aria-labelledby={legendId}>
          <title id={legendId}>{tx(STATS.chartLabel)}</title>
          <line className="nss-chart__axis" x1={0} x2={width} y1={TOP + PLOT} y2={TOP + PLOT} />
          {ordered.map((m, i) => {
            const x = i * COL + (COL - 2 * BAR - 4) / 2
            return (
              <g key={m.month}>
                <rect className="nss-bar nss-bar--families" x={x} y={y(m.families)} width={BAR} height={TOP + PLOT - y(m.families)} rx={3} />
                <rect className="nss-bar nss-bar--students" x={x + BAR + 4} y={y(m.students)} width={BAR} height={TOP + PLOT - y(m.students)} rx={3} />
                <text className="nss-chart__value" x={x + BAR / 2} y={y(m.families) - 4} textAnchor="middle">{number(m.families)}</text>
                <text className="nss-chart__value" x={x + BAR + 4 + BAR / 2} y={y(m.students) - 4} textAnchor="middle">{number(m.students)}</text>
                <text className="nss-chart__tick" x={i * COL + COL / 2} y={TOP + PLOT + 16} textAnchor="middle">{month(m.month, true)}</text>
              </g>
            )
          })}
        </svg>
      </div>
      <figcaption className="nss-chart__legend">
        <span><i className="nss-swatch nss-swatch--families" aria-hidden="true" />{tx(STATS.families)}</span>
        <span><i className="nss-swatch nss-swatch--students" aria-hidden="true" />{tx(STATS.students)}</span>
      </figcaption>
    </figure>
  )
}

/** The families that joined in the chosen period, and their students. */
function Names({ data, tx, day }: { data: NewStudentStatsDto; tx: Tx; day: (d: string) => string }) {
  return (
    <details className="nss-block nss-names" open={data.families.length > 0 && data.families.length <= 12}>
      <summary className="nss-block__title">
        {tx(STATS.namesTitle)} <span className="sheet__count">{data.families.length}</span>
      </summary>
      {data.families.length === 0 ? (
        <p className="nss__empty">{tx(STATS.noneInPeriod)}</p>
      ) : (
        <ul className="nss-names__list">
          {data.families.map((f) => (
            <li key={f.familyId} className="nss-names__family">
              <strong><bdi>{f.familyName}</bdi></strong>
              {f.supervisorNames.length > 0 && <span className="nss-names__sup"> · <bdi>{f.supervisorNames.join('، ')}</bdi></span>}
              <ul className="nss-names__kids">
                {f.students.map((s) => (
                  <li key={s.learnerId}>
                    <bdi>{s.name}</bdi>
                    <span className="nss-names__meta"> — {tx(STATS.joinedOn)} {day(s.joinedOn)} ({s.source === 'typed' ? tx(STATS.fromTyped) : tx(STATS.fromPayment)})</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

/** Students nothing dates: apart from every month, each with the way to set the real day. */
function Unknown({ data, tx, number, onSet }: { data: NewStudentStatsDto; tx: Tx; number: Num; onSet: (learnerId: string, name: string) => void }) {
  const u = data.unknown
  if (u.students === 0) return null
  return (
    <details className="nss-block nss-unknown">
      <summary className="nss-block__title">
        {tx(STATS.unknownTitle)}: {number(u.families)} {tx(STATS.families)} · {number(u.students)} {tx(STATS.students)}
      </summary>
      <p className="nss__hint">{tx(STATS.unknownHint)}</p>
      <ul className="nss-unknown__list">
        {u.list.map((s) => (
          <li key={s.learnerId} className="nss-unknown__row">
            <span>
              <bdi>{s.name}</bdi>
              <span className="nss-names__meta"> — <bdi>{s.familyName}</bdi>{s.supervisorName ? <> · <bdi>{s.supervisorName}</bdi></> : null}</span>
            </span>
            {s.canSetJoinDate && (
              <button type="button" className="btn btn--sm" onClick={() => onSet(s.learnerId, s.name)}>{tx(STATS.setDate)}</button>
            )}
          </li>
        ))}
      </ul>
      {u.truncated && <p className="nss__hint">{tx(STATS.unknownMore)}</p>}
    </details>
  )
}

/** Type the real day a student joined; it moves them (and their family) into that month. */
function SetJoinDateDialog({ target, today, onClose }: { target: { learnerId: string; name: string }; today: string; onClose: () => void }) {
  const { locale } = useI18n()
  const tx: Tx = (p) => (locale === 'ar' ? p.ar : p.en)
  const qc = useQueryClient()
  const [value, setValue] = useState('')
  const save = useMutation({
    mutationFn: () => journeyApi.setEnrollment(target.learnerId, { joinedOn: value }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: trialKeys.newStudents })
      onClose()
    },
  })
  const inputId = useId()
  return (
    <Dialog
      title={tx(STATS.setDateTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={save.isPending} />
          <button type="button" className="btn btn--primary" disabled={!value || save.isPending} onClick={() => save.mutate()}>
            {tx(STATS.save)}
          </button>
        </>
      }
    >
      <p><bdi>{target.name}</bdi></p>
      <div className="field">
        <label className="field__label" htmlFor={inputId}>{tx(STATS.setDateTitle)}</label>
        <input id={inputId} className="input" type="date" dir="ltr" value={value} min="1990-01-01" max={today} onChange={(e) => setValue(e.target.value)} />
        <span className="field__hint">{tx(STATS.setDateHint)}</span>
      </div>
      {save.error != null && (
        <div className="field__error" role="alert">
          {save.error instanceof ApiError ? save.error.localized(locale) : tx(STATS.loadError)}
        </div>
      )}
    </Dialog>
  )
}
