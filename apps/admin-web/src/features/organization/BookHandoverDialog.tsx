import { useId, useMemo, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { LoadingState } from '@/shared/components/States'
import type { HandoverKind, HandoverPart } from './handoverApi'
import { H } from './handoverCopy'
import { useBook, useStartHandover } from './handoverHooks'
import { describeError, useCopy } from './copy'

type Split = 'even' | 'pick'

/**
 * A supervisor's whole book to one or two colleagues (the manager's, the super admin's, or a supervisor's own).
 * One form, one confirm, done. Children who share a group stay together; the server decides every request again.
 */
export function BookHandoverDialog({
  supervisor,
  onClose,
}: {
  supervisor: { id: string; name: string }
  onClose: () => void
}) {
  const tx = useCopy()
  const { locale } = useI18n()
  const id = useId()
  const book = useBook(supervisor.id)
  const start = useStartHandover()
  const [step, setStep] = useState<'form' | 'confirm' | 'done'>('form')
  const [kind, setKind] = useState<HandoverKind>('temporary')
  const [returnOn, setReturnOn] = useState('')
  const [to, setTo] = useState<string[]>([])
  const [split, setSplit] = useState<Split>('even')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [tasksTo, setTasksTo] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [result, setResult] = useState<{ moved: number; tasksMoved: number } | null>(null)

  const data = book.data
  const byId = useMemo(() => new Map((data?.targets ?? []).map((t) => [t.id, t])), [data])
  const nameOf = (staffId: string) => byId.get(staffId)?.name ?? ''
  const first = to[0]
  const second = to[1]

  const toggleTarget = (staffId: string) => {
    setTo((cur) => (cur.includes(staffId) ? cur.filter((x) => x !== staffId) : cur.length >= (data?.maxTargets ?? 2) ? cur : [...cur, staffId]))
    setPicked(new Set())
    setTasksTo('')
  }
  // Choosing one child chooses the whole group it belongs to: they cannot be split.
  const togglePick = (unit: number) => {
    setPicked((cur) => {
      const next = new Set(cur)
      const ids = (data?.children ?? []).filter((c) => c.unit === unit).map((c) => c.id)
      const on = ids.every((i) => next.has(i))
      for (const i of ids) (on ? next.delete(i) : next.add(i))
      return next
    })
  }

  const parts: HandoverPart[] =
    to.length === 2 && split === 'pick' && first && second
      ? [{ toStaffId: first, learnerIds: [...picked] }, { toStaffId: second }]
      : to.map((t) => ({ toStaffId: t }))
  const pickOk = !(to.length === 2 && split === 'pick') || (picked.size > 0 && picked.size < (data?.children.length ?? 0))
  const valid = !!data && data.children.length > 0 && to.length >= 1 && reason.trim().length > 0 && pickOk

  const review = () => {
    setTouched(true)
    if (valid) setStep('confirm')
  }
  const submit = async () => {
    try {
      const r = await start.mutateAsync({
        fromStaffId: supervisor.id,
        kind,
        ...(kind === 'temporary' && returnOn ? { returnOn } : {}),
        reason: reason.trim(),
        parts,
        ...(tasksTo ? { tasksTo } : {}),
      })
      setResult({ moved: r.moved, tasksMoved: r.tasksMoved })
      setStep('done')
    } catch {
      /* shown from start.error */
    }
  }

  const footer =
    step === 'form' ? (
      <>
        <DialogCancelButton onClick={onClose} />
        <button type="button" className="btn btn--primary" disabled={!data} onClick={review}>
          {tx(H.review)}
        </button>
      </>
    ) : step === 'confirm' ? (
      <>
        <button type="button" className="btn" onClick={() => setStep('form')} disabled={start.isPending}>
          {tx(H.back)}
        </button>
        <button type="button" className="btn btn--primary" onClick={() => void submit()} disabled={start.isPending}>
          {start.isPending ? tx(H.sending) : tx(H.confirm)}
        </button>
      </>
    ) : (
      <button type="button" className="btn btn--primary" onClick={onClose}>
        OK
      </button>
    )

  // Who gets how many, for the confirm screen (an even split is the server's; the share shown is the plan).
  const total = data?.children.length ?? 0
  const share = (staffId: string): number =>
    to.length === 1 ? total : split === 'pick' ? (staffId === first ? picked.size : total - picked.size) : Math.ceil(total / 2)

  return (
    <Dialog title={tx(H.title, { name: supervisor.name })} onClose={onClose} footer={footer}>
      {!data ? (
        book.error ? (
          <div className="banner banner--danger" role="alert">{describeError(book.error, locale)}</div>
        ) : (
          <LoadingState />
        )
      ) : step === 'form' ? (
        <div className="handover">
          <p className="ts-muted">{tx(H.hint)}</p>
          {data.children.length === 0 && <div className="banner banner--warn" role="status">{tx(H.noChildren)}</div>}
          {data.targets.length === 0 && <div className="banner banner--warn" role="status">{tx(H.noTargets)}</div>}

          <div className="field">
            <span className="field__label" id={`${id}-kind`}>{tx(H.kind)}</span>
            <div className="handover__choices" role="radiogroup" aria-labelledby={`${id}-kind`}>
              <label className="handover__choice">
                <input type="radio" name={`${id}-k`} checked={kind === 'temporary'} onChange={() => setKind('temporary')} /> {tx(H.kindTemporary)}
              </label>
              <label className="handover__choice">
                <input type="radio" name={`${id}-k`} checked={kind === 'permanent'} onChange={() => setKind('permanent')} /> {tx(H.kindPermanent)}
              </label>
            </div>
          </div>
          {kind === 'temporary' && (
            <div className="field">
              <label className="field__label" htmlFor={`${id}-ret`}>{tx(H.returnOn)}</label>
              <input id={`${id}-ret`} type="date" className="input handover__date" value={returnOn} onChange={(e) => setReturnOn(e.target.value)} />
            </div>
          )}

          <fieldset className="field">
            <legend className="field__label">{tx(H.to)}</legend>
            {data.targets.map((t) => (
              <label key={t.id} className="handover__choice">
                <input
                  type="checkbox"
                  checked={to.includes(t.id)}
                  disabled={!to.includes(t.id) && to.length >= data.maxTargets}
                  onChange={() => toggleTarget(t.id)}
                />{' '}
                <bdi>{t.name}</bdi>
                {t.position === 'backup_supervisor' ? ` (${tx(H.substitute)})` : ''}
                {t.coveringNow > 0 ? ` — ${tx(H.covering, { n: t.coveringNow })}` : ''}
              </label>
            ))}
            {to.length >= data.maxTargets && <span className="ts-muted">{tx(H.tooMany)}</span>}
          </fieldset>

          {to.length === 2 && first && second && (
            <>
              <div className="field">
                <span className="field__label" id={`${id}-split`}>{tx(H.split)}</span>
                <div className="handover__choices" role="radiogroup" aria-labelledby={`${id}-split`}>
                  <label className="handover__choice">
                    <input type="radio" name={`${id}-s`} checked={split === 'even'} onChange={() => setSplit('even')} /> {tx(H.splitEven)}
                  </label>
                  <label className="handover__choice">
                    <input type="radio" name={`${id}-s`} checked={split === 'pick'} onChange={() => setSplit('pick')} />{' '}
                    {tx(H.splitPick, { name: nameOf(first), other: nameOf(second) })}
                  </label>
                </div>
              </div>
              {split === 'pick' && (
                <fieldset className="field">
                  <legend className="field__label">{tx(H.pickFamilies, { name: nameOf(first) })}</legend>
                  <div className="handover__list">
                    {data.children.map((c) => (
                      <label key={c.id} className="handover__choice">
                        <input type="checkbox" checked={picked.has(c.id)} onChange={() => togglePick(c.unit)} />{' '}
                        <bdi>{c.familyName ?? ''}</bdi> — <bdi>{c.name}</bdi>
                      </label>
                    ))}
                  </div>
                  {touched && !pickOk && <span className="field__error">{tx(H.reasonRequired)}</span>}
                </fieldset>
              )}
            </>
          )}

          {data.mode !== 'self' && data.counts.openTasks > 0 && to.length > 0 && (
            <div className="field">
              <label className="field__label" htmlFor={`${id}-tasks`}>{tx(H.tasks, { n: data.counts.openTasks })}</label>
              <select id={`${id}-tasks`} className="select" value={tasksTo} onChange={(e) => setTasksTo(e.target.value)}>
                <option value="">{tx(H.tasksNone)}</option>
                {to.map((t) => (
                  <option key={t} value={t}>{nameOf(t)}</option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label className="field__label" htmlFor={`${id}-reason`}>{tx(H.reason)}</label>
            <input
              id={`${id}-reason`}
              className="input"
              dir="auto"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={touched && !reason.trim()}
            />
            {touched && !reason.trim() && <span className="field__error">{tx(H.reasonRequired)}</span>}
          </div>
        </div>
      ) : step === 'confirm' ? (
        <div className="handover" data-testid="book-handover-summary">
          <p className="handover__summary" dir="auto">
            {tx(H.summary, {
              children: data.counts.children,
              families: data.counts.families,
              name: supervisor.name,
              to: to.map(nameOf).join(tx({ en: ', ', ar: '، ' })),
            })}
          </p>
          {to.length === 2 && (
            <ul className="ts-muted">
              {to.map((t) => (
                <li key={t} dir="auto">{tx(H.summaryPart, { name: nameOf(t), n: share(t) })}</li>
              ))}
            </ul>
          )}
          <p className="ts-muted" dir="auto">{tx(H.hint)}</p>
          {start.error ? <div className="banner banner--danger" role="alert">{describeError(start.error, locale)}</div> : null}
        </div>
      ) : (
        <div className="banner banner--ok" role="status">
          {tx(H.done, { n: result?.moved ?? 0 })}
          {result && result.tasksMoved > 0 ? ` ${tx(H.doneTasks, { n: result.tasksMoved })}` : ''}
        </div>
      )}
    </Dialog>
  )
}
