import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ApiError } from '@/core/api/errors'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { describeError, useCopy, type Pair } from './copy'
import { usePurgeTargets, useResolveTask, useResolveTrial } from './hooks'
import { useDateText } from '@/features/finance-hub/format'
import { P, TASK_SOURCE_LABEL } from './purgeCopy'

type Tx = ReturnType<typeof useCopy>

export interface TaskBlocker {
  code: 'work_task'
  taskId: string
  title: string | null
  sourceType: string | null
  state: string
  dueAt: string | null
}
export interface TrialBlocker {
  code: 'trial_conversation'
  conversationId: string
  title: string | null
  messages: number
}

/** The database's reason for a refused action, in words; anything else is the general error text. */
function reasonText(error: unknown, tx: Tx, locale: 'ar' | 'en'): string {
  if (error instanceof ApiError) {
    const reason = (error.detail as { reason?: string } | undefined)?.reason
    const pair = reason ? (P as Record<string, Pair>)[`r_${reason}`] : undefined
    if (pair) return tx(pair)
  }
  return describeError(error, locale)
}

/**
 * One item that stops the deletion, with its own two actions right there. Each row is a card that
 * stacks on a phone: the choices are full-width, tall enough to tap, and the note box is a textarea.
 */
function Row({
  title,
  meta,
  children,
}: {
  title: string
  meta: string[]
  children: React.ReactNode
}) {
  return (
    <li className="purge-row">
      <div className="purge-row__what">
        <strong className="purge-row__title">
          <bdi>{title}</bdi>
        </strong>
        {meta.length > 0 && <span className="purge-row__meta">{meta.join(' · ')}</span>}
      </div>
      {children}
    </li>
  )
}

type Mode = null | 'a' | 'b'

/** Two choices, then the one that was picked: a picker or a note, with its confirm button. */
function Actions({
  labelA,
  labelB,
  mode,
  setMode,
  children,
  name,
}: {
  labelA: string
  labelB: string
  mode: Mode
  setMode: (m: Mode) => void
  children: React.ReactNode
  name: string
}) {
  return (
    <div className="purge-row__actions">
      <div className="purge-row__choices" role="group" aria-label={name}>
        <button type="button" className={mode === 'a' ? 'btn btn--primary' : 'btn'} aria-pressed={mode === 'a'} onClick={() => setMode(mode === 'a' ? null : 'a')}>
          {labelA}
        </button>
        <button type="button" className={mode === 'b' ? 'btn btn--primary' : 'btn'} aria-pressed={mode === 'b'} onClick={() => setMode(mode === 'b' ? null : 'b')}>
          {labelB}
        </button>
      </div>
      {mode !== null && <div className="purge-row__form">{children}</div>}
    </div>
  )
}

export function TaskRow({ accountId, b }: { accountId: string; b: TaskBlocker }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const date = useDateText()
  const [mode, setMode] = useState<Mode>(null)
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const targets = usePurgeTargets(accountId, mode === 'a')
  const resolve = useResolveTask(accountId)
  const noteId = useId()
  const pickId = useId()
  const source = b.sourceType ? TASK_SOURCE_LABEL[b.sourceType] : undefined
  const title = b.title ?? (source ? tx(source) : tx(P.untitledTask))
  const meta = [
    ...(b.state === 'awaiting_decision' ? [tx(P.awaiting)] : []),
    ...(b.dueAt ? [tx(P.due, { date: date(b.dueAt) })] : []),
  ]
  const people = [
    ...(targets.data?.staff ?? []).map((s) => ({ value: `staff:${s.id}`, label: s.name, hint: tx(P.roleStaff) })),
    ...(targets.data?.teachers ?? []).map((t) => ({ value: `teacher:${t.id}`, label: t.name, hint: tx(P.roleTeacher) })),
  ]
  const [kind, id] = to.split(':') as ['staff' | 'teacher' | undefined, string | undefined]
  return (
    <Row title={title} meta={meta}>
      <Actions name={title} labelA={tx(P.actReassign)} labelB={tx(P.actClose)} mode={mode} setMode={setMode}>
        {mode === 'a' ? (
          <>
            <label className="field__label" htmlFor={pickId}>{tx(P.pickPerson)}</label>
            <SearchableSelect id={pickId} className="select" value={to} onValueChange={setTo} options={people} placeholder={tx(P.pickPerson)} clearable={false} />
            <button
              type="button"
              className="btn btn--primary"
              disabled={!kind || !id || resolve.isPending}
              onClick={() => resolve.mutate({ taskId: b.taskId, action: 'reassign', to: { kind: kind!, id: id! } })}
            >
              {tx(P.doReassign)}
            </button>
          </>
        ) : (
          <>
            <label className="field__label" htmlFor={noteId}>{tx(P.noteLabel)}</label>
            <textarea id={noteId} className="textarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx(P.notePlaceholderTask)} />
            <button
              type="button"
              className="btn btn--primary"
              disabled={note.trim().length === 0 || resolve.isPending}
              onClick={() => resolve.mutate({ taskId: b.taskId, action: 'close', note: note.trim() })}
            >
              {tx(P.doClose)}
            </button>
          </>
        )}
        {resolve.error != null && <p className="field__error" role="alert">{reasonText(resolve.error, tx, locale)}</p>}
        {targets.error != null && mode === 'a' && <p className="field__error" role="alert">{describeError(targets.error, locale)}</p>}
      </Actions>
    </Row>
  )
}

export function TrialRow({ accountId, b }: { accountId: string; b: TrialBlocker }) {
  const tx = useCopy()
  const { locale } = useI18n()
  const [mode, setMode] = useState<Mode>(null)
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const targets = usePurgeTargets(accountId, mode === 'a')
  const resolve = useResolveTrial(accountId)
  const noteId = useId()
  const pickId = useId()
  const title = tx(P.trialTitle, { title: b.title ?? '' }).replace(/:\s*$/, '')
  const teachers = (targets.data?.teachers ?? []).map((t) => ({ value: t.id, label: t.name }))
  return (
    <Row title={title} meta={[tx(P.trialMessages, { n: b.messages })]}>
      <Actions name={title} labelA={tx(P.actMove)} labelB={tx(P.actCloseTrial)} mode={mode} setMode={setMode}>
        {mode === 'a' ? (
          <>
            <label className="field__label" htmlFor={pickId}>{tx(P.pickTeacher)}</label>
            <SearchableSelect id={pickId} className="select" value={to} onValueChange={setTo} options={teachers} placeholder={tx(P.pickTeacher)} clearable={false} />
            <button
              type="button"
              className="btn btn--primary"
              disabled={!to || resolve.isPending}
              onClick={() => resolve.mutate({ conversationId: b.conversationId, action: 'move', toTeacherId: to })}
            >
              {tx(P.doMove)}
            </button>
          </>
        ) : (
          <>
            <label className="field__label" htmlFor={noteId}>{tx(P.noteLabel)}</label>
            <textarea id={noteId} className="textarea" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx(P.notePlaceholderTrial)} />
            <button
              type="button"
              className="btn btn--primary"
              disabled={note.trim().length === 0 || resolve.isPending}
              onClick={() => resolve.mutate({ conversationId: b.conversationId, action: 'close', note: note.trim() })}
            >
              {tx(P.doClose)}
            </button>
          </>
        )}
        {resolve.error != null && <p className="field__error" role="alert">{reasonText(resolve.error, tx, locale)}</p>}
        {targets.error != null && mode === 'a' && <p className="field__error" role="alert">{describeError(targets.error, locale)}</p>}
      </Actions>
    </Row>
  )
}
