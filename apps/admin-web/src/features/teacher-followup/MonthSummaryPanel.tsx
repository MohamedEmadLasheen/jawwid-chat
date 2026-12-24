import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MonthPicker } from '@/features/teachers/MonthPicker'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { teacherFilePath } from '@/features/supervision/TeachersTabs'
import { useMonthSummary, cairoMonth } from './api'
import { OneTeacherView } from './OneTeacherView'
import { COLUMN, F, useCopy } from './copy'
import { useCounts } from './useHours'
import type { MonthRow, MonthTotals } from './types'
import '@/features/teacher-files/teacher-files.css'
import './followup.css'

/** Below this width of the panel itself the table becomes one card per teacher (never a sideways scroll). */
const WIDE_PX = 980

/** How a figure reads: the colour of the number, or a soft circle round it (the ones to act on). */
type Tone = 'plain' | 'amber' | 'green' | 'teal' | 'circle-red' | 'circle-green'

type NumericKey = Exclude<keyof MonthTotals, 'completed'>
type Group = { title: keyof typeof F; cols: ReadonlyArray<{ key: NumericKey; tone: Tone }> }

/** The columns, grouped the way a person reads the month. `completed` leads the first group. */
const GROUPS: ReadonlyArray<Group> = [
  { title: 'groupLessons', cols: [{ key: 'upcoming', tone: 'plain' }, { key: 'noReport', tone: 'circle-red' }] },
  { title: 'groupTrials', cols: [{ key: 'trials', tone: 'plain' }, { key: 'trialsSubscribed', tone: 'circle-green' }] },
  {
    title: 'groupExcuses',
    cols: [
      { key: 'studentApology', tone: 'plain' },
      { key: 'studentApologyMadeUp', tone: 'green' },
      { key: 'teacherApology', tone: 'amber' },
      { key: 'studentNoShow', tone: 'plain' },
      { key: 'teacherNoShow', tone: 'circle-red' },
    ],
  },
  { title: 'groupAttendance', cols: [{ key: 'lateness', tone: 'amber' }, { key: 'leaves', tone: 'plain' }] },
  { title: 'groupComplaints', cols: [{ key: 'complaints', tone: 'circle-red' }, { key: 'praise', tone: 'teal' }] },
]
/** The first group also owns the completed column; the group header spans it. */
const SPAN = GROUPS.map((g, i) => g.cols.length + (i === 0 ? 1 : 0))

/** True while the element is at least `px` wide. Before it is measured (and where there is no observer) it reads wide. */
function useWide(ref: React.RefObject<HTMLElement | null>, px: number): boolean {
  const [wide, setWide] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setWide(el.getBoundingClientRect().width >= px)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, px])
  return wide
}

/**
 * The first tab of the follow-up page: every teacher one row, a total row. A teacher's name opens their file on its
 * follow-up tab, for the same month. Hours are the scheduled length (end minus start). `teacherId` is the page's
 * teacher filter.
 *
 * Wide: rows as soft strips under grouped headings, zeros quiet, the figures that need action in soft circles.
 * Narrow: one card per teacher with the main figure, a tap for the rest.
 */
