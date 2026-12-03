import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useDay } from '@/features/devices/when'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import type { HandoverView } from './handoverApi'
import { H } from './handoverCopy'
import { useHandovers, useTakeBack } from './handoverHooks'
import { describeError, useCopy } from './copy'

/** Take a temporary handover back: one reason, one tap. */
function TakeBackDialog({ handover, onClose }: { handover: HandoverView; onClose: () => void }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const take = useTakeBack()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [done, setDone] = useState<{ returned: number; stayedElsewhere: number } | null>(null)
  const go = async () => {
    setTouched(true)
    if (!reason.trim()) return
    try {
      const r = await take.mutateAsync({ id: handover.id, reason: reason.trim() })
      setDone(r)
    } catch {
      /* shown below */
    }
  }
  return (
    <Dialog
      title={tx(H.takeBackTitle, { name: handover.fromName })}
      onClose={onClose}
      footer={
        done ? (
          <button type="button" className="btn btn--primary" onClick={onClose}>OK</button>
        ) : (
          <>
            <DialogCancelButton onClick={onClose} disabled={take.isPending} />
            <button type="button" className="btn btn--primary" disabled={take.isPending} onClick={() => void go()}>
              {take.isPending ? tx(H.sending) : tx(H.takeBack)}
            </button>
          </>
        )
      }
    >
      {done ? (
        <div className="banner banner--ok" role="status">
          {tx(H.takeBackDone, { n: done.returned })}
          {done.stayedElsewhere > 0 ? ` ${tx(H.takeBackStayed, { n: done.stayedElsewhere })}` : ''}
        </div>
      ) : (
        <div className="handover">
          <p className="ts-muted">{tx(H.takeBackHint)}</p>
          <div className="field">
            <label className="field__label" htmlFor="take-back-reason">{tx(H.reason)}</label>
            <input id="take-back-reason" className="input" dir="auto" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={touched && !reason.trim()} />
            {touched && !reason.trim() && <span className="field__error">{tx(H.reasonRequired)}</span>}
          </div>
          {take.error ? <div className="banner banner--danger" role="alert">{describeError(take.error, locale)}</div> : null}
        </div>
      )}
    </Dialog>
  )
}

/**
 * The handovers in force: who handed whose book to whom, until when, and "Take back". The super admin sees every one, a
 * manager their department's. A supervisor sees their own (and takes their own back) on their home banner.
 */
export function HandoversPanel() {
  const tx = useCopy()
  const date = useDay()
  const list = useHandovers(true)
  const [taking, setTaking] = useState<HandoverView | null>(null)
  const rows = list.data?.handovers ?? []
  return (
    <div className="org-part">
      <div className="org-part__head">
        <h3 className="org-part__title">{tx(H.listTitle)}</h3>
      </div>
      {rows.length === 0 ? (
        <p className="rec-empty">{tx(H.listEmpty)}</p>
      ) : (
        <ul className="org-backups">
          {rows.map((h) => (
            <li key={h.id} className="org-backup-row">
              <span dir="auto">
                {tx(H.fromTo, { from: h.fromName, to: h.to.map((t) => `${t.toName} (${t.children})`).join(tx({ en: ', ', ar: '، ' })) })}
                {h.kind === 'permanent' ? ` — ${tx(H.permanent)}` : h.returnOn ? ` — ${tx(H.dueBack, { date: date(h.returnOn) })}` : ''}
              </span>
              {h.kind === 'temporary' && (
                <button type="button" className="btn btn--sm" onClick={() => setTaking(h)}>
                  {tx(H.takeBack)}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {taking && <TakeBackDialog handover={taking} onClose={() => setTaking(null)} />}
    </div>
  )
}

export { TakeBackDialog }
