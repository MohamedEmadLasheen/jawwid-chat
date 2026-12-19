import { useState } from 'react'
import { Badge } from '@/shared/components/Badge'
import { QueryBoundary } from '@/shared/components/States'
import { Money } from '@/features/payments/Money'
import { outApi, type MoneyOutFilters, type MoneyOutOptions, type MoneyOutRow } from './api'
import { LEDGER, M, PLATFORM, useCopy } from './copy'
import { currentMonth } from './format'
import { useMoneyOut } from './hooks'
import { AddAdsDialog, AddExpenseDialog, DepartmentSelect, LineSelect, ReverseDialog, useName } from './Forms'

function Marks({ r }: { r: MoneyOutRow }) {
  const tx = useCopy()
  return (
    <span className="mo-marks">
      {r.reversed && <Badge tone="danger">{tx(M.reversed)}</Badge>}
      {r.kind === 'reversal' && <Badge tone="warn">{tx(M.reversal)}</Badge>}
      {r.recurring && <Badge tone="outline">{tx(M.recurringMark)}</Badge>}
      <Badge tone={r.ledger === 'posted' ? 'ok' : r.ledger === 'waiting' ? 'waiting' : 'outline'}>{tx(LEDGER[r.ledger] ?? M.ledgerWaiting)}</Badge>
    </span>
  )
}

function ReceiptButton({ row, label }: { row: MoneyOutRow; label: string }) {
  const tx = useCopy()
  const [failed, setFailed] = useState(false)
  const open = async () => {
    setFailed(false)
    // The window opens at the click (so a phone does not block it), then goes to the signed link without a way back to this page.
    const w = window.open('', '_blank')
    if (w) w.opener = null
    try {
      const { url } = await outApi.receiptUrl(row.id)
      if (w) w.location.href = url
      else window.open(url, '_blank', 'noopener,noreferrer')
    } catch {
      w?.close()
      setFailed(true)
    }
  }
  return (
    <>
      <button type="button" className="btn" aria-label={tx(M.receiptFor, { name: label })} onClick={() => void open()}>
        {tx(M.receipt)}
      </button>
      {failed && (
        <span className="field__error" role="alert">
          {tx(M.receiptFailed)}
        </span>
      )}
    </>
  )
}

