import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Field } from '@/shared/components/Field'
import { describeScheduleError, useScheduleText } from '@/features/schedule/copy'
import { G } from './copy'
import { useSetRate, useTeacherRate } from './hooks'

/**
 * The teacher's hourly rate for the group, in a panel of its own. It is drawn only when the server lets this viewer read
 * the rate (GET /lesson-groups/:id/teacher-rate answers): a 403 -- Operations, Sales -- or any failure draws nothing at
 * all, so the pay is never even hinted at on the group's page.
 */
export function TeacherRatePanel({ groupId }: { groupId: string }) {
  const rate = useTeacherRate(groupId)
  if (rate.isLoading || rate.isError) return null
  return <RateForm groupId={groupId} current={rate.data ?? null} />
}

function RateForm({ groupId, current }: { groupId: string; current: { hourlyRate: number; currency: string; effectiveFrom: string } | null }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const save = useSetRate(groupId)
  const [amount, setAmount] = useState(current ? String(current.hourlyRate) : '')
  const [from, setFrom] = useState(current?.effectiveFrom ?? '')
  const valid = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && !!from
  return (
    <section className="card lg-rate" aria-label={tx(G.rateTitle)} data-testid="lg-rate-panel">
      <h2 className="card__title">{tx(G.rateTitle)}</h2>
      <p className="lg-hint">{tx(G.rateHint)}</p>
      {!current && <p className="lg-hint">{tx(G.rateNone)}</p>}
      <div className="lg-rate__row">
        <Field label={tx(G.rateAmount)} type="number" value={amount} onChange={setAmount} />
        <Field label={tx(G.rateFrom)} type="date" value={from} onChange={setFrom} />
      </div>
      {save.error != null && <p className="field__error" role="alert">{describeScheduleError(save.error, locale)}</p>}
      <button type="button" className="btn btn--primary" disabled={!valid || save.isPending} onClick={() => save.mutate({ hourlyRate: Number(amount), currency: current?.currency ?? 'EGP', effectiveFrom: from })}>
        {tx(G.rateSave)}
      </button>
    </section>
  )
}
