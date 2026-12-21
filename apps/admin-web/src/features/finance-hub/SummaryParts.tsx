import { useId } from 'react'
import { Badge } from '@/shared/components/Badge'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { AcademySummary, DeptSummary, PayDept, SummaryAdvances, SummaryMetric, SummaryStatuses } from '@/features/payroll-engine/api'
import { useAcademySummary, useDeptSummary } from '@/features/payroll-engine/hooks'
import { M, P, monthLabel, useCopy, type Pair } from './copy'
import { useMoneyText } from './format'
import './finance-hub.css'

type Unit = 'money' | 'count' | 'hours'

/** The months before `month` the owner may compare with: any of the last 36. */
export function earlierMonths(month: string, n = 36): string[] {
  const out: string[] = []
  let y = Number(month.slice(0, 4))
  let m = Number(month.slice(5, 7))
  for (let i = 0; i < n; i++) {
    m -= 1
    if (m === 0) { m = 12; y -= 1 }
    out.push(`${y}-${String(m).padStart(2, '0')}`)
  }
  return out
}

function useFormat(unit: Unit): (n: number) => string {
  const money = useMoneyText()
  const { locale } = useI18n()
  const nf = new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { maximumFractionDigits: 1 })
  const tx = useCopy()
  return (n) => (unit === 'money' ? money(n, 'EGP') : unit === 'hours' ? `${nf.format(n / 60)} ${tx(M.hoursUnit)}` : nf.format(n))
}

/** A small up / down chip: the difference (amount) and the percent; the percent is a dash against 0. Nothing without a compared month. */
export function Delta({ metric, unit, compareMonth }: { metric: SummaryMetric; unit: Unit; compareMonth: string | null }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const fmt = useFormat(unit)
  if (metric.other === null || metric.diff === null || compareMonth === null) return null
  const dir = metric.diff > 0 ? 'up' : metric.diff < 0 ? 'down' : 'same'
  const pct = metric.diffPct === null ? '—' : `${metric.diffPct > 0 ? '+' : ''}${new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { maximumFractionDigits: 1 }).format(metric.diffPct)}%`
  const sign = metric.diff > 0 ? '+' : ''
  return (
    <span className="fh-sum__other" data-testid="fh-delta">
      <span className="fh-sum__prev">{tx(M.other, { month: monthLabel(compareMonth, locale), value: fmt(metric.other) })}</span>
      <span className={`fh-chip fh-chip--${dir}`} aria-label={tx(dir === 'up' ? M.up : dir === 'down' ? M.down : M.same)}>
        <span aria-hidden="true">{dir === 'up' ? '▲' : dir === 'down' ? '▼' : '='}</span>{' '}
        {dir === 'same' ? <bdi>{tx(M.same)}</bdi> : <><bdi dir="ltr">{`${sign}${fmt(metric.diff)}`}</bdi> · <bdi dir="ltr">{pct}</bdi></>}
      </span>
    </span>
  )
}

function Figure({ label, metric, unit, compareMonth, big }: { label: string; metric: SummaryMetric; unit: Unit; compareMonth: string | null; big?: boolean }) {
  const fmt = useFormat(unit)
  return (
    <div className={big ? 'fh-sum__fig fh-sum__fig--big' : 'fh-sum__fig'}>
      <span className="fh-sum__label">{label}</span>
      <span className="fh-sum__value"><bdi>{fmt(metric.value)}</bdi></span>
      <Delta metric={metric} unit={unit} compareMonth={compareMonth} />
    </div>
  )
}

function StatusFigures({ statuses, people, compareMonth }: { statuses: SummaryStatuses; people: SummaryMetric; compareMonth: string | null }) {
  const tx = useCopy()
  return (
    <div className="fh-sum__grid" role="group" aria-label={tx(M.statuses)} data-testid="fh-sum-statuses">
      <Figure label={tx(M.people)} metric={people} unit="count" compareMonth={compareMonth} />
      <Figure label={tx(P.draft)} metric={statuses.draft} unit="count" compareMonth={compareMonth} />
      <Figure label={tx(M.submitted)} metric={statuses.submitted} unit="count" compareMonth={compareMonth} />
      <Figure label={tx(P.approved)} metric={statuses.approved} unit="count" compareMonth={compareMonth} />
      <Figure label={tx(P.paid)} metric={statuses.paid} unit="count" compareMonth={compareMonth} />
    </div>
  )
}

/** Advances (EGP): what is still owed, and what this month's payslips took. */
function AdvanceFigures({ advances, compareMonth }: { advances?: SummaryAdvances; compareMonth: string | null }) {
  const tx = useCopy()
  if (!advances) return null
  return (
    <div className="fh-sum__grid" role="group" aria-label={tx(M.advOutstanding)} data-testid="fh-sum-advances">
      <Figure label={tx(M.advOutstanding)} metric={advances.outstanding} unit="money" compareMonth={compareMonth} />
      <Figure label={tx(M.advDeducted)} metric={advances.deducted} unit="money" compareMonth={compareMonth} />
    </div>
  )
}