export function MonthSummaryPanel({ basePath, opensFile, teacherId = '', onAllTeachers }: { basePath: string; opensFile: boolean; teacherId?: string; onAllTeachers?: () => void }) {
  const tx = useCopy()
  const { number, hoursFigure } = useCounts()
  const [month, setMonth] = useState(cairoMonth)
  // One teacher chosen: their own page (OneTeacherView) in place of the table, so the summary request is not made.
  const one = teacherId !== ''
  const q = useMonthSummary(month, !one, teacherId)
  const box = useRef<HTMLElement>(null)
  const wide = useWide(box, WIDE_PX)
  const [open, setOpen] = useState<MonthRow | MonthTotals | null>(null)
  const fileHref = (r: MonthRow, m: string) => `${teacherFilePath(basePath, r.teacherId)}?tab=followup&month=${encodeURIComponent(m)}`

  const figure = (n: number, tone: Tone) => {
    const live = n > 0
    return (
      <span className={`ms-n ms-n--${live ? tone : 'zero'}`}>
        {live ? <bdi>{number(n)}</bdi> : <><span aria-hidden="true">·</span><span className="sr-only">0</span></>}
      </span>
    )
  }
  const completed = (t: { count: number; minutes: number }) => (
    <span className="ms-n ms-n--done">
      <bdi>{number(t.count)}</bdi>
      <bdi className="ms-n__sub">{tx(F.hoursShort, { n: hoursFigure(t.minutes) })}</bdi>
    </span>
  )
  const cells = (r: MonthRow | MonthTotals) => (
    <>
      <span role="cell" className="ms-c">{completed(r.completed)}</span>
      {GROUPS.flatMap((g) => g.cols).map((c) => (
        <span role="cell" className="ms-c" key={c.key}>{figure(r[c.key], c.tone)}</span>
      ))}
    </>
  )
  /** The share of the month's lessons: completed, student apology, student-side and teacher apology, teacher-side and unreported. */
  const bar = (r: MonthRow) => {
    const parts = [r.completed.count, r.studentApology, r.studentNoShow + r.teacherApology, r.teacherNoShow + r.noReport]
    const total = parts.reduce((a, b) => a + b, 0)
    if (total === 0) return null
    return (
      <span className="ms-bar" aria-hidden="true">
        {parts.map((p, i) => (p > 0 ? <i key={i} className={`ms-bar__${i}`} style={{ inlineSize: `${(p / total) * 100}%` }} /> : null))}
      </span>
    )
  }
  const excusedLine = (r: MonthRow | MonthTotals) => (r.studentApology > 0 ? tx(F.excusedLine, { n: number(r.studentApology), m: number(r.studentApologyMadeUp) }) : tx(F.noExcusesLine))
  const trialLine = (r: MonthRow | MonthTotals) => (r.trials > 0 ? ` · ${tx(F.trialLine, { n: number(r.trials), m: number(r.trialsSubscribed) })}` : '')
  const hot = (r: MonthRow | MonthTotals) => r.noReport + r.teacherNoShow + r.complaints > 0

  return (
    <section className="tf-section ms" aria-label={tx(F.tabSummary)} ref={box}>
      <div className="tf-section__head">
        <h2 className="tf-section__title">{tx(F.tabSummary)}</h2>
        <div className="tf-actions">
          <MonthPicker value={month} onChange={setMonth} label={tx(F.month)} />
        </div>
      </div>
      <p className="tf-muted">
        {tx(F.hoursNote)} · {tx(F.timezoneNote)}
      </p>
      {one && (
        <OneTeacherView
          teacherId={teacherId}
          month={month}
          fileHref={opensFile ? `${teacherFilePath(basePath, teacherId)}?tab=followup&month=${encodeURIComponent(month)}` : null}
          onAllTeachers={() => onAllTeachers?.()}
        />
      )}
      {!one && (
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && wide && (
          <>
            <p className="tf-muted ms-legend">{tx(F.barLegend)}</p>
            <div className="ms-table" role="table" aria-label={tx(F.summaryLabel)}>
              <div className="ms-head" role="rowgroup">
                <div className="ms-groups" aria-hidden="true">
                  <span />
                  {GROUPS.map((g, i) => (
                    <span key={g.title} className="ms-gh" style={{ gridColumn: `span ${SPAN[i]}` }}>
                      {tx(F[g.title] as { ar: string; en: string })}
                    </span>
                  ))}
                </div>
                <div className="ms-row ms-row--head" role="row">
                  <span role="columnheader" className="ms-h ms-h--name">{tx(F.teacher)}</span>
                  <span role="columnheader" className="ms-h">{tx(COLUMN.completed)}</span>
                  {GROUPS.flatMap((g) => g.cols).map((c) => (
                    <span role="columnheader" className="ms-h" key={c.key}>{tx(COLUMN[c.key])}</span>
                  ))}
                </div>
              </div>
              <div role="rowgroup">
                <div className="ms-row ms-row--total" role="row">
                  <span role="rowheader" className="ms-name">
                    <b>{tx(F.totals)}</b>
                    <small>{q.data.rows.length === 1 ? tx(F.teacherSingle) : tx(F.teachersCount, { n: number(q.data.rows.length) })}</small>
                  </span>
                  {cells(q.data.totals)}
                </div>
                {q.data.rows.length === 0 && <p className="ms-empty">{tx(F.noRows)}</p>}
                {q.data.rows.map((r) => (
                  <div className="ms-row" role="row" key={r.teacherId}>
                    <span role="rowheader" className="ms-name">
                      {opensFile ? (
                        <Link to={fileHref(r, q.data.month)} aria-label={tx(F.openFile, { name: r.name })} title={r.name}>
                          {r.name}
                        </Link>
                      ) : (
                        <b title={r.name}>{r.name}</b>
                      )}
                      {bar(r)}
                    </span>
                    {cells(r)}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
        {q.data && !wide && (
          <div className="ms-cards" role="list" aria-label={tx(F.summaryLabel)}>
            <div role="listitem" className="ms-total">
              <button type="button" className="ms-card" onClick={() => setOpen(q.data.totals)} aria-label={tx(F.openDetails, { name: tx(F.academy) })}>
                <span className="ms-card__main">
                  <b>{tx(F.academy)}</b>
                  <small>
                    {q.data.rows.length === 1 ? tx(F.teacherSingle) : tx(F.teachersCount, { n: number(q.data.rows.length) })} · {excusedLine(q.data.totals)}
                    {trialLine(q.data.totals)}
                  </small>
                </span>
                {completed(q.data.totals.completed)}
              </button>
            </div>
            {q.data.rows.length === 0 && <p className="ms-empty">{tx(F.noRows)}</p>}
            <div className="ms-list">
              {q.data.rows.map((r) => (
                <div role="listitem" key={r.teacherId}>
                  <button type="button" className="ms-card" onClick={() => setOpen(r)} aria-label={tx(F.openDetails, { name: r.name })}>
                    <span className="ms-card__main">
                      <b>{r.name}</b>
                      <small>
                        {excusedLine(r)}
                        {trialLine(r)}
                      </small>
                      {bar(r)}
                    </span>
                    {hot(r) && <span className="ms-dot" role="img" aria-label={tx(F.attention)} />}
                    {completed(r.completed)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </QueryBoundary>
      )}
      {open && q.data && (
        <Dialog title={'name' in open ? open.name : tx(F.academy)} variant="sheet" onClose={() => setOpen(null)}>
          <div className="ms-sheet">
            {'teacherId' in open && opensFile && (
              <Link className="btn btn--secondary" to={fileHref(open, q.data.month)}>
                {tx(F.openFile, { name: open.name })}
              </Link>
            )}
            {GROUPS.map((g, i) => (
              <section key={g.title} aria-label={tx(F[g.title] as { ar: string; en: string })}>
                <h3>{tx(F[g.title] as { ar: string; en: string })}</h3>
                <dl>
                  {i === 0 && (
                    <div className="ms-kv">
                      <dt>{tx(COLUMN.completed)}</dt>
                      <dd>
                        <bdi>{number(open.completed.count)}</bdi> · <bdi>{tx(F.hoursShort, { n: hoursFigure(open.completed.minutes) })}</bdi>
                      </dd>
                    </div>
                  )}
                  {g.cols.map((c) => (
                    <div className="ms-kv" key={c.key}>
                      <dt>{tx(COLUMN[c.key])}</dt>
                      <dd>{figure(open[c.key], c.tone)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog>
      )}
    </section>
  )
}
