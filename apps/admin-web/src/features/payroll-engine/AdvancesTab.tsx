import { useId, useState } from 'react'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { useI18n } from '@/core/i18n/I18nProvider'
import { moneyParts } from '@/features/instalments/copy'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth, parseAmount } from '@/features/money-out/format'
import type { Advance } from './api'
import { A, useCopy } from './copy'
import { useAddAdvance, useAdvances, useRemoveAdvance } from './hooks'

/** One amount with its currency, as the numeral and unit text (for a sentence). */
function useMoneyText() {
  const { locale } = useI18n()
  return (minor: number, currency: string | null) => {
    const { number, unit } = moneyParts(minor, currency ?? 'EGP', locale)
    return `${number} ${unit}`
  }
}

function AddAdvanceDialog({ teacherId, onClose }: { teacherId: string; onClose: () => void }) {
  const tx = useCopy()
  const add = useAddAdvance()
  const ids = { amount: useId(), inst: useId(), month: useId(), note: useId() }
  const [amount, setAmount] = useState('')
  const [installment, setInstallment] = useState('')
  const [startMonth, setStartMonth] = useState(currentMonth())
  const [note, setNote] = useState('')
  const a = parseAmount(amount)
  const i = parseAmount(installment)
  const tooBig = a !== null && i !== null && Number(i) > Number(a)
  const ok = a !== null && i !== null && !tooBig && /^\d{4}-\d{2}$/.test(startMonth)
  return (
    <Dialog
      title={tx(A.add)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={add.isPending} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!ok || add.isPending}
            onClick={() => a && i && add.mutate({ kind: 'teacher', id: teacherId, amount: a, installment: i, startMonth, note: note.trim() || undefined }, { onSuccess: onClose })}
          >
            {add.isPending ? tx(A.saving) : tx(A.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={ids.amount}>{tx(A.amount)}</label>
        <input id={ids.amount} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.inst}>{tx(A.installment)}</label>
        <input id={ids.inst} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={installment} onChange={(e) => setInstallment(e.target.value)} />
        <span className="field__hint">{tooBig ? tx(A.installmentBad) : (a || amount === '') && (i || installment === '') ? tx(A.amountHint) : tx(A.amountBad)}</span>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.month}>{tx(A.startMonth)}</label>
        <input id={ids.month} className="input" type="month" dir="ltr" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.note}>{tx(A.note)}</label>
        <input id={ids.note} className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <ErrorLine error={add.error} />
    </Dialog>
  )
}

function AdvanceCard({ advance, currency, canInput }: { advance: Advance; currency: string | null; canInput: boolean }) {
  const tx = useCopy()
  const text = useMoneyText()
  const remove = useRemoveAdvance()
  const cur = advance.currency ?? currency
  return (
    <article className="tf-entry">
      <p className="tf-entry__body">
        {tx(A.summary, { amount: text(advance.amountMinor, cur), taken: text(advance.takenMinor, cur), remaining: text(advance.remainingMinor, cur) })}
        {advance.remainingMinor === 0 && <Badge tone="ok">{tx(A.paidOff)}</Badge>}
      </p>
      <p className="field__hint">{tx(A.installmentLine, { amount: text(advance.installmentMinor, cur), month: advance.startMonth })}</p>
      {advance.note && <p className="field__hint" dir="auto">{advance.note}</p>}
      {advance.installments.map((n) => (
        <p key={n.month} className="field__hint">{tx(A.takenIn, { month: n.month, amount: text(n.amountMinor, cur) })}</p>
      ))}
      {canInput && advance.canDelete && (
        <button type="button" className="btn btn--sm btn--danger" disabled={remove.isPending} onClick={() => remove.mutate(advance.id)}>
          {remove.isPending ? tx(A.removing) : tx(A.remove)}
        </button>
      )}
      <ErrorLine error={remove.error} />
    </article>
  )
}

/** PD-82: the السلف tab of a teacher's admin file. The server computes the installments and the balance; this only lays them out. */
export function AdvancesTab({ teacherId }: { teacherId: string }) {
  const tx = useCopy()
  const text = useMoneyText()
  const q = useAdvances('teacher', teacherId)
  const [adding, setAdding] = useState(false)
  const data = q.data
  return (
    <section className="tf-section" aria-labelledby="tf-advances">
      <div className="tf-section__head">
        <h2 id="tf-advances" className="tf-section__title">{tx(A.title)}</h2>
        {data?.canInput && (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            {tx(A.add)}
          </button>
        )}
      </div>
      <p className="field__hint">{tx(A.hint)}</p>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {data && (
          <>
            {data.currency === null && <p className="tf-note tf-note--waiting" role="note">{tx(A.noTerms)}</p>}
            {data.advances.length === 0 ? (
              <EmptyState title={tx(A.empty)} />
            ) : (
              <>
                {data.advances.map((a) => (
                  <AdvanceCard key={a.id} advance={a} currency={data.currency} canInput={data.canInput} />
                ))}
                <p className="tf-entry__body">
                  {tx(A.total)}: <strong>{text(data.remainingMinor, data.currency)}</strong>
                </p>
              </>
            )}
          </>
        )}
      </QueryBoundary>
      {adding && <AddAdvanceDialog teacherId={teacherId} onClose={() => setAdding(false)} />}
    </section>
  )
}
