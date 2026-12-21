import { useState, type ReactNode } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { FilterChips } from '@/shared/components/FilterChips'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { TeacherName } from '@/features/teacher-files/TeacherName'
import { LeaveRequestsList } from '@/features/supervision/LeaveRequestsPage'
import type { Violation, ViolationQuery } from '@/features/discipline/api'
import { describeError } from '@/features/discipline/copy'
import { useViolations } from '@/features/discipline/hooks'
import { ViolationRow } from '@/features/discipline/ViolationRow'
import { AbsenceDialog, DecideDialog, LatenessDialog } from '@/features/discipline/DisciplineDialogs'
import { useAnyReasonLookup } from '@/features/lesson-panel/reasons'
import '@/features/discipline/discipline.css'
import { AwayBadge } from '@/features/teacher-files/Complaint'
import { H, useCopy } from './copy'
import { useLeaveOverview } from './hooks'
import { SectionIntro } from './SectionIntro'
import { Avatar } from '@/shared/components/Avatar'
import { MonthPicker } from '@/features/teachers/MonthPicker'
import './teacher-supervision.css'
import '@/features/teachers/stack-table.css'
import { DAYS, countLabel } from '@/core/i18n/counts'

/**
 * The attendance sections of PD-52's Attendance & Complaints page (page A):
 * leave, lateness, and excuses and absences. Moved here from PD-26's Teacher
 * Supervision page, not copied: the records and the routes are the same, and
 * the page shell (features/teacher-records) decides which actions to offer
 * from GET /teacher-records/access. The server decides every request again.
 */

/** What the reader may do here: record (lateness, an absence) and decide (the ladder). */
export interface AttendanceRights {
  canRecord: boolean
  canDecide: boolean
  /** Owner 2026-12-17: Operations and Sales excuse a lateness or an absence of any teacher (the one decision they take). */
  canExcuse?: boolean
}

/** This month in the viewer's calendar -- only the filter's default; the server counts in the academy's. */
function thisMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// 1. Leave
// ---------------------------------------------------------------------------

