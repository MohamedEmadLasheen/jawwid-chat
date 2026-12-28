import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Field } from '@/shared/components/Field'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { formatMoney } from '@/features/instalments/copy'
import { describeScheduleError, useScheduleText } from '@/features/schedule/copy'
import type { GroupDetail, PriceKind } from './api'
import { G, PRICE_KIND_TEXT } from './copy'
import { useAddMember, useJoinPreview, useLearnerOptions } from './hooks'
import { hasRoom, toMinor } from './model'

/**
 * Add a student. The late-join calculation (only the lessons left are paid) is read and SHOWN before the confirm
 * button does anything: the student must be chosen and the preview read first. A grant or an offer carries its own
 * price (zero for a grant).
 */
export function AddStudentDialog({ group, onClose }: { group: GroupDetail; onClose: () => void }) {
  const { locale, number } = useI18n()
  const tx = useScheduleText()
  const uid = useId()
  const add = useAddMember(group.id)
  const learners = useLearnerOptions()
  const [learnerId, setLearnerId] = useState('')
  const [joinOn, setJoinOn] = useState('')
  const [kind, setKind] = useState<PriceKind>('normal')
  const [price, setPrice] = useState('')
  const preview = useJoinPreview(group.id, learnerId, joinOn)
  const inGroup = new Set(group.members.map((m) => m.learnerId))
  const options = (learners.data?.students ?? []).filter((s) => !inGroup.has(s.id)).map((s) => ({ value: s.id, label: s.name, hint: s.family.displayName }))
  const own = kind === 'grant' ? 0 : toMinor(price)
  const ownOk = kind === 'normal' || (kind === 'grant') || (own !== null && own < group.priceMinor)
  const room = hasRoom(group)
  const money = (m: number, c?: string) => formatMoney(m, c ?? group.currency, locale)
  const ready = !!learnerId && !!preview.data && ownOk && room

  return (
    <Dialog
      title={tx(G.addStudent)}
      variant="sheet"
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={!ready || add.isPending}
            onClick={() => add.mutate({ learnerId, priceKind: kind, ...(kind !== 'normal' && own !== null ? { priceMinor: own } : {}), ...(joinOn ? { joinOn } : {}) }, { onSuccess: onClose })}
          >
            {tx(G.confirmAdd)}
          </button>
        </>
      }
    >
      {!room && <p className="field__error" role="alert">{tx(G.full)}</p>}
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-l`}>{tx(G.pickStudent)}</label>
        <SearchableSelect id={`${uid}-l`} className="select" value={learnerId} options={options} placeholder={tx(G.choose)} onValueChange={setLearnerId} />
      </div>
      <Field label={tx(G.joinOn)} type="date" value={joinOn} onChange={setJoinOn} />
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-k`}>{tx(G.priceKind)}</label>
        <SearchableSelect id={`${uid}-k`} className="select" value={kind} clearable={false} onValueChange={(v) => setKind(v as PriceKind)} options={(['normal', 'grant', 'offer'] as const).map((k) => ({ value: k, label: tx(PRICE_KIND_TEXT[k]) }))} />
      </div>
      {kind === 'offer' && <Field label={tx(G.ownPrice)} type="number" value={price} onChange={setPrice} error={price && !ownOk ? tx(G.needPrice) : null} />}
      {learnerId && (
        <section className="sc-group__sub lg-join" aria-label={tx(G.joinCalc)} data-testid="lg-join-preview">
          <h3 className="sc-group__title">{tx(G.joinCalc)}</h3>
          {preview.data ? (
            <dl className="sc-details">
              <div className="kv"><dt className="kv__k">{tx(G.joinLessonsLeft)}</dt><dd className="kv__v">{number(preview.data.lessonsLeft)}</dd></div>
              <div className="kv"><dt className="kv__k">{tx(G.joinPerLesson)}</dt><dd className="kv__v">{money(preview.data.pricePerLessonMinor, preview.data.currency)}</dd></div>
              <div className="kv"><dt className="kv__k">{tx(G.joinDue)}</dt><dd className="kv__v"><strong>{kind === 'grant' ? money(0) : money(preview.data.amountDueMinor, preview.data.currency)}</strong></dd></div>
            </dl>
          ) : (
            <p className="lg-hint">{preview.isError ? tx(G.joinNoCalc) : tx(G.loadingStudents)}</p>
          )}
        </section>
      )}
      {add.error != null && <p className="field__error" role="alert">{describeScheduleError(add.error, locale)}</p>}
    </Dialog>
  )
}
