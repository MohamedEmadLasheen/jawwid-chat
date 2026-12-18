import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { ACADEMY_ZONE } from '@/core/time/academyTime'
import { chatKeys } from '@/features/chat/chatApi'
import { journeyKeys } from '@/features/journey/api'
import { lessonPanelApi, lessonPanelKeys, type LengthBody, type PanelLesson } from './api'
import { P, panelErrorText, usePanelCopy } from './copy'
import './panel.css'

type Mode = 'merge' | 'extend'
type Scope = 'this' | 'rest'

function whenOf(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ACADEMY_ZONE,
  }).format(new Date(iso))
}

/** The server's refusal code for a merge, in the reader's words. */
const MERGE_REFUSAL = { no_next_lesson: P.lengthMergeNone, next_outside_package: P.lengthMergeOutside, next_has_request: P.lengthMergeRequest } as const

/**
 * PD-79: "تغيير مدة الحصة" -- a supervisor merges the lesson with the student's next one, or extends its minutes. Two options,
 * each with ONE line saying exactly what happens. The server decides what is allowed (who, which lessons, the package, the
 * teacher's free time); this dialog only shows its answer and sends the choice. Payment is not touched here.
 */
export function LengthDialog({
  conversationId, learnerName, lesson, onClose,
}: { conversationId: string; learnerName: string; lesson: PanelLesson; onClose: () => void }) {
  const { tx, locale, number } = usePanelCopy()
  const qc = useQueryClient()
  const base = useId()
  const options = useQuery({ queryKey: lessonPanelKeys.lengthOptions(lesson.id), queryFn: () => lessonPanelApi.lengthOptions(lesson.id), retry: false })
  const [mode, setMode] = useState<Mode>('merge')
  const [minutes, setMinutes] = useState('')
  const [scope, setScope] = useState<Scope>('this')
  const [touched, setTouched] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const data = options.data
  const limits = data?.limits ?? { minMinutes: 15, maxMinutes: 240 }
  const current = data?.minutes ?? lesson.minutes ?? 0
  const parsed = /^\d+$/.test(minutes.trim()) ? Number(minutes.trim()) : NaN
  const minutesInvalid = !(parsed >= limits.minMinutes && parsed <= limits.maxMinutes)
  const minutesSame = !minutesInvalid && parsed === current && scope === 'this'
  const mergeOk = data?.merge.available === true
  const refusal = data?.merge.refusal as keyof typeof MERGE_REFUSAL | undefined
  const restCount = data?.extend.remainingInPackage ?? null
  const blocked = mode === 'merge' ? !mergeOk : minutesInvalid || minutesSame

  const submit = async () => {
    setTouched(true)
    if (blocked || pending || !data) return
    setPending(true)
    setError(null)
    try {
      const body: LengthBody = mode === 'merge' ? { mode: 'merge' } : { mode: 'extend', minutes: parsed, scope }
      await lessonPanelApi.changeLength(lesson.id, body)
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
      title={`${tx(P.lengthTitle)}: ${learnerName}`}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={pending || options.isLoading || !data || (touched && blocked)} onClick={() => void submit()}>
            {pending ? tx(P.working) : tx(P.lengthConfirm)}
          </button>
        </>
      }
    >
      <p className="ts-muted">{tx(P.lengthIntro)}</p>
      {options.error ? (
        <div className="banner banner--danger" role="alert">{panelErrorText(options.error, locale)}</div>
      ) : (
        <div className="jr-chips lp-length" role="radiogroup" aria-label={tx(P.lengthTitle)}>
          <div className="lp-length__option">
            <button
              type="button" role="radio" className="jr-chip" aria-checked={mode === 'merge'} disabled={data ? !mergeOk : false}
              onClick={() => setMode('merge')} data-testid="length-merge"
            >
              {tx(P.lengthMerge)}
            </button>
            <div className="ts-muted" data-testid="length-merge-line">{tx(P.lengthMergeLine)}</div>
            {data?.merge.next && <div className="ts-muted">{tx(P.lengthMergeNext, { when: whenOf(data.merge.next.startsAt, locale) })}</div>}
            {data && !mergeOk && refusal && MERGE_REFUSAL[refusal] && <div className="field__error" role="note">{tx(MERGE_REFUSAL[refusal])}</div>}
          </div>
          <div className="lp-length__option">
            <button type="button" role="radio" className="jr-chip" aria-checked={mode === 'extend'} onClick={() => setMode('extend')} data-testid="length-extend">
              {tx(P.lengthExtend)}
            </button>
            <div className="ts-muted" data-testid="length-extend-line">{tx(P.lengthExtendLine)}</div>
          </div>
        </div>
      )}
      {mode === 'extend' && (
        <>
          <div className="field">
            <label className="field__label" htmlFor={`${base}-minutes`}>{tx(P.lengthMinutes)}</label>
            <input
              id={`${base}-minutes`} className="input" type="number" inputMode="numeric" min={limits.minMinutes} max={limits.maxMinutes}
              value={minutes} aria-invalid={touched && (minutesInvalid || minutesSame)} onChange={(e) => setMinutes(e.target.value)}
              placeholder={number(current)}
            />
            {touched && minutesInvalid && <div className="field__error">{tx(P.lengthMinutesInvalid, { min: number(limits.minMinutes), max: number(limits.maxMinutes) })}</div>}
            {touched && minutesSame && <div className="field__error">{tx(P.lengthMinutesSame)}</div>}
          </div>
          <div className="jr-chips" role="radiogroup" aria-label={tx(P.lengthExtend)}>
            <button type="button" role="radio" className="jr-chip" aria-checked={scope === 'this'} onClick={() => setScope('this')} data-testid="length-scope-this">
              {tx(P.lengthScopeThis)}
            </button>
            <button
              type="button" role="radio" className="jr-chip" aria-checked={scope === 'rest'} disabled={restCount === null}
              onClick={() => setScope('rest')} data-testid="length-scope-rest"
            >
              {tx(P.lengthScopeRest)}{restCount !== null && <> · {tx(P.lengthScopeRestCount, { n: number(restCount) })}</>}
            </button>
          </div>
        </>
      )}
      {error ? <div className="banner banner--danger" role="alert">{panelErrorText(error, locale)}</div> : null}
    </Dialog>
  )
}

/** PD-79: undo the change in force on a lesson (restore the removed lesson / the original length), after one confirmation. */
export function UndoLengthDialog({
  conversationId, learnerName, lesson, onClose,
}: { conversationId: string; learnerName: string; lesson: PanelLesson; onClose: () => void }) {
  const { tx, locale } = usePanelCopy()
  const qc = useQueryClient()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const merged = lesson.lengthChange?.kind === 'merge'
  const submit = async () => {
    setPending(true)
    setError(null)
    try {
      await lessonPanelApi.undoLength(lesson.id)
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
      title={`${tx(P.lengthUndo)}: ${learnerName}`}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={pending} onClick={() => void submit()}>
            {pending ? tx(P.working) : tx(P.lengthUndoConfirm)}
          </button>
        </>
      }
    >
      <p className="ts-muted" data-testid="length-undo-hint">{tx(merged ? P.lengthUndoHintMerge : P.lengthUndoHintExtend)}</p>
      {error ? <div className="banner banner--danger" role="alert">{panelErrorText(error, locale)}</div> : null}
    </Dialog>
  )
}