export function LeaveSection({ basePath, teacherId }: { basePath: string; teacherId?: string }) {
  const tx = useCopy()
  const { number, locale } = useI18n()
  const overview = useLeaveOverview()
  // With a teacher chosen at the head of the page, the sheet is about them alone.
  // Round 3: who needs a decision first, then who is away; everyone else keeps the server's order.
  const rank = (t: { pendingRequests: number; away: unknown }) => (t.pendingRequests > 0 ? 0 : t.away ? 1 : 2)
  const rows = (overview.data?.teachers ?? [])
    .filter((t) => !teacherId || t.id === teacherId)
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t)
  // The balance is the Teachers department's: absent for an Operations-only teacher, and
  // the column with it when no row has one (PD-26 amendment).
  const balances = rows.some((t) => t.used !== undefined)
  return (
    <>
      {/* The requests waiting for a decision come first: they are this section's work. */}
      <section className="sheet" aria-label={tx(H.leaveRequests)}>
        <SectionIntro title={tx(H.leaveRequests)} />
        <LeaveRequestsList basePath={basePath} />
      </section>
      <section className="sheet" aria-label={tx(H.leave)}>
      <SectionIntro title={tx(H.leaveOverview)} hint={tx(H.leaveHint)} />
      {overview.error ? (
        <EmptyState icon="lock" title={describeError(overview.error, locale)} />
      ) : (
        <QueryBoundary isLoading={overview.isLoading} error={null} onRetry={() => void overview.refetch()}>
          {rows.length === 0 ? (
            <EmptyState title={tx(H.emptyLeave)} hint={tx(H.emptyLeaveHint)} />
          ) : (
            <div className="table-wrap">
              <table className="rowlist">
                <thead>
                  <tr>
                    <th scope="col">{tx(H.teacher)}</th>
                    {balances && <th scope="col">{tx(H.balance)}</th>}
                    <th scope="col">{tx(H.status)}</th>
                    <th scope="col">{tx(H.requests)}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => (
                    <tr key={t.id}>
                      <td className="rw-who">
                        <Avatar name={t.name ?? ''} seed={t.id} kind="teacher" id={t.id} />
                        <span className="rw-who__text">
                          <span className="rw-name">
                            <TeacherName basePath={basePath} teacher={t} />
                          </span>
                        </span>
                      </td>
                      {balances && (
                        <td className="rw-meta" data-label={tx(H.balance)}>
                          {t.used === undefined ? (
                            <span className="th-muted">—</span>
                          ) : t.allowance === null || t.allowance === undefined ? (
                            <span className="th-muted">
                              {t.used === 0 ? tx(H.notTrackedNone) : tx(H.notTracked, { days: countLabel(t.used, number(t.used), DAYS, locale) })}
                            </span>
                          ) : (
                            tx(H.balanceOf, { left: number(t.balance ?? 0), days: countLabel(t.allowance, number(t.allowance), DAYS, locale) })
                          )}
                        </td>
                      )}
                      <td className="rw-tags" data-label={tx(H.status)}>
                        {/* Only the exception is marked: a teacher who is available carries no tag. */}
                        {t.away ? <AwayBadge away={t.away} /> : null}
                      </td>
                      <td className="rw-tags" data-label={tx(H.requests)}>
                        {t.pendingRequests > 0 ? (
                          <Badge tone="warn" dot>
                            {tx(H.pending, { n: number(t.pendingRequests) })}
                          </Badge>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </QueryBoundary>
      )}
      </section>
    </>
  )
}

// ---------------------------------------------------------------------------
// 2. Excuses and absences, 3. Lateness -- the discipline ladder's records
// ---------------------------------------------------------------------------

type Window = 'open' | 'month'

function useWindow() {
  const [window, setWindow] = useState<Window>('open')
  const [month, setMonth] = useState(thisMonth())
  return { window, setWindow, month, setMonth }
}

function WindowFilter({ w }: { w: ReturnType<typeof useWindow> }) {
  const tx = useCopy()
  return (
    <div className="sheet-bar dc-toolbar">
      <FilterChips<Window>
        label={tx(H.month)}
        value={w.window}
        onChange={w.setWindow}
        options={[
          { value: 'open', label: tx(H.needsDecision) },
          { value: 'month', label: tx(H.thisMonth) },
        ]}
      />
      {w.window === 'month' && <MonthPicker value={w.month} onChange={w.setMonth} label={tx(H.month)} showLabel={false} />}
    </div>
  )
}

function ViolationTable({
  query,
  canDecide,
  filter,
  extraHead,
  extraCell,
  empty,
}: {
  query: ViolationQuery
  canDecide: boolean
  /** What the empty list says: nothing waiting, or nothing in the month. */
  empty: { title: string; hint: string }
  filter?: (v: Violation) => boolean
  extraHead?: ReactNode
  extraCell?: (v: Violation) => ReactNode
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const list = useViolations(query)
  const [deciding, setDeciding] = useState<Violation | null>(null)
  const rows = (list.data?.violations ?? []).filter(filter ?? (() => true))
  if (list.error) return <EmptyState icon="lock" title={describeError(list.error, locale)} />
  return (
    <QueryBoundary isLoading={list.isLoading} error={null} onRetry={() => void list.refetch()}>
      {rows.length === 0 ? (
        <EmptyState title={empty.title} hint={empty.hint} />
      ) : (
        <div className="table-wrap dc-table-wrap">
          <table className="table stack-table">
            <thead>
              <tr>
                <th scope="col">{tx(H.teacher)}</th>
                {extraHead}
                <th scope="col">{tx(H.what)}</th>
                <th scope="col">{tx(H.step)}</th>
                <th scope="col">{tx(H.action)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <ViolationRow key={v.id} v={v} onDecide={canDecide ? () => setDeciding(v) : undefined} extra={extraCell?.(v)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deciding && <DecideDialog violation={deciding} onClose={() => setDeciding(null)} />}
    </QueryBoundary>
  )
}

/** The teacher's apology, a no-show, a late apology and an absence with no lesson -- with PD-50's reason, for staff. */
export function ExcusesSection({ canRecord, canDecide, canExcuse = false }: AttendanceRights) {
  const tx = useCopy()
  const categoryWords = useAnyReasonLookup()
  const w = useWindow()
  const [recording, setRecording] = useState(false)
  const query: ViolationQuery = w.window === 'open' ? { state: 'open', kind: 'absences' } : { state: 'all', month: w.month, kind: 'absences' }
  return (
    <>
      <section className="sheet" aria-label={tx(H.absences)}>
      <SectionIntro
        title={tx(H.absences)}
        hint={tx(H.absencesHint)}
        actions={
          canRecord && (
            <button type="button" className="btn btn--sm" onClick={() => setRecording(true)}>
              {tx(H.recordAbsence)}
            </button>
          )
        }
      />
      <WindowFilter w={w} />
      <ViolationTable
        query={query}
        canDecide={canDecide || canExcuse}
        empty={w.window === 'open' ? { title: tx(H.emptyOpen), hint: tx(H.emptyOpenHint) } : { title: tx(H.emptyMonth), hint: tx(H.emptyMonthHint) }}
        extraHead={<th scope="col">{tx(H.excuseCategory)}</th>}
        extraCell={(v) => {
          const label = categoryWords(v.lesson?.excuseCategory)
          return <td data-label={tx(H.excuseCategory)}>{label || <span className="th-muted">—</span>}</td>
        }}
      />
      </section>
      {recording && <AbsenceDialog onClose={() => setRecording(false)} />}
    </>
  )
}

/** `trialsOnly` (PD-52 PR-5, Sales): the trial lessons, and no regular ones. */
export function LatenessSection({ canRecord, canDecide, canExcuse = false, trialsOnly = false }: AttendanceRights & { trialsOnly?: boolean }) {
  const tx = useCopy()
  const w = useWindow()
  const [picked, setType] = useState<'regular' | 'trial'>('regular')
  const type = trialsOnly ? 'trial' : picked
  const [recording, setRecording] = useState(false)
  const query: ViolationQuery = w.window === 'open' ? { state: 'open', kind: 'late' } : { state: 'all', month: w.month, kind: 'late' }
  return (
    <>
      <section className="sheet" aria-label={tx(H.lateness)}>
      <SectionIntro
        title={tx(H.lateness)}
        hint={tx(H.latenessHint)}
        actions={
          canRecord && (
            <button type="button" className="btn btn--sm" onClick={() => setRecording(true)}>
              {tx(H.recordLateness)}
            </button>
          )
        }
      />
      {/* The two subsections: trial lessons and regular lessons (PD-26). */}
      {!trialsOnly && (
        <FilterChips<'regular' | 'trial'>
          variant="chips"
          label={tx(H.lessonType)}
          value={type}
          onChange={setType}
          options={[
            { value: 'regular', label: tx(H.regularLessons) },
            { value: 'trial', label: tx(H.trialLessons) },
          ]}
        />
      )}
      <WindowFilter w={w} />
      <ViolationTable
        query={query}
        canDecide={canDecide || canExcuse}
        empty={w.window === 'open' ? { title: tx(H.emptyOpen), hint: tx(H.emptyOpenHint) } : { title: tx(H.emptyMonth), hint: tx(H.emptyMonthHint) }}
        // An older server sends no lesson kind: everything reads as regular.
        filter={(v) => (v.lesson?.kind ?? 'regular') === type}
        extraHead={
          <>
            <th scope="col">{tx(H.lessonType)}</th>
            <th scope="col">{tx(H.delay)}</th>
          </>
        }
        extraCell={(v) => (
          <>
            <td data-label={tx(H.lessonType)}>{tx(v.lesson?.kind === 'trial' ? H.trial : H.regular)}</td>
            <td data-label={tx(H.delay)}>{tx(H.minutes, { n: v.lateMinutes ?? 0 })}</td>
          </>
        )}
      />
      </section>
      {recording && <LatenessDialog lessonType={type} onClose={() => setRecording(false)} />}
    </>
  )
}

