import { useDeferredValue, useMemo, useState } from 'react'
import { matchesQuery } from '@/shared/text/matchText'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Avatar } from '@/shared/components/Avatar'
import { Badge } from '@/shared/components/Badge'
import { PageHeader } from '@/shared/components/PageHeader'
import { SearchField } from '@/shared/components/SearchField'
import { QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import { countLabel, LESSONS } from '@/core/i18n/counts'
import { studentPath } from '@/features/profiles/api'
import { lessonPanelApi, lessonPanelKeys, type OverviewChild } from './api'
import { P, usePanelCopy } from './copy'
import '@/features/profiles/profiles.css'
import './panel.css'

type Filter = 'all' | 'attention' | 'out' | 'allowance'
const FILTERS: Filter[] = ['all', 'attention', 'out', 'allowance']

/**
 * PD-63 stage 4: every child with a package in the supervisor's care -- lessons left, this month's apology position, and what
 * waits on someone (a lesson with no report, a decision pending, a make-up owed). Search by child, filter by state, and the
 * children that need attention first. Every figure is the server's (GET /lesson-panel/learners).
 */
export function LessonPackagesPage() {
  const { tx, locale, number } = usePanelCopy()
  const { t } = useI18n()
  const [q, setQ] = useState('')
  const deferred = useDeferredValue(q.trim().toLocaleLowerCase())
  const [filter, setFilter] = useState<Filter>('all')
  const list = useQuery({ queryKey: lessonPanelKeys.overview, queryFn: lessonPanelApi.overview })
  const allowance = list.data?.allowance ?? null

  const rows = useMemo(() => {
    const children = list.data?.children ?? []
    return children
      .filter((c) => !deferred || matchesQuery(deferred, c.learner.name))
      .filter((c) => matches(c, filter, allowance))
      .sort(byAttention)
  }, [list.data, deferred, filter, allowance])

  const label = (f: Filter) => tx(f === 'all' ? P.filterAll : f === 'attention' ? P.filterAttention : f === 'out' ? P.filterOut : P.filterAllowance)
  return (
    <div className="page dir">
      <div className="page__inner">
        <PageHeader title={tx(P.pageTitle)} />
        <p className="ts-muted">{tx(P.pageSubtitle)}</p>
        <section className="sheet dir-sheet">
          <div className="sheet-bar">
            <SearchField value={q} onChange={setQ} label={tx(P.search)} clearLabel={t('common.cancel')} />
            <div className="chips" role="group" aria-label={tx(P.filter)}>
              {FILTERS.map((f) => (
                <button key={f} type="button" className="chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {label(f)}
                </button>
              ))}
            </div>
          </div>
          <QueryBoundary
            isLoading={list.isLoading}
            error={list.error}
            isEmpty={rows.length === 0}
            emptyTitle={(list.data?.children.length ?? 0) === 0 ? tx(P.noChildren) : tx(P.noneMatch)}
            emptyHint={(list.data?.children.length ?? 0) === 0 ? undefined : tx(P.noneMatchHint)}
            onRetry={() => void list.refetch()}
          >
            <table className="dir-table" data-testid="packages-table">
              <thead>
                <tr>
                  <th scope="col">{tx(P.colChild)}</th>
                  <th scope="col">{tx(P.colRemaining)}</th>
                  <th scope="col">{tx(P.colApologies)}</th>
                  <th scope="col">{tx(P.colWaiting)}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.learner.id} className="dir-row" data-testid={`package-row-${c.learner.id}`}>
                    <td className="dir-cell-who">
                      <span className="dir-who">
                        <Avatar name={c.learner.name} seed={c.learner.id} />
                        <span className="dir-who__text">
                          <Link to={studentPath(c.learner.id)} className="dir-name" aria-label={`${tx(P.openGroup)}: ${c.learner.name}`}>
                            <bdi>{c.learner.name}</bdi>
                          </Link>
                        </span>
                      </span>
                    </td>
                    <td data-label={tx(P.colRemaining)} className="lpk-num">
                      {c.lessonsLeft === null ? '—' : countLabel(c.lessonsLeft, number(c.lessonsLeft), LESSONS, locale === 'ar' ? 'ar' : 'en')}
                      {c.finished && <Badge tone="warn">{tx(P.finished)}</Badge>}
                    </td>
                    <td data-label={tx(P.colApologies)} className="lpk-num">
                      {allowance === null ? number(c.apologiesThisMonth) : tx(P.ofTotal, { used: number(c.apologiesThisMonth), max: number(allowance) })}
                    </td>
                    <td data-label={tx(P.colWaiting)}>
                      {c.waiting.total === 0 ? (
                        <span className="ts-muted">{tx(P.nothingWaiting)}</span>
                      ) : (
                        <span className="lpk-wait">
                          {c.waiting.noReport > 0 && <Badge tone="waiting">{tx(P.waitNoReport, { n: number(c.waiting.noReport) })}</Badge>}
                          {c.waiting.pendingRulings > 0 && <Badge tone="warn">{tx(P.waitPending, { n: number(c.waiting.pendingRulings) })}</Badge>}
                          {c.waiting.owedMakeups > 0 && <Badge tone="info">{tx(P.waitOwed, { n: number(c.waiting.owedMakeups) })}</Badge>}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </QueryBoundary>
        </section>
      </div>
    </div>
  )
}

/** Whether a child belongs under a state filter. */
export function matches(c: OverviewChild, f: Filter, allowance: number | null): boolean {
  switch (f) {
    case 'attention': return c.waiting.total > 0
    case 'out': return c.lessonsLeft !== null && c.lessonsLeft <= 0
    case 'allowance': return allowance !== null && c.apologiesThisMonth >= allowance
    default: return true
  }
}

/** Children that need attention first (the most waiting, then the fewest lessons left), then by name. */
export function byAttention(a: OverviewChild, b: OverviewChild): number {
  if (a.waiting.total !== b.waiting.total) return b.waiting.total - a.waiting.total
  const left = (c: OverviewChild) => c.lessonsLeft ?? Number.POSITIVE_INFINITY
  if (left(a) !== left(b)) return left(a) - left(b)
  return a.learner.name.localeCompare(b.learner.name)
}
