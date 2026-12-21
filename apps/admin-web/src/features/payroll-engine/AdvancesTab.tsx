import { useId, useState } from 'react'
import { Badge } from '@/shared/components/Badge'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { useI18n } from '@/core/i18n/I18nProvider'
import { moneyParts } from '@/features/instalments/copy'
import { ErrorLine } from '@/features/money-out/Forms'
import { currentMonth, parseAmount } from '@/features/money-out/format'
import type { Advance, AdvanceCurrency, AdvanceList } from './api'
import { A, useCopy } from './copy'
import { useAddAdvance, useAdvances, useRemoveAdvance, useSetAdvanceInstallment } from './hooks'

/** One amount with its currency, as the numeral and unit text (for a sentence). */
function useMoneyText() {
  const { locale } = useI18n()
  return (minor: number, currency: string | null) => {
    const { number, unit } = moneyParts(minor, currency ?? 'EGP', locale)
    return `${number} ${unit}`
  }
}

const CURRENCIES: readonly AdvanceCurrency[] = ['EGP', 'USD', 'AED']

/** The typed amount in EGP at today's rates (units per USD); null without a rate. Only a preview: the server converts and stores. */
function previewEgp(amount: string, currency: AdvanceCurrency, fx: AdvanceList['fx']): number | null {
  const n = Number(amount)
  if (!Number.isFinite(n)) return null
  if (currency === 'EGP') return n
  const from = fx?.[currency]
  const egp = fx?.EGP
  if (!from || !egp) return null
  return (n / from) * egp
}

