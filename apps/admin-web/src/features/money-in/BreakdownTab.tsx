import { useState, type ReactNode } from 'react'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { Money } from '@/features/payments/Money'
import type { Breakdown, BreakdownRow } from './api'
import { CHILDREN_KEYS, M, PACKAGE_KEYS, bandLabels, useCopy } from './copy'
import { currentMonth } from './format'
import { useBreakdown, useSetBands } from './hooks'

export function BreakdownTab({ canManage }: { canManage: boolean }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const [month, setMonth] = useState(currentMonth())
  const [editing, setEditing] = useState(false)
  const q = useBreakdown(month)
  const d = q.data
  const pct = (n: number) => `${new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { maximumFractionDigits: 1 }).format(n)}%`
  return (
    <>
      <div className="mi-filters">
        <label className="field">
          <span className="field__label">{tx(M.month)}</span>
          <input className="input" type="month" dir="ltr" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        {canManage && (
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            {tx(M.editBands)}
          </button>
        )}
      </div>
      <p className="field__hint">{tx(M.breakdownIntro)}</p>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {d && (
          <>
            <p className="mi-summary" data-testid="breakdown-total">
              {d.totalFamilies === 0
                ? tx(M.breakdownEmpty)
                : tx(M.breakdownTotal, { families: d.totalFamilies, usd: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(d.totalUsdMinor / 100) })}
            </p>
            <BreakdownTable title={tx(M.byAmount)} rows={d.amount} label={(r, i) => <bdi dir="ltr">{bandLabels(d.bandsAed, d.amount.map((x) => x.key))[i] ?? r.key}</bdi>} pct={pct} />
            <BreakdownTable title={tx(M.byPackage)} rows={d.packageLength} label={(r) => (PACKAGE_KEYS[r.key] ? tx(PACKAGE_KEYS[r.key]!) : r.key)} pct={pct} />
            <BreakdownTable title={tx(M.byChildren)} rows={d.children} label={(r) => (CHILDREN_KEYS[r.key] ? tx(CHILDREN_KEYS[r.key]!) : r.key)} pct={pct} />
          </>
        )}
      </QueryBoundary>
      {editing && d && <BandsDialog current={d.bandsAed} onClose={() => setEditing(false)} />}
    </>
  )
}

function BreakdownTable({ title, rows, label, pct }: { title: string; rows: BreakdownRow[]; label: (r: BreakdownRow, i: number) => ReactNode; pct: (n: number) => string }) {
  const tx = useCopy()
  return (
    <section className="mi-sheet mi-break" aria-label={title}>
      <h2 className="mi-break__title">{title}</h2>
      <table className="mi-table mi-table--break">
        <thead>
          <tr>
            <th scope="col">{title}</th>
            <th scope="col">{tx(M.families)}</th>
            <th scope="col">{tx(M.usd)}</th>
            <th scope="col">{tx(M.share)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key} className="mi-row">
              <th scope="row" className="mi-who">
                {label(r, i)}
              </th>
              <td data-label={tx(M.families)}>{r.families}</td>
              <td data-label={tx(M.usd)}>
                <Money amountMinor={r.usdMinor} currency="USD" />
              </td>
              <td data-label={tx(M.share)}>
                <span className="mi-bar" aria-hidden="true">
                  <span style={{ inlineSize: `${Math.max(0, Math.min(100, r.percent))}%` }} />
                </span>
                <span className="mi-pct" dir="ltr">
                  {pct(r.percent)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Parses "200, 300, 500" into 1 to 6 ascending positive integers, or null. */
export function parseBands(text: string): number[] | null {
  const parts = text.split(/[,\s،]+/).filter(Boolean)
  if (parts.length < 1 || parts.length > 6) return null
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN))
  if (nums.some((n) => !Number.isInteger(n) || n <= 0)) return null
  for (let i = 1; i < nums.length; i++) if (nums[i]! <= nums[i - 1]!) return null
  return nums
}

function BandsDialog({ current, onClose }: { current: Breakdown['bandsAed']; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const save = useSetBands()
  const [text, setText] = useState(current.join(', '))
  const parsed = parseBands(text)
  return (
    <Dialog
      title={tx(M.bandsTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={!parsed || save.isPending} onClick={() => parsed && save.mutate(parsed, { onSuccess: onClose })}>
            {save.isPending ? tx(M.saving) : tx(M.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor="mi-bands">
          {tx(M.bandsLabel)}
        </label>
        <input id="mi-bands" className="input" dir="ltr" inputMode="numeric" value={text} aria-invalid={!parsed} onChange={(e) => setText(e.target.value)} />
        <span className="field__hint">{parsed ? tx(M.bandsHint) : tx(M.bandsInvalid)}</span>
      </div>
      {save.error != null && (
        <div className="field__error" role="alert">
          {save.error instanceof ApiError ? save.error.localized(locale) : tx({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })}
        </div>
      )}
    </Dialog>
  )
}
