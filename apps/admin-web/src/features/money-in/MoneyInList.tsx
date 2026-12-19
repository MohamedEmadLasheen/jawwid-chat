import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { ApiError } from '@/core/api/errors'
import { Money } from '@/features/payments/Money'
import { METHOD } from '@/features/payments/copy'
import type { PaymentMethod } from '@/features/payments/api'
import type { Department, MoneyInFilters, MoneyInRow, MoneyMethod } from './api'
import { M, useCopy } from './copy'
import { currentMonth } from './format'
import { useMoneyIn, useRetag } from './hooks'
import { NeedsMatching } from './NeedsMatching'

/** Staff choose only Stripe (card) and bank transfer; cash and invoice rows still appear, and still filter by their label. */
const FILTER_METHODS: readonly MoneyMethod[] = ['card', 'bank_transfer', 'cash', 'invoice']
const CURRENCIES = ['AED', 'USD', 'EGP', 'SAR', 'GBP', 'EUR']

export function MoneyInList({ canManage }: { canManage: boolean }) {
  const tx = useCopy()
  const [filters, setFilters] = useState<MoneyInFilters>({ month: currentMonth(), department: '', method: '', currency: '' })
  const [retag, setRetag] = useState<MoneyInRow | null>(null)
  const q = useMoneyIn(filters)
  const set = <K extends keyof MoneyInFilters>(key: K, value: MoneyInFilters[K]) => setFilters((f) => ({ ...f, [key]: value }))
  const data = q.data
  const methodName = (m: string) => (m in METHOD ? tx(METHOD[m as PaymentMethod]) : m)
  const dept = (d: Department) => tx(d === 'sales' ? M.sales : M.operations)

  return (
    <>
      {canManage && <NeedsMatching />}
      <form className="mi-filters" onSubmit={(e) => e.preventDefault()} aria-label={tx(M.title)}>
        <label className="field">
          <span className="field__label">{tx(M.month)}</span>
          <input className="input" type="month" dir="ltr" value={filters.month} onChange={(e) => e.target.value && set('month', e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{tx(M.department)}</span>
          <select className="select" value={filters.department} onChange={(e) => set('department', e.target.value as MoneyInFilters['department'])}>
            <option value="">{tx(M.anyDepartment)}</option>
            <option value="sales">{tx(M.sales)}</option>
            <option value="operations">{tx(M.operations)}</option>
          </select>
        </label>
        <label className="field">
          <span className="field__label">{tx(M.method)}</span>
          <select className="select" value={filters.method} onChange={(e) => set('method', e.target.value as MoneyInFilters['method'])}>
            <option value="">{tx(M.anyMethod)}</option>
            {FILTER_METHODS.map((m) => (
              <option key={m} value={m}>
                {methodName(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">{tx(M.currency)}</span>
          <select className="select" value={filters.currency} onChange={(e) => set('currency', e.target.value)}>
            <option value="">{tx(M.anyCurrency)}</option>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </form>

      {data && !data.booksStarted && (
        <p className="mi-notice" role="status" data-testid="books-not-started">
          {tx(M.booksNotStarted)}
        </p>
      )}

      <QueryBoundary
        isLoading={q.isLoading}
        error={q.error}
        isEmpty={data?.rows.length === 0}
        emptyTitle={tx(M.empty)}
        emptyIcon="payments"
        onRetry={() => void q.refetch()}
      >
        {data && (
          <section className="mi-sheet" aria-label={tx(M.title)}>
            <table className="mi-table">
              <thead>
                <tr>
                  <th scope="col">{tx(M.family)}</th>
                  <th scope="col">{tx(M.date)}</th>
                  <th scope="col">{tx(M.method)}</th>
                  <th scope="col">{tx(M.amount)}</th>
                  <th scope="col">{tx(M.usd)}</th>
                  <th scope="col">{tx(M.department)}</th>
                  <th scope="col">{tx(M.state)}</th>
                  {canManage && <th scope="col">{tx(M.actions)}</th>}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={`${r.source}:${r.id}`} className={r.voided ? 'mi-row mi-row--void' : 'mi-row'}>
                    <td data-label={tx(M.family)} className="mi-who">
                      {r.familyName ? <strong>{r.familyName}</strong> : <span className="mi-muted">{tx(M.noFamily)}</span>}
                    </td>
                    <td data-label={tx(M.date)}>
                      <time dir="ltr" dateTime={r.paidOn}>
                        {r.paidOn}
                      </time>
                    </td>
                    <td data-label={tx(M.method)}>{methodName(r.method)}</td>
                    <td data-label={tx(M.amount)}>
                      <Money amountMinor={r.amountMinor} currency={r.currency} />
                      {r.feeMinor != null && r.feeCurrency && (
                        <span className="mi-sub">{tx(M.fee, { amount: `${(r.feeMinor / 100).toFixed(2)} ${r.feeCurrency}` })}</span>
                      )}
                    </td>
                    <td data-label={tx(M.usd)}>
                      <Money amountMinor={r.usdMinor} currency="USD" />
                      {r.currency !== 'USD' && <span className="mi-sub" dir="ltr">{tx(M.rate, { rate: r.rateUnitsPerUsd })}</span>}
                    </td>
                    <td data-label={tx(M.department)}>
                      <Badge tone={r.department === 'sales' ? 'gold' : 'info'}>{dept(r.department)}</Badge>
                      {r.tagReason && <span className="mi-sub">{tx(M.tagReason, { reason: r.tagReason })}</span>}
                    </td>
                    <td data-label={tx(M.state)}>
                      <span className="mi-marks">
                        {r.refundedMinor > 0 && <Badge tone="warn">{tx(M.refunded, { amount: (r.refundedMinor / 100).toFixed(2) })}</Badge>}
                        {r.voided && <Badge tone="danger">{tx(M.voided)}</Badge>}
                        <Badge tone={r.posted ? 'ok' : 'outline'}>{r.posted ? tx(M.posted) : tx(M.notPosted)}</Badge>
                      </span>
                    </td>
                    {canManage && (
                      <td data-label={tx(M.actions)}>
                        <button type="button" className="btn" aria-label={`${tx(M.changeTag)}: ${r.familyName ?? r.id}`} onClick={() => setRetag(r)}>
                          {tx(M.changeTag)}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="mi-total">
                  <th scope="row" className="mi-who">
                    {tx(M.totals)}
                  </th>
                  <td colSpan={canManage ? 7 : 6}>
                    <dl className="mi-totals">
                      <div>
                        <dt>{tx(M.total)}</dt>
                        <dd data-testid="total-all">
                          <Money amountMinor={data.totals.usdMinor} currency="USD" />
                          <span className="mi-sub">{tx(M.payments, { n: data.totals.count })}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>{tx(M.sales)}</dt>
                        <dd data-testid="total-sales">
                          <Money amountMinor={data.totals.sales.usdMinor} currency="USD" />
                          <span className="mi-sub">{tx(M.payments, { n: data.totals.sales.count })}</span>
                        </dd>
                      </div>
                      <div>
                        <dt>{tx(M.operations)}</dt>
                        <dd data-testid="total-operations">
                          <Money amountMinor={data.totals.operations.usdMinor} currency="USD" />
                          <span className="mi-sub">{tx(M.payments, { n: data.totals.operations.count })}</span>
                        </dd>
                      </div>
                    </dl>
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        )}
      </QueryBoundary>

      {retag && <RetagDialog row={retag} onClose={() => setRetag(null)} />}
    </>
  )
}

function RetagDialog({ row, onClose }: { row: MoneyInRow; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const retag = useRetag()
  const [department, setDepartment] = useState<Department>(row.department === 'sales' ? 'operations' : 'sales')
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  return (
    <Dialog
      title={tx(M.changeTagFor, { name: row.familyName ?? row.id })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!trimmed || retag.isPending}
            onClick={() => retag.mutate({ source: row.source, id: row.id, department, reason: trimmed }, { onSuccess: onClose })}
          >
            {retag.isPending ? tx(M.saving) : tx(M.save)}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field__label">{tx(M.newDepartment)}</span>
        <select className="select" value={department} onChange={(e) => setDepartment(e.target.value as Department)}>
          <option value="sales">{tx(M.sales)}</option>
          <option value="operations">{tx(M.operations)}</option>
        </select>
      </label>
      <div className="field">
        <label className="field__label" htmlFor="mi-reason">
          {tx(M.reason)}
        </label>
        <textarea id="mi-reason" className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="field__hint">{tx(M.reasonRequired)}</span>
      </div>
      {retag.error != null && (
        <div className="field__error" role="alert">
          {retag.error instanceof ApiError ? retag.error.localized(locale) : tx({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })}
        </div>
      )}
    </Dialog>
  )
}
