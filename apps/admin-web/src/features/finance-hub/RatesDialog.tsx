import { useId, useState } from 'react'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { ErrorLine } from '@/features/money-out/Forms'
import type { AwardRates } from '@/features/payroll-engine/api'
import { useAwardRates, useSetAwardRates } from '@/features/payroll-engine/hooks'
import { P, R, useCopy } from './copy'

type Key = keyof AwardRates
const FIELDS: ReadonlyArray<{ key: Key; label: (typeof R)[keyof typeof R] }> = [
  { key: 'salesCommissionUsdMinor', label: R.sales },
  { key: 'renewal3mUsdMinor', label: R.renewal3m },
  { key: 'renewal6mUsdMinor', label: R.renewal6m },
  { key: 'crossSellUsdMinor', label: R.crossSell },
]
const toText = (minor: number | null) => (minor === null ? '' : (minor / 100).toFixed(2))
/** '' = not set (null); "5" or "5.25" = USD in minor units; anything else is invalid (undefined). */
function toMinor(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined
  return Math.round(Number(t) * 100)
}

/** PD-84 (owner only): the four USD amounts of the supervisor and sales bonuses. Empty means "not decided yet": its payslip line shows 0 and says so. */
export function RatesDialog({ onClose }: { onClose: () => void }) {
  const tx = useCopy()
  const q = useAwardRates()
  return (
    <Dialog title={tx(R.title)} onClose={onClose} footer={q.data ? undefined : <DialogCancelButton onClick={onClose} />}>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && <RatesForm rates={q.data.rates} onClose={onClose} />}
      </QueryBoundary>
    </Dialog>
  )
}

function RatesForm({ rates, onClose }: { rates: AwardRates; onClose: () => void }) {
  const tx = useCopy()
  const save = useSetAwardRates()
  const base = useId()
  const [text, setText] = useState<Record<Key, string>>(() => ({
    salesCommissionUsdMinor: toText(rates.salesCommissionUsdMinor), renewal3mUsdMinor: toText(rates.renewal3mUsdMinor),
    renewal6mUsdMinor: toText(rates.renewal6mUsdMinor), crossSellUsdMinor: toText(rates.crossSellUsdMinor),
  }))
  const parsed = FIELDS.map((f) => toMinor(text[f.key]))
  const ok = parsed.every((v) => v !== undefined)
  const submit = () => {
    const body = Object.fromEntries(FIELDS.map((f, i) => [f.key, parsed[i]])) as unknown as AwardRates
    save.mutate(body, { onSuccess: onClose })
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) submit() }}>
      <p className="fh-hint">{tx(R.hint)}</p>
      {FIELDS.map((f, i) => (
        <div className="field" key={f.key}>
          <label className="field__label" htmlFor={`${base}-${f.key}`}>{tx(f.label)}</label>
          <input
            id={`${base}-${f.key}`} className="input" dir="ltr" inputMode="decimal" autoComplete="off" placeholder="—"
            value={text[f.key]} onChange={(e) => setText({ ...text, [f.key]: e.target.value })}
          />
          {parsed[i] === undefined && <span className="field__hint">{tx(R.bad)}</span>}
        </div>
      ))}
      <ErrorLine error={save.error} />
      <div className="fh-actions">
        <DialogCancelButton onClick={onClose} disabled={save.isPending} />
        <button type="submit" className="btn btn--primary" disabled={!ok || save.isPending}>{save.isPending ? tx(P.saving) : tx(P.save)}</button>
      </div>
    </form>
  )
}
