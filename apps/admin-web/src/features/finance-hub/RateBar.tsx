import { useId, useState } from 'react'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { ErrorLine } from '@/features/money-out/Forms'
import { useRate, useSetRate } from '@/features/payroll-engine/hooks'
import { I, useCopy, type Pair } from './copy'
import { useDateText } from './format'

const SOURCE: Record<string, Pair> = { manual: I.srcManual, fixed: I.srcFixed }
export const sourceLabel = (source: string | null): Pair => (source !== null && SOURCE[source]) || I.srcAuto

function RateDialog({ month, current, onClose }: { month: string; current: number | null; onClose: () => void }) {
  const tx = useCopy()
  const set = useSetRate()
  const ids = { rate: useId(), note: useId() }
  const [rate, setRate] = useState(current === null ? '' : String(current))
  const [note, setNote] = useState('')
  const ok = /^\d{1,4}(\.\d{1,4})?$/.test(rate.trim()) && Number(rate) >= 1 && Number(rate) <= 1000
  return (
    <Dialog
      title={tx(I.rateTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={set.isPending} />
          <button type="button" className="btn btn--primary" disabled={!ok || set.isPending} onClick={() => set.mutate({ rate: rate.trim(), month, ...(note.trim() ? { note: note.trim() } : {}) }, { onSuccess: onClose })}>
            {tx(I.rateEdit)}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="field__label" htmlFor={ids.rate}>{tx(I.rateValue)}</label>
        <input id={ids.rate} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={rate} onChange={(e) => setRate(e.target.value)} />
        <span className="field__hint">{ok ? tx(I.rateHint) : tx(I.rateBad)}</span>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={ids.note}>{tx(I.rateNote)}</label>
        <input id={ids.note} className="input" maxLength={200} autoComplete="off" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <ErrorLine error={set.error} />
    </Dialog>
  )
}

/**
 * PD-87: today's dollar rate, fetched automatically by the daily job (its date and source are shown). Only the owner may override it;
 * a department already sent to the owner keeps the rate it was sent with.
 */
export function RateBar({ month }: { month: string }) {
  const tx = useCopy()
  const date = useDateText()
  const q = useRate(month)
  const [open, setOpen] = useState(false)
  if (!q.data) return null
  const r = q.data.rate
  return (
    <div className="fh-rate" data-testid="fh-rate">
      <span className="fh-rate__text">
        <span className="fh-rate__label">{tx(I.rateToday)}</span>{' '}
        {r ? (
          <bdi>{tx(I.rateLine, { rate: r.egpPerUsd, date: date(r.date), source: tx(sourceLabel(r.source)) })}</bdi>
        ) : (
          tx(I.rateNone)
        )}
      </span>
      {q.data.canOverride && (
        <button type="button" className="btn" onClick={() => setOpen(true)}>{tx(I.rateEdit)}</button>
      )}
      {open && <RateDialog month={month} current={r?.egpPerUsd ?? null} onClose={() => setOpen(false)} />}
    </div>
  )
}