export function ExpensesList({ ads, canManage, options }: { ads: boolean; canManage: boolean; options: MoneyOutOptions | undefined }) {
  const tx = useCopy()
  const name = useName()
  const [filters, setFilters] = useState<MoneyOutFilters>({ month: currentMonth(), department: '', account: '', currency: '' })
  const [totalIn, setTotalIn] = useState<'USD' | 'EGP'>('USD')
  const [adding, setAdding] = useState(false)
  const [reversing, setReversing] = useState<MoneyOutRow | null>(null)
  const q = useMoneyOut({ ...filters, ...(ads ? { kind: 'ads' as const } : {}) })
  const set = (key: keyof MoneyOutFilters, value: string) => setFilters((f) => ({ ...f, [key]: value, ...(key === 'department' ? { account: '' } : {}) }))
  const data = q.data
  const egp = data?.egpPerUsd ?? null
  const showEgp = totalIn === 'EGP' && egp !== null
  const label = (r: MoneyOutRow) => (r.campaign ? `${r.campaign}` : r.note ? r.note : `${name(r.account)} ${r.date}`)
  const cols = ads ? 8 : 7

  return (
    <>
      <div className="mo-bar">
        {canManage && options && (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            {tx(ads ? M.addAds : M.add)}
          </button>
        )}
      </div>
      <form className="mo-filters" onSubmit={(e) => e.preventDefault()} aria-label={tx(ads ? M.adsTab : M.expensesTab)}>
        <label className="field">
          <span className="field__label">{tx(M.month)}</span>
          <input className="input" type="month" dir="ltr" value={filters.month} onChange={(e) => e.target.value && set('month', e.target.value)} />
        </label>
        {options && <DepartmentSelect options={options} value={filters.department} onChange={(v) => set('department', v)} label={tx(M.department)} any={tx(M.anyDepartment)} />}
        {options && !ads && <LineSelect options={options} department={filters.department} value={filters.account} onChange={(v) => set('account', v)} label={tx(M.moneyLine)} any={tx(M.anyLine)} />}
        <label className="field">
          <span className="field__label">{tx(M.currency)}</span>
          <select className="select" value={filters.currency} onChange={(e) => set('currency', e.target.value)}>
            <option value="">{tx(M.anyCurrency)}</option>
            {(options?.currencies ?? ['USD', 'EGP', 'AED', 'SAR']).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </form>

      {data && !data.booksStarted && (
        <p className="mo-notice" role="status" data-testid="books-not-started">
          {tx(M.booksNotStarted)}
        </p>
      )}

      <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={data?.rows.length === 0} emptyTitle={tx(ads ? M.emptyAds : M.empty)} emptyIcon="payments" onRetry={() => void q.refetch()}>
        {data && (
          <section className="mo-sheet" aria-label={tx(ads ? M.adsTab : M.expensesTab)}>
            <table className="mo-table">
              <thead>
                <tr>
                  <th scope="col">{tx(M.date)}</th>
                  {ads ? (
                    <>
                      <th scope="col">{tx(M.platform)}</th>
                      <th scope="col">{tx(M.campaign)}</th>
                      <th scope="col">{tx(M.period)}</th>
                    </>
                  ) : (
                    <>
                      <th scope="col">{tx(M.department)}</th>
                      <th scope="col">{tx(M.note)}</th>
                    </>
                  )}
                  <th scope="col">{tx(M.amount)}</th>
                  <th scope="col">{tx(M.usd)}</th>
                  <th scope="col">{tx(M.state)}</th>
                  <th scope="col">{tx(M.actions)}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className={r.reversed ? 'mo-row mo-row--void' : r.kind === 'reversal' ? 'mo-row mo-row--rev' : 'mo-row'}>
                    <td data-label={tx(M.date)}>
                      <time dir="ltr" dateTime={r.date}>
                        {r.date}
                      </time>
                    </td>
                    {ads ? (
                      <>
                        <td data-label={tx(M.platform)}>{r.adsPlatform ? tx(PLATFORM[r.adsPlatform] ?? { en: r.adsPlatform, ar: r.adsPlatform }) : ''}</td>
                        <td data-label={tx(M.campaign)} className="mo-who">
                          <strong>{r.campaign}</strong>
                        </td>
                        <td data-label={tx(M.period)}>
                          {r.periodFrom && r.periodTo ? (
                            <bdi dir="ltr">
                              {r.periodFrom} – {r.periodTo}
                            </bdi>
                          ) : null}
                        </td>
                      </>
                    ) : (
                      <>
                        <td data-label={tx(M.department)}>
                          <strong>{name(r.account)}</strong>
                          <span className="mo-sub">{name(r.department)}</span>
                        </td>
                        <td data-label={tx(M.note)} className="mo-who">
                          {r.note ?? ''}
                          {r.kind === 'reversal' && r.reverseReason && <span className="mo-sub">{tx(M.reverseReasonShown, { reason: r.reverseReason })}</span>}
                        </td>
                      </>
                    )}
                    <td data-label={tx(M.amount)}>
                      <Money amountMinor={r.amountMinor} currency={r.currency} />
                    </td>
                    <td data-label={tx(M.usd)}>
                      <Money amountMinor={r.usdMinor} currency="USD" />
                      {r.currency !== 'USD' && (
                        <span className="mo-sub">
                          <bdi dir="ltr">{tx(M.rate, { rate: r.rateUnitsPerUsd })}</bdi>
                        </span>
                      )}
                    </td>
                    <td data-label={tx(M.state)}>
                      <Marks r={r} />
                    </td>
                    <td data-label={tx(M.actions)}>
                      <span className="mo-actions">
                        {r.hasReceipt && <ReceiptButton row={r} label={label(r)} />}
                        {canManage && r.kind !== 'reversal' && !r.reversed && (
                          <button type="button" className="btn" aria-label={tx(M.reverseFor, { name: label(r) })} onClick={() => setReversing(r)}>
                            {tx(M.reverse)}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="mo-total">
                  <th scope="row" className="mo-who">
                    {tx(M.totals)}
                  </th>
                  <td colSpan={cols - 1}>
                    <div className="mo-totalbox">
                      <span data-testid="total-all">
                        <strong>{tx(M.total)}: </strong>
                        {showEgp ? <Money amountMinor={Math.round(data.totals.usdMinor * egp)} currency="EGP" /> : <Money amountMinor={data.totals.usdMinor} currency="USD" />}
                        <span className="mo-sub">{tx(M.rows, { n: data.totals.count })}</span>
                      </span>
                      {egp !== null && (
                        <span className="mo-toggle" role="group" aria-label={tx(M.totalIn)}>
                          {(['USD', 'EGP'] as const).map((c) => (
                            <button key={c} type="button" className={totalIn === c ? 'btn btn--primary' : 'btn'} aria-pressed={totalIn === c} onClick={() => setTotalIn(c)}>
                              {c}
                            </button>
                          ))}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>
        )}
      </QueryBoundary>
      {adding && options && (ads ? <AddAdsDialog options={options} onClose={() => setAdding(false)} /> : <AddExpenseDialog options={options} onClose={() => setAdding(false)} />)}
      {reversing && <ReverseDialog row={reversing} label={label(reversing)} onClose={() => setReversing(null)} />}
    </>
  )
}
