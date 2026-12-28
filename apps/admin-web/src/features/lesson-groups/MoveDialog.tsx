import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { describeScheduleError, useScheduleText } from '@/features/schedule/copy'
import { formatMoney } from '@/features/instalments/copy'
import type { GroupSummary, MoveBody, MoveEnd, MovePreview } from './api'
import { G } from './copy'
import { useConfirmMove, useMovePreview } from './hooks'
import { toMinor } from './model'

/**
 * Move a student to private lessons or to another group. The lessons left carry over by VALUE; the student may pay
 * extra for more lessons. The calculation is read from the server and shown BEFORE the move can be confirmed; the
 * confirm button stays off until a preview has been read, and any change of the choice discards it.
 */
export function MoveDialog({
  learner,
  from,
  groups,
  onClose,
  onDone,
}: {
  learner: { id: string; name: string }
  from: MoveEnd
  /** The other groups the student may move to. */
  groups: GroupSummary[]
  onClose: () => void
  onDone: () => void
}) {
  const { locale, number } = useI18n()
  const tx = useScheduleText()
  const uid = useId()
  const [target, setTarget] = useState<string>('private')
  const [extra, setExtra] = useState('0')
  const [privatePrice, setPrivatePrice] = useState('')
  const [shown, setShown] = useState<MovePreview | null>(null)
  const preview = useMovePreview()
  const confirm = useConfirmMove()
  const privateMinor = toMinor(privatePrice)
  const to: MoveEnd = target === 'private' ? { type: 'private', ...(privateMinor !== null ? { pricePerLessonMinor: privateMinor } : {}) } : { type: 'group', groupId: target }
  const needsPrice = target === 'private' && privateMinor === null
  const body: MoveBody = { learnerId: learner.id, from, to }
  const money = (minor: number, cur?: string) => formatMoney(minor, cur ?? 'EGP', locale)
  const reset = () => setShown(null)
  const extraLessons = Math.max(0, Math.floor(Number(extra) || 0))
  const read = (lessons: number) => preview.mutate({ ...body, ...(lessons ? { extraLessons: lessons } : {}) } as MoveBody, { onSuccess: setShown })
  const options = [{ value: 'private', label: tx(G.movePrivate) }, ...groups.map((g) => ({ value: g.id, label: g.name }))]
  const error = (preview.error ?? confirm.error) as unknown

  return (
    <Dialog
      title={tx(G.moveTitle, { name: learner.name })}
      variant="sheet"
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn" disabled={preview.isPending || needsPrice} onClick={() => read(extraLessons)}>{tx(G.movePreview)}</button>
          <button type="button" className="btn btn--primary" disabled={!shown || shown.canConfirm === false || confirm.isPending} title={shown ? undefined : tx(G.moveNeedPreview)} onClick={() => confirm.mutate({ ...body, extraLessons }, { onSuccess: onDone })}>
            {tx(G.moveConfirm)}
          </button>
        </>
      }
    >
      <p className="lg-hint">{tx(G.moveHint)}</p>
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-to`}>{tx(G.moveTo)}</label>
        <SearchableSelect id={`${uid}-to`} className="select" value={target} clearable={false} options={options} onValueChange={(v) => { setTarget(v); reset() }} />
      </div>
      {target === 'private' && (
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-p`}>{tx(G.movePrivatePrice)}</label>
          <input id={`${uid}-p`} className="input" type="number" min={0} dir="ltr" value={privatePrice} onChange={(e) => { setPrivatePrice(e.target.value); reset() }} />
        </div>
      )}
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-x`}>{tx(G.moveExtraLessons)}</label>
        <input id={`${uid}-x`} className="input" type="number" min={0} dir="ltr" value={extra} onChange={(e) => { setExtra(e.target.value); reset() }} />
      </div>
      {shown ? (
        <dl className="sc-details lg-calc" aria-label={tx(G.moveCalc)}>
          <div className="kv"><dt className="kv__k">{tx(G.moveRemaining)}</dt><dd className="kv__v">{number(shown.remainingLessons)}</dd></div>
          <div className="kv"><dt className="kv__k">{tx(G.moveValue)}</dt><dd className="kv__v">{money(shown.remainingValueMinor, shown.currency)}</dd></div>
          <div className="kv"><dt className="kv__k">{tx(G.moveNew)}</dt><dd className="kv__v">{number(shown.totalLessons)}</dd></div>
          {(shown.leftoverValueMinor ?? 0) > 0 && <div className="kv"><dt className="kv__k">{tx(G.moveLeftover)}</dt><dd className="kv__v">{money(shown.leftoverValueMinor!, shown.currency)}</dd></div>}
          <div className="kv"><dt className="kv__k">{tx(G.moveExtra)}</dt><dd className="kv__v"><strong>{money(shown.extraToPayMinor, shown.currency)}</strong></dd></div>
        </dl>
      ) : (
        <p className="lg-hint">{tx(G.moveNeedPreview)}</p>
      )}
      {error != null && <p className="field__error" role="alert">{describeScheduleError(error, locale)}</p>}
    </Dialog>
  )
}
