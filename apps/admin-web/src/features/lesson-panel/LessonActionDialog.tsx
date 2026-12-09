import { useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { chatKeys } from '@/features/chat/chatApi'
import { journeyKeys } from '@/features/journey/api'
import { lessonPanelApi, lessonPanelKeys, type CountingAction, type PanelLesson } from './api'
import { P, panelErrorText, usePanelCopy } from './copy'
import { reasonWords, useCountingReasons } from './reasons'
import './panel.css'

const MAX_NOTE = 1000

/**
 * PD-63 stage 4: one supervisor action on one lesson -- count, not count, or write the report again. A reason from the
 * server's table is required here (the API keeps it optional for other callers), and words are required when the reason says
 * so. The server decides every answer; a refusal is shown in the reader's language, never as a code.
 */
export function LessonActionDialog({
  conversationId,
  learnerName,
  lesson,
  action,
  onClose,
}: {
  conversationId: string
  learnerName: string
  lesson: PanelLesson
  action: CountingAction
  onClose: () => void
}) {
  const { tx, locale } = usePanelCopy()
  const qc = useQueryClient()
  const base = useId()
  const reasons = useCountingReasons(action)
  const [code, setCode] = useState('')
  const [note, setNote] = useState('')
  const [touched, setTouched] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const options = reasons.data?.reasons ?? []
  const chosen = options.find((r) => r.code === code) ?? null
  const missingReason = !code
  const missingNote = chosen?.requiresText === true && !note.trim()

  const submit = async () => {
    setTouched(true)
    if (missingReason || missingNote || pending) return
    setPending(true)
    setError(null)
    try {
      await lessonPanelApi.decide(lesson.id, { action, reasonCode: code, ...(note.trim() ? { note: note.trim() } : {}) })
      // The panel reads again, and so does the group, where the card appears as it does today.
      await Promise.all([
        qc.invalidateQueries({ queryKey: lessonPanelKeys.panel(conversationId) }),
        qc.invalidateQueries({ queryKey: lessonPanelKeys.overview }),
        qc.invalidateQueries({ queryKey: chatKeys.messages(conversationId) }),
        qc.invalidateQueries({ queryKey: journeyKeys.lesson(lesson.id) }),
      ])
      onClose()
    } catch (e) {
      setError(e)
      setPending(false)
    }
  }

  return (
    <Dialog
      title={`${tx(P.actionTitle[action])}: ${learnerName}`}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={pending || reasons.isLoading} onClick={() => void submit()}>
            {pending ? tx(P.working) : tx(P.confirm)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(P.actionHint[action])}</p>
      <div className="field">
        <span className="field__label" id={`${base}-reason`}>{tx(P.reasonLabel)}</span>
        {reasons.error ? (
          <div className="banner banner--danger" role="alert">{tx(P.reasonsFailed)}</div>
        ) : (
          <div className="jr-chips" role="radiogroup" aria-labelledby={`${base}-reason`}>
            {options.map((r) => (
              <button key={r.code} type="button" role="radio" className="jr-chip" aria-checked={code === r.code} onClick={() => setCode(r.code)}>
                {reasonWords(r, locale)}
              </button>
            ))}
          </div>
        )}
        {touched && missingReason && <span className="field__error">{tx(P.reasonRequired)}</span>}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${base}-note`}>{tx(P.noteLabel)}</label>
        <textarea
          id={`${base}-note`}
          className="input"
          dir="auto"
          rows={3}
          maxLength={MAX_NOTE}
          value={note}
          aria-invalid={touched && missingNote}
          onChange={(e) => setNote(e.target.value)}
        />
        <span className="ts-muted">{tx(action === 'rewrite' ? P.noteTeacher : P.noteFamily)}</span>
        {touched && missingNote && <span className="field__error">{tx(P.noteRequired)}</span>}
      </div>
      {error ? <div className="banner banner--danger" role="alert">{panelErrorText(error, locale)}</div> : null}
    </Dialog>
  )
}