function AddAdvanceDialog({ kind, id, fx, onClose }: { kind: 'teacher' | 'staff'; id: string; fx: AdvanceList['fx']; onClose: () => void }) {
  const tx = useCopy()
  const text = useMoneyText()
  const add = useAddAdvance()
  const ids = { amount: useId(), cur: useId(), inst: useId(), month: useId(), note: useId() }
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState<AdvanceCurrency>('EGP')
  const [installment, setInstallment] = useState('')
  const [startMonth, setStartMonth] = useState(currentMonth())
  const [note, setNote] = useState('')
  const a = parseAmount(amount)
  const i = parseAmount(installment)
  const egp = a ? previewEgp(a, currency, fx) : null
  const noRate = currency !== 'EGP' && !!a && egp === null
  const tooBig = egp !== null && i !== null && Number(i) > egp + 0.005
  const ok = a !== null && i !== null && !noRate && !tooBig && /^\d{4}-\d{2}$/.test(startMonth)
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
            onClick={() => a && i && add.mutate({ kind, id, amount: a, currency, installment: i, startMonth, note: note.trim() || undefined }, { onSuccess: onClose })}
          >
            {add.isPending ? tx(A.saving) : tx(A.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={ids.cur}>{tx(A.currency)}</label>
        <SearchableSelect id={ids.cur} className="select" value={currency} onValueChange={(v) => setCurrency(v as AdvanceCurrency)}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </SearchableSelect>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.amount}>{tx(A.amount)}</label>
        <input id={ids.amount} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {currency !== 'EGP' && egp !== null && (
          <span className="field__hint">{tx(A.inEgp, { amount: text(Math.round(egp * 100), 'EGP') })} · {tx(A.rateLine)}</span>
        )}
        {noRate && <span className="field__error">{tx(A.noRate)}</span>}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.inst}>{tx(A.installmentEgp)}</label>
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

/** The owner alone changes the monthly installment of an advance once it is set. */
function InstallmentDialog({ advance, onClose }: { advance: Advance; onClose: () => void }) {
  const tx = useCopy()
  const set = useSetAdvanceInstallment()
  const id = useId()
  const [value, setValue] = useState((advance.installmentMinor / 100).toFixed(2).replace(/\.00$/, ''))
  const v = parseAmount(value)
  const tooBig = v !== null && Math.round(Number(v) * 100) > advance.amountMinor
  return (
    <Dialog
      title={tx(A.changeInstallmentTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={set.isPending} />
          <button type="button" className="btn btn--primary" disabled={!v || tooBig || set.isPending} onClick={() => v && set.mutate({ id: advance.id, installment: v }, { onSuccess: onClose })}>
            {set.isPending ? tx(A.saving) : tx(A.save)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={id}>{tx(A.installmentEgp)}</label>
        <input id={id} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="field__hint">{tooBig ? tx(A.installmentBad) : tx(A.amountHint)}</span>
      </div>
      <ErrorLine error={set.error} />
    </Dialog>
  )
}

function AdvanceCard({ advance, canInput, canSetInstallment }: { advance: Advance; canInput: boolean; canSetInstallment: boolean }) {
  const tx = useCopy()
  const text = useMoneyText()
  const remove = useRemoveAdvance()
  const [changing, setChanging] = useState(false)
  const cur = advance.currency
  const o = advance.original
  return (
    <article className="tf-entry">
      <p className="tf-entry__body">
        {tx(A.summary, { amount: text(advance.amountMinor, cur), taken: text(advance.takenMinor, cur), remaining: text(advance.remainingMinor, cur) })}
        {advance.remainingMinor === 0 && <Badge tone="ok">{tx(A.paidOff)}</Badge>}
      </p>
      {o && (
        <p className="field__hint">
          {o.egpPerUsd ? tx(A.originalRate, { amount: text(o.minor, o.currency), rate: String(o.egpPerUsd) }) : tx(A.original, { amount: text(o.minor, o.currency) })}
        </p>
      )}
      <p className="field__hint">{tx(A.installmentLine, { amount: text(advance.installmentMinor, cur), month: advance.startMonth })}</p>
      {advance.note && <p className="field__hint" dir="auto">{advance.note}</p>}
      {advance.installments.map((n) => (
        <p key={n.month} className="field__hint">{tx(A.takenIn, { month: n.month, amount: text(n.amountMinor, cur) })}</p>
      ))}
      {canSetInstallment && advance.remainingMinor > 0 && (
        <button type="button" className="btn btn--sm" onClick={() => setChanging(true)}>{tx(A.changeInstallment)}</button>
      )}
      {canInput && advance.canDelete && (
        <button type="button" className="btn btn--sm btn--danger" disabled={remove.isPending} onClick={() => remove.mutate(advance.id)}>
          {remove.isPending ? tx(A.removing) : tx(A.remove)}
        </button>
      )}
      <ErrorLine error={remove.error} />
      {changing && <InstallmentDialog advance={advance} onClose={() => setChanging(false)} />}
    </article>
  )
}

/**
 * PD-82: the السلف tab of a teacher's or an employee's file. The server decides who enters (the owner, the person's department manager)
 * and who changes the installment (the owner); it converts to EGP and computes the installments and the balance. This only lays them out.
 */
export function AdvancesTab({ kind = 'teacher', id, teacherId }: { kind?: 'teacher' | 'staff'; id?: string; teacherId?: string }) {
  const tx = useCopy()
  const text = useMoneyText()
  const payeeId = id ?? teacherId ?? ''
  const q = useAdvances(kind, payeeId)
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
            {data.needsSalary && <p className="tf-note tf-note--waiting" role="note">{tx(A.needsSalary)}</p>}
            {data.advances.length === 0 ? (
              <EmptyState title={tx(A.empty)} />
            ) : (
              <>
                {data.advances.map((a) => (
                  <AdvanceCard key={a.id} advance={a} canInput={data.canInput} canSetInstallment={data.canSetInstallment === true} />
                ))}
                <p className="tf-entry__body">
                  {tx(A.total)}: <strong>{text(data.remainingMinor, 'EGP')}</strong>
                </p>
              </>
            )}
          </>
        )}
      </QueryBoundary>
      {adding && <AddAdvanceDialog kind={kind} id={payeeId} fx={data?.fx ?? null} onClose={() => setAdding(false)} />}
    </section>
  )
}
