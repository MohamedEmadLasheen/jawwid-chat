import { useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { chatKeys } from '@/features/chat/chatApi'
import { SUSPENSION_REASON } from '@/features/teachers/opsCopy'
import { lessonPanelApi, lessonPanelKeys } from './api'
import { P, panelErrorText, usePanelCopy } from './copy'
import { ACADEMY_ZONE } from '@/core/time/academyTime'
import './panel.css'

/** The reasons a package is paused for here; the rest of the suspension list is for a stop. */
const PAUSE_REASONS = ['exams', 'teacher_emergency', 'travel', 'health', 'holiday', 'other'] as const

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ACADEMY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/**
 * PD-63 stage 5: pause one child's package for a date range, from the supervisor's panel. The server decides every answer (who
 * may, how long, one pause at a time); a refusal is shown in the reader's language, never as a code.
 */
export function PauseDialog({
  conversationId,
  learnerId,
  learnerName,
  onClose,
}: {
  conversationId: string
  learnerId: string
  learnerName: string
  onClose: () => void
}) {
  const { tx, locale } = usePanelCopy()
  const qc = useQueryClient()
  const base = useId()
  const [reason, setReason] = useState<string>('exams')
  const [from, setFrom] = useState(today())
  const [until, setUntil] = useState('')
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const invalid = !until || until <= from

  const submit = async () => {
    setTouched(true)
    if (invalid || pending) return
    setPending(true)
    setError(null)
    try {
      await lessonPanelApi.pause(learnerId, { reason, startsOn: from, returnOn: until, ...(note.trim() ? { note: note.trim() } : {}) })
      await Promise.all([
        qc.invalidateQueries({ queryKey: lessonPanelKeys.panel(conversationId) }),
        qc.invalidateQueries({ queryKey: lessonPanelKeys.overview }),
        qc.invalidateQueries({ queryKey: chatKeys.messages(conversationId) }),
      ])
      onClose()
    } catch (e) {
      setError(e)
      setPending(false)
    }
  }

  return (
    <Dialog
      title={`${tx(P.pauseTitle)}: ${learnerName}`}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={pending} onClick={() => void submit()}>
            {pending ? tx(P.working) : tx(P.pauseSave)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(P.pauseHint)}</p>
      <div className="field">
        <span className="field__label" id={`${base}-reason`}>{tx(P.pauseReason)}</span>
        <div className="jr-chips" role="radiogroup" aria-labelledby={`${base}-reason`}>
          {PAUSE_REASONS.map((r) => (
            <button key={r} type="button" role="radio" className="jr-chip" aria-checked={reason === r} onClick={() => setReason(r)}>
              {locale === 'ar' ? SUSPENSION_REASON[r]!.ar : SUSPENSION_REASON[r]!.en}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${base}-from`}>{tx(P.pauseFrom)}</label>
        <input id={`${base}-from`} className="input" type="date" value={from} min={today()} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${base}-until`}>{tx(P.pauseUntil)}</label>
        <input id={`${base}-until`} className="input" type="date" value={until} min={from} aria-invalid={touched && invalid} onChange={(e) => setUntil(e.target.value)} />
        {touched && invalid && <div className="field__error">{tx(P.pauseDatesInvalid)}</div>}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${base}-note`}>{tx(P.noteLabel)}</label>
        <textarea id={`${base}-note`} className="input" dir="auto" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error ? <div className="banner banner--danger" role="alert">{panelErrorText(error, locale)}</div> : null}
    </Dialog>
  )
}
