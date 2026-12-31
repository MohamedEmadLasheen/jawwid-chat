import { useId, useState } from 'react'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { ReasonDialog } from '@/shared/components/ReasonDialog'
import { ErrorLine } from '@/features/money-out/Forms'
import type { CountStudent, StudentCountList } from '@/features/payroll-engine/api'
import { useAdjustStudentCount, useSetCountSubject, useSetStudentTiers, useStudentCount, useStudentTiers } from '@/features/payroll-engine/hooks'
import { ArabMarkSummary } from '@/features/arab-mark/ArabMark'
import { useCopy } from './copy'
import { useMoneyText } from './format'
import { T } from './studentTierCopy'

/** 8000 piastres → "80"; 8050 → "80.5". The edit field and the lines read the same number. */
const egp = (minor: number) => String(Math.round(minor) / 100)
const toMinor = (text: string): number | null => (/^\d{1,6}(\.\d{1,2})?$/.test(text.trim()) && Number(text) > 0 ? Math.round(Number(text) * 100) : null)

function TiersDialog({ onClose }: { onClose: () => void }) {
  const tx = useCopy()
  const q = useStudentTiers()
  const set = useSetStudentTiers()
  const id = useId()
  const [days, setDays] = useState<string | null>(null)
  const [rows, setRows] = useState<Array<{ from: string; price: string }> | null>(null)
  const s = q.data
  const d = days ?? (s ? String(s.minDays) : '')
  const r = rows ?? (s ? s.tiers.map((t) => ({ from: String(t.from), price: egp(t.rateMinor) })) : [])
  const parsed = r.map((x) => ({ from: /^\d{1,5}$/.test(x.from) ? Number(x.from) : NaN, rateMinor: toMinor(x.price) }))
  const okRows = parsed.length > 0 && parsed.every((t, i) => Number.isInteger(t.from) && t.rateMinor !== null && (i === 0 ? t.from === 0 : t.from > parsed[i - 1]!.from))
  const okDays = /^\d{1,2}$/.test(d) && Number(d) >= 1 && Number(d) <= 31
  const ok = okRows && okDays
  const change = (i: number, patch: Partial<{ from: string; price: string }>) => setRows(r.map((x, n) => (n === i ? { ...x, ...patch } : x)))
  return (
    <Dialog
      title={tx(T.editTitle)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} disabled={set.isPending} />
          <button
            type="button" className="btn btn--primary" disabled={!ok || set.isPending}
            onClick={() => set.mutate({ minDays: Number(d), tiers: parsed.map((t) => ({ from: t.from, rateMinor: t.rateMinor as number })) }, { onSuccess: onClose })}
          >
            {tx(T.save)}
          </button>
        </>
      }
    >
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-d`}>{tx(T.fDays)}</label>
          <input id={`${id}-d`} className="input" dir="ltr" inputMode="numeric" autoComplete="off" value={d} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        </div>
        <p className="fh-hint">{tx(T.firstTier)}</p>
        <ul className="fh-tier-rows">
          {r.map((x, i) => (
            <li key={i} className="fh-tier-row">
              <div className="field">
                <label className="field__label" htmlFor={`${id}-f${i}`}>{tx(T.fFrom)}</label>
                <input id={`${id}-f${i}`} className="input" dir="ltr" inputMode="numeric" autoComplete="off" disabled={i === 0} value={x.from} onChange={(e) => change(i, { from: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
              </div>
              <div className="field">
                <label className="field__label" htmlFor={`${id}-p${i}`}>{tx(T.fPrice)}</label>
                <input id={`${id}-p${i}`} className="input" dir="ltr" inputMode="decimal" autoComplete="off" value={x.price} onChange={(e) => change(i, { price: e.target.value })} />
              </div>
              {i > 0 && <button type="button" className="btn" onClick={() => setRows(r.filter((_, n) => n !== i))}>{tx(T.removeTier)}</button>}
            </li>
          ))}
        </ul>
        <button type="button" className="btn" disabled={r.length >= 10} onClick={() => setRows([...r, { from: '', price: '' }])}>{tx(T.addTier)}</button>
        {!ok && <p className="fh-hint" role="alert">{tx(T.bad)}</p>}
        <ErrorLine error={set.error} />
      </QueryBoundary>
    </Dialog>
  )
}

/** Inside the teachers' payroll page: the tiers and the days, shown to everyone who sees the page; editable only where the server says so. */
export function StudentTiersPanel() {
  const tx = useCopy()
  const money = useMoneyText()
  const q = useStudentTiers()
  const [open, setOpen] = useState(false)
  const s = q.data
  if (!s) return null
  return (
    <details className="fh-tiers" data-testid="fh-tiers">
      <summary className="fh-tiers__title">{tx(T.title)}</summary>
      <p className="fh-hint">{tx(T.hint, { month: s.startMonth.slice(0, 7) })}</p>
      <ul className="fh-tiers__list">
        <li>{tx(T.days, { n: s.minDays })}</li>
        {s.tiers.map((t, i) => {
          const next = s.tiers[i + 1]
          const price = money(t.rateMinor, 'EGP')
          return <li key={t.from}>{next ? tx(T.tierLine, { from: t.from, to: next.from - 1, price }) : tx(T.tierLast, { from: t.from, price })}</li>
        })}
      </ul>
      {s.canEdit && <button type="button" className="btn" onClick={() => setOpen(true)}>{tx(T.edit)}</button>}
      {open && <TiersDialog onClose={() => setOpen(false)} />}
    </details>
  )
}

type Pending = { learnerId: string; name: string; action: 'add' | 'remove' }

/** The notices beside a student: paused since, package ended and not renewed (group locked) since, and the last held lesson. */
function Notices({ n }: { n: CountStudent['notice'] }) {
  const tx = useCopy()
  return (
    <span className="fh-hint fh-block" data-testid="student-notices">
      {n.pausedSince && <span className="fh-block">{tx(T.noticePaused, { date: n.pausedSince })}</span>}
      {n.closedSince && <span className="fh-block">{n.closedSubject ? tx(T.noticeClosed, { date: n.closedSince, subject: n.closedSubject }) : tx(T.noticeClosedNoSubject, { date: n.closedSince })}</span>}
      {n.closedUnsureSince && <span className="fh-block" data-testid="notice-unsure">{tx(T.noticeClosedUnsure, { date: n.closedUnsureSince, subject: n.closedUnsureSubject ?? '' })}</span>}
      <span className="fh-block">{n.lastLessonOn ? tx(T.lastLesson, { date: n.lastLessonOn }) : tx(T.noLesson)}</span>
    </span>
  )
}

function SubjectLines({ s }: { s: CountStudent }) {
  const tx = useCopy()
  if (s.subjects.length < 2) return null
  return <span className="fh-hint fh-block">{s.subjects.map((x) => tx(T.subjectDays, { name: x.courseName ?? tx(T.unnamed), n: x.days })).join(' · ')}</span>
}

/** Before approval: who counts and who does not for one teacher, with the days; the editors add or remove one student with a reason. */
export function StudentCountDialog({ teacherId, month, onClose }: { teacherId: string; month: string; onClose: () => void }) {
  const tx = useCopy()
  const money = useMoneyText()
  // `draft`: the subjects switched on in this window, not saved yet (null = the saved choice). The total and the tier follow it.
  const [draft, setDraft] = useState<string[] | null>(null)
  const q = useStudentCount(teacherId, month, true, draft)
  const adjust = useAdjustStudentCount()
  const setSubject = useSetCountSubject()
  const [pending, setPending] = useState<Pending | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const d = q.data as StudentCountList | undefined
  const live = d && d.applies && !d.frozen
  const saved = useStudentCount(teacherId, month, draft !== null).data?.optIns ?? null
  const base = draft === null ? d?.optIns ?? [] : (saved ?? [])
  const toggle = (courseId: string, on: boolean) => {
    const cur = new Set(draft ?? d?.optIns ?? [])
    if (on) cur.add(courseId)
    else cur.delete(courseId)
    setDraft([...cur])
  }
  const changed = draft !== null && (draft.length !== base.length || draft.some((x) => !base.includes(x)))
  const saveDraft = async () => {
    if (draft === null) return
    setSaving(true)
    setSaveError(null)
    try {
      for (const id of draft.filter((x) => !base.includes(x))) await setSubject.mutateAsync({ teacherId, courseId: id, counted: true, month })
      for (const id of base.filter((x) => !draft.includes(x))) await setSubject.mutateAsync({ teacherId, courseId: id, counted: false, month })
      setDraft(null)
    } catch (e) {
      setSaveError(e)
    } finally {
      setSaving(false)
    }
  }
  const person = (s: CountStudent) => (
    <>
      <span><bdi>{s.name}</bdi> <span className="fh-hint">{tx(T.daysOf, { n: s.days })}</span></span>
      <SubjectLines s={s} />
      <Notices n={s.notice} />
    </>
  )
  return (
    <Dialog title={tx(T.countTitle)} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        {d && !d.applies && <p>{tx(T.countNone)}</p>}
        {d && d.applies && d.frozen && <p>{tx(T.countFrozen)}</p>}
        {live && (
          <div data-testid="student-count">
            <ArabMarkSummary teacherId={teacherId} onOpen={() => {}} />
            <p className="fh-h" data-testid="count-head">{tx(T.countHead, { n: d.count ?? 0, price: money(d.rateMinor ?? 0, 'EGP') })}</p>
            {changed && <p className="fh-hint" role="status">{tx(T.previewNote)}</p>}
            <h3 className="fh-h">{tx(T.subjectsTitle)}</h3>
            <p className="fh-hint">{tx(T.subjectsHint)}</p>
            {d.subjects.length === 0 && <p className="fh-hint">{tx(T.none)}</p>}
            <ul className="fh-checks" data-testid="subject-breakdown">
              {d.subjects.map((x) => (
                <li key={x.courseId ?? 'none'} className="fh-student" data-testid={`subject-${x.courseId ?? 'none'}`}>
                  <span><bdi>{x.courseName ?? tx(T.unnamed)}</bdi> <span className="fh-hint">{tx(T.subjectStudents, { n: x.students })} · {tx(T.subjectActive, { n: x.active })}</span></span>
                  <span className="fh-hint fh-block">{x.byCategory ? tx(T.byItself) : x.counted ? tx(T.subjectOn) : tx(T.subjectOff)}</span>
                  {d.canEdit && !x.byCategory && x.courseId && (
                    <button type="button" className="btn" disabled={saving} onClick={() => toggle(x.courseId!, !x.counted)}>{x.counted ? tx(T.countOut) : tx(T.countIn)}</button>
                  )}
                </li>
              ))}
            </ul>
            {changed && (
              <div className="fh-actions">
                <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void saveDraft()}>{tx(T.saveChoice)}</button>
                <button type="button" className="btn" disabled={saving} onClick={() => setDraft(null)}>{tx(T.undoChoice)}</button>
              </div>
            )}
            <ErrorLine error={saveError} />
            <h3 className="fh-h">{tx(T.counted)}</h3>
            {d.counted.length === 0 && <p className="fh-hint">{tx(T.none)}</p>}
            <ul className="fh-checks">
              {d.counted.map((s) => (
                <li key={s.learnerId} className="fh-student">
                  {person(s)}
                  {s.added && <span className="fh-hint fh-block">{tx(T.added, { reason: s.reason ?? '' })}</span>}
                  {d.canEdit && (
                    s.added
                      ? <button type="button" className="btn" disabled={adjust.isPending} onClick={() => adjust.mutate({ teacherId, learnerId: s.learnerId, month, action: 'clear' })}>{tx(T.backToAuto)}</button>
                      : <button type="button" className="btn" onClick={() => setPending({ learnerId: s.learnerId, name: s.name, action: 'remove' })}>{tx(T.removeFromCount)}</button>
                  )}
                </li>
              ))}
            </ul>
            <h3 className="fh-h">{tx(T.notCounted)}</h3>
            {d.notCounted.length === 0 && <p className="fh-hint">{tx(T.none)}</p>}
            <ul className="fh-checks">
              {d.notCounted.map((s) => (
                <li key={s.learnerId} className="fh-student">
                  {person(s)}
                  <span className="fh-hint fh-block">{s.why === 'removed' ? tx(T.removed, { reason: s.reason ?? '' }) : tx(T[s.why], { n: d.minDays })}</span>
                  {d.canEdit && (
                    s.why === 'removed'
                      ? <button type="button" className="btn" disabled={adjust.isPending} onClick={() => adjust.mutate({ teacherId, learnerId: s.learnerId, month, action: 'clear' })}>{tx(T.backToAuto)}</button>
                      : <button type="button" className="btn" onClick={() => setPending({ learnerId: s.learnerId, name: s.name, action: 'add' })}>{tx(T.addToCount)}</button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ErrorLine error={adjust.error} />
      </QueryBoundary>
      {pending && (
        <ReasonDialog
          title={`${pending.action === 'add' ? tx(T.addToCount) : tx(T.removeFromCount)}: ${pending.name}`}
          label={tx(T.reasonLabel)}
          confirmLabel={pending.action === 'add' ? tx(T.addConfirm) : tx(T.removeConfirm)}
          isPending={adjust.isPending}
          error={adjust.error}
          onClose={() => setPending(null)}
          onConfirm={(reason) => adjust.mutate({ teacherId, learnerId: pending.learnerId, month, action: pending.action, reason }, { onSuccess: () => setPending(null) })}
        />
      )}
    </Dialog>
  )
}