/** The compare-with picker: any earlier month, or none. A SearchableSelect, never a native select. */
export function ComparePicker({ month, value, onChange }: { month: string; value: string | null; onChange: (v: string | null) => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const id = useId()
  return (
    <div className="field fh-sum__compare">
      <label className="field__label" htmlFor={id}>{tx(M.compareWith)}</label>
      <SearchableSelect id={id} className="input" value={value ?? ''} onValueChange={(v) => onChange(v === '' ? null : v)} clearable={false}>
        <option value="">{tx(M.compareNone)}</option>
        {earlierMonths(month).map((m) => <option key={m} value={m}>{monthLabel(m, locale)}</option>)}
      </SearchableSelect>
    </div>
  )
}

/** Academy total at the top of the payroll tab: owner only (the caller shows it only to the owner; the server refuses everyone else). */
export function AcademyTotal({ month, compare, onCompare }: { month: string; compare: string | null; onCompare: (v: string | null) => void }) {
  const tx = useCopy()
  const q = useAcademySummary(month, compare, true)
  const d: AcademySummary | undefined = q.data
  return (
    <section className="fh-sum fh-sum--academy" aria-label={tx(M.academyTitle)} data-testid="fh-academy-total">
      <h2 className="fh-h fh-sum__title">{tx(M.academyTitle)}</h2>
      <ComparePicker month={month} value={compare} onChange={onCompare} />
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {d && (
          <>
            <Figure big label={tx(M.total)} metric={d.total} unit="money" compareMonth={d.compareMonth} />
            <StatusFigures statuses={d.statuses} people={d.people} compareMonth={d.compareMonth} />
            <AdvanceFigures advances={d.advances} compareMonth={d.compareMonth} />
            {d.noRate > 0 && <p className="fh-note" role="status">{tx(M.noRate, { n: d.noRate })}</p>}
          </>
        )}
      </QueryBoundary>
    </section>
  )
}

const KIND_LABEL: Record<string, Pair> = { bonus: M.kindBonus, kpi: M.kindKpi, deduction: M.kindDeduction }

/** The ملخص sub-tab of a department: total, state mix, every item (dynamic) with its count and EGP total; the teachers' hours. */
export function DeptSummaryView({ dept, month, compare }: { dept: PayDept; month: string; compare: string | null }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const q = useDeptSummary(dept, month, compare, true)
  const d: DeptSummary | undefined = q.data
  return (
    <div className="fh-sum" data-testid="fh-dept-summary">
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {d && (
          <>
            {d.compareMonth && <p className="fh-hint" data-testid="fh-comparing">{tx(M.comparing, { month: monthLabel(d.compareMonth, locale) })}</p>}
            <Figure big label={tx(M.deptTotal)} metric={d.total} unit="money" compareMonth={d.compareMonth} />
            <StatusFigures statuses={d.statuses} people={d.people} compareMonth={d.compareMonth} />
            <AdvanceFigures advances={d.advances} compareMonth={d.compareMonth} />
            {d.noRate > 0 && <p className="fh-note" role="status">{tx(M.noRate, { n: d.noRate })}</p>}
            {d.hours && (
              <section className="fh-sum__block" aria-label={tx(M.hoursTitle)} data-testid="fh-hours">
                <h3 className="fh-h">{tx(M.hoursTitle)}</h3>
                <div className="fh-sum__grid">
                  <Figure label={tx(M.hoursTaught)} metric={d.hours.taught} unit="hours" compareMonth={d.compareMonth} />
                  <Figure label={tx(M.hoursPaid)} metric={d.hours.paid} unit="hours" compareMonth={d.compareMonth} />
                </div>
                <p className="fh-hint">{tx(M.hoursHint)}</p>
              </section>
            )}
            {dept !== 'teaching' && (
              <>
                <div className="fh-sum__grid">
                  <Figure label={tx(M.base)} metric={d.base} unit="money" compareMonth={d.compareMonth} />
                  <Figure label={tx(M.itemsTotal)} metric={d.itemsTotal} unit="money" compareMonth={d.compareMonth} />
                  <Figure label={tx(M.otherTotal)} metric={d.other} unit="money" compareMonth={d.compareMonth} />
                </div>
                <section className="fh-sum__block" aria-label={tx(M.itemsTitle)}>
                  <h3 className="fh-h">{tx(M.itemsTitle)}</h3>
                  <p className="fh-hint">{tx(M.itemsHint)}</p>
                  {d.items.length === 0 ? (
                    <EmptyState title={tx(M.itemsEmpty)} />
                  ) : (
                    <ul className="fh-list fh-sum__items" data-testid="fh-sum-items">
                      {d.items.map((r) => (
                        <li key={r.key} className="fh-sum__item">
                          <div className="fh-sum__itemhead">
                            <span className="fh-card__name">{r.name}</span>
                            <Badge tone={r.kind === 'deduction' ? 'warn' : 'ok'}>{tx(KIND_LABEL[r.kind] ?? M.kindBonus)}</Badge>
                            {r.source === 'adhoc' && <Badge>{tx(M.adhoc)}</Badge>}
                          </div>
                          <div className="fh-sum__pair">
                            <Figure label={tx(M.count)} metric={r.count} unit="count" compareMonth={d.compareMonth} />
                            <Figure label={tx(M.amount)} metric={r.amount} unit="money" compareMonth={d.compareMonth} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </QueryBoundary>
    </div>
  )
}
