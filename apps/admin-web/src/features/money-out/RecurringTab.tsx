import { useState } from 'react'
import { QueryBoundary } from '@/shared/components/States'
import { Money } from '@/features/payments/Money'
import type { MoneyOutOptions, RecurringDraft } from './api'
import { M, useCopy } from './copy'
import { parseAmount } from './format'
import { useConfirmDraft, useRecurring, useSkipDraft, useStopRecurring } from './hooks'
import { AddRecurringDialog, ErrorLine, useName } from './Forms'

function Draft({ d }: { d: RecurringDraft }) {
  const tx = useCopy()
  const name = useName()
  const confirm = useConfirmDraft()
  const skip = useSkipDraft()
  const [amount, setAmount] = useState((d.amountMinor / 100).toFixed(2))
  const parsed = parseAmount(amount)
  const busy = confirm.isPending || skip.isPending
  return (
    <li className="mo-draft">
      <div className="mo-draft__what">
        <strong>{d.name}</strong>
        <span className="mo-sub">
          {name(d.department)} · {name(d.account)}
        </span>
        <span className="mo-sub">
          {tx(M.due)}: <bdi dir="ltr">{d.dueDate}</bdi>
        </span>
      </div>
      <div className="mo-draft__how">
        <div className="field">
          <label className="field__label" htmlFor={`mo-draft-${d.id}`}>
            {tx(M.draftAmount, { name: d.name })}
          </label>
          <span className="mo-amount">
            <input id={`mo-draft-${d.id}`} className="input" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <span className="mo-sub" dir="ltr">
              {d.currency}
            </span>
          </span>
        </div>
        <span className="mo-actions">
          <button type="button" className="btn btn--primary" disabled={!parsed || busy} onClick={() => parsed && confirm.mutate({ id: d.id, amount: parsed })}>
            {tx(M.confirm)}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => skip.mutate(d.id)}>
            {tx(M.skip)}
          </button>
        </span>
        <ErrorLine error={confirm.error ?? skip.error} />
      </div>
    </li>
  )
}

export function RecurringTab({ options }: { options: MoneyOutOptions | undefined }) {
  const tx = useCopy()
  const name = useName()
  const q = useRecurring(true)
  const stop = useStopRecurring()
  const [adding, setAdding] = useState(false)
  const data = q.data
  return (
    <>
      <div className="mo-bar">
        {options && (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            {tx(M.addRecurring)}
          </button>
        )}
      </div>
      <QueryBoundary isLoading={q.isLoading} error={q.error} isEmpty={false} emptyTitle="" onRetry={() => void q.refetch()}>
        {data && (
          <>
            <section className="mo-sheet mo-section" aria-labelledby="mo-drafts">
              <h2 id="mo-drafts" className="mo-section__title">
                {tx(M.draftsTitle)}
              </h2>
              <p className="mo-hint">{tx(M.draftsHint)}</p>
              {data.drafts.length === 0 ? (
                <p className="mo-muted">{tx(M.draftsEmpty)}</p>
              ) : (
                <ul className="mo-list">
                  {data.drafts.map((d) => (
                    <Draft key={d.id} d={d} />
                  ))}
                </ul>
              )}
            </section>
            <section className="mo-sheet mo-section" aria-labelledby="mo-recurring">
              <h2 id="mo-recurring" className="mo-section__title">
                {tx(M.recurringTitle)}
              </h2>
              {data.items.length === 0 ? (
                <p className="mo-muted">{tx(M.recurringEmpty)}</p>
              ) : (
                <ul className="mo-list">
                  {data.items.map((i) => (
                    <li key={i.id} className="mo-draft">
                      <div className="mo-draft__what">
                        <strong>{i.name}</strong>
                        <span className="mo-sub">
                          {name(i.department)} · {name(i.account)}
                        </span>
                        <span className="mo-sub">{tx(M.dayShort, { n: i.dayOfMonth })}</span>
                        {i.note && <span className="mo-sub">{i.note}</span>}
                      </div>
                      <div className="mo-draft__how">
                        <Money amountMinor={i.amountMinor} currency={i.currency} />
                        {i.active ? (
                          <button type="button" className="btn" aria-label={tx(M.stopFor, { name: i.name })} disabled={stop.isPending} onClick={() => stop.mutate(i.id)}>
                            {tx(M.stop)}
                          </button>
                        ) : (
                          <span className="mo-muted">{tx(M.stopped)}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <ErrorLine error={stop.error} />
            </section>
          </>
        )}
      </QueryBoundary>
      {adding && options && <AddRecurringDialog options={options} onClose={() => setAdding(false)} />}
    </>
  )
}
