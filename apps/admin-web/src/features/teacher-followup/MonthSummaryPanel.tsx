import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MonthPicker } from '@/features/teachers/MonthPicker'
import { QueryBoundary } from '@/shared/components/States'
import { teacherFilePath } from '@/features/supervision/TeachersTabs'
import { useMonthSummary, cairoMonth } from './api'
import { COLUMN, F, useCopy } from './copy'
import { useCounts } from './useHours'
import type { MonthRow, MonthTotals } from './types'
import '@/features/teacher-files/teacher-files.css'

/** The summary's columns after "completed", in the order the page shows them. */
const COUNT_COLUMNS = [
  'upcoming',
  'trials',
  'studentApology',
  'teacherApology',
  'studentNoShow',
  'teacherNoShow',
  'noReport',
  'lateness',
  'leaves',
  'complaints',
  'praise',
] as const

/**
 * The first tab of the follow-up page: one table, every teacher one row, a
 * totals row. A teacher's name opens their file on its follow-up tab, for the
 * same month. Hours are the scheduled length (end minus start).
 */
export function MonthSummaryPanel({ basePath, opensFile }: { basePath: string; opensFile: boolean }) {
  const tx = useCopy()
  const { number, hoursFigure } = useCounts()
  const [month, setMonth] = useState(cairoMonth)
  const q = useMonthSummary(month, true)
  const cell = (n: number) => number(n)
  // Two lines (count, then hours) so right-to-left reading never swaps the two figures.
  const completed = (t: { count: number; minutes: number }) => (
    <span className="fu-tally">
      <bdi>{number(t.count)}</bdi>
      <bdi className="fu-tally__hours">{tx(F.hoursShort, { n: hoursFigure(t.minutes) })}</bdi>
    </span>
  )
  const rowCells = (r: MonthRow | MonthTotals) => (
    <>
      <td>{completed(r.completed)}</td>
      {COUNT_COLUMNS.map((c) => (
        <td key={c}>{cell(r[c])}</td>
      ))}
    </>
  )
  return (
    <section className="tf-section" aria-label={tx(F.tabSummary)}>
      <div className="tf-section__head">
        <h2 className="tf-section__title">{tx(F.tabSummary)}</h2>
        <div className="tf-actions">
          <MonthPicker value={month} onChange={setMonth} label={tx(F.month)} />
        </div>
      </div>
      <p className="tf-muted">
        {tx(F.hoursNote)} · {tx(F.timezoneNote)}
      </p>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && (
          <div className="table-wrap fu-scroll">
            <table className="table" aria-label={tx(F.summaryLabel)}>
              <thead>
                <tr>
                  <th scope="col">{tx(F.teacher)}</th>
                  <th scope="col">{tx(COLUMN.completed)}</th>
                  {COUNT_COLUMNS.map((c) => (
                    <th key={c} scope="col">
                      {tx(COLUMN[c])}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.data.rows.length === 0 && (
                  <tr>
                    <td colSpan={COUNT_COLUMNS.length + 2}>{tx(F.noRows)}</td>
                  </tr>
                )}
                {q.data.rows.map((r) => (
                  <tr key={r.teacherId}>
                    <th scope="row">
                      {opensFile ? (
                        <Link
                          to={`${teacherFilePath(basePath, r.teacherId)}?tab=followup&month=${encodeURIComponent(q.data.month)}`}
                          aria-label={tx(F.openFile, { name: r.name })}
                        >
                          {r.name}
                        </Link>
                      ) : (
                        r.name
                      )}
                    </th>
                    {rowCells(r)}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{tx(F.totals)}</th>
                  {rowCells(q.data.totals)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </QueryBoundary>
    </section>
  )
}
