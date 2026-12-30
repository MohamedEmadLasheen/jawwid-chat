import { useState } from 'react'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useCopy } from '@/features/organization/copy'
import { T } from '@/features/finance-hub/studentTierCopy'
import type { MarkedStudent } from './api'
import { useArabMarkList, useCanSetArabMark, useLearnerArabMark, useSetArabMark, useSetManyArabMarks } from './hooks'

/** Arab / not Arab / not marked: three plain buttons, big enough for a thumb. */
function Choice({ value, disabled, onPick }: { value: boolean | null; disabled: boolean; onPick: (v: boolean | null) => void }) {
  const tx = useCopy()
  const opts: Array<{ v: boolean | null; label: string }> = [
    { v: true, label: tx(T.markArab) },
    { v: false, label: tx(T.markNotArab) },
    { v: null, label: tx(T.markUnset) },
  ]
  return (
    <div className="am-choice" role="group">
      {opts.map((o) => (
        <button key={String(o.v)} type="button" className={`btn${value === o.v ? ' btn--primary' : ''}`} aria-pressed={value === o.v} disabled={disabled || value === o.v} onClick={() => onPick(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Where a student is assigned to a teacher: the one student's mark. Renders nothing for anyone who may not set it. */
export function ArabMarkField({ learnerId }: { learnerId: string }) {
  const tx = useCopy()
  const can = useCanSetArabMark()
  const q = useLearnerArabMark(learnerId, can.data?.canSet === true)
  const set = useSetArabMark()
  if (!can.data?.canSet || !q.data) return null
  return (
    <div className="field" data-testid="arab-mark-field">
      <span className="field__label">{tx(T.marksTitle)}</span>
      <Choice value={q.data.isArab} disabled={set.isPending} onPick={(v) => set.mutate({ learnerId, isArab: v })} />
    </div>
  )
}

export type MarkFilter = 'all' | 'arab' | 'nonArab' | 'unset' | 'byName'
const matches = (f: MarkFilter, s: MarkedStudent) => f === 'all' || (f === 'arab' ? s.isArab === true : f === 'nonArab' ? s.isArab === false : f === 'unset' ? s.isArab === null : s.byName)

/** The numbers at a glance (total, Arab, non-Arab, not chosen, by name); each one opens that list. Renders nothing for anyone who may not see it. */
export function ArabMarkSummary({ teacherId, onOpen }: { teacherId: string; onOpen: (f: MarkFilter) => void }) {
  const tx = useCopy()
  const can = useCanSetArabMark()
  const q = useArabMarkList(teacherId, can.data?.canSet === true)
  const sm = q.data?.summary
  if (!can.data?.canSet || !sm) return null
  const items: Array<{ f: MarkFilter; label: string; n: number }> = [
    { f: 'all', label: tx(T.sumTotal), n: sm.total },
    { f: 'arab', label: tx(T.sumArab), n: sm.arab },
    { f: 'nonArab', label: tx(T.sumNonArab), n: sm.nonArab },
    { f: 'unset', label: tx(T.sumUnset), n: sm.unset },
    { f: 'byName', label: tx(T.sumByName), n: sm.byName },
  ]
  return (
    <div data-testid="arab-mark-summary">
      <div className="am-summary" role="group" aria-label={tx(T.sumTotal)}>
        {items.map((i) => (
          <button key={i.f} type="button" className="am-stat" data-filter={i.f} onClick={() => onOpen(i.f)}>
            <strong>{i.n}</strong>
            <span>{i.label}</span>
          </button>
        ))}
      </div>
      <p className="fh-hint">{tx(T.sumHint)}</p>
    </div>
  )
}

/** One teacher's students: the numbers, a filter by tapping them, a choice per student, and several at once (select, then Arab or non-Arab). */
export function ArabMarkListDialog({ teacherId, onClose, initialFilter = 'all' }: { teacherId: string; onClose: () => void; initialFilter?: MarkFilter }) {
  const tx = useCopy()
  const q = useArabMarkList(teacherId)
  const set = useSetArabMark()
  const many = useSetManyArabMarks()
  const [filter, setFilter] = useState<MarkFilter>(initialFilter)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const all: MarkedStudent[] = q.data?.students ?? []
  const rows = all.filter((s) => matches(filter, s))
  const sm = q.data?.summary
  const busy = set.isPending || many.isPending
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const chosen = all.filter((s) => picked.has(s.learnerId)).map((s) => s.learnerId)
  const bulk = (isArab: boolean) => many.mutate({ teacherId, learnerIds: chosen, isArab }, { onSuccess: () => setPicked(new Set()) })
  const tabs: Array<{ f: MarkFilter; label: string; n: number }> = sm
    ? [{ f: 'all', label: tx(T.sumTotal), n: sm.total }, { f: 'arab', label: tx(T.sumArab), n: sm.arab }, { f: 'nonArab', label: tx(T.sumNonArab), n: sm.nonArab }, { f: 'unset', label: tx(T.sumUnset), n: sm.unset }, { f: 'byName', label: tx(T.sumByName), n: sm.byName }]
    : []
  return (
    <Dialog title={`${tx(T.marksTitle)}${q.data ? `: ${q.data.teacher.name}` : ''}`} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        <p className="fh-hint">{tx(T.marksHint)}</p>
        <div className="am-summary" role="group" aria-label={tx(T.sumTotal)}>
          {tabs.map((i) => (
            <button key={i.f} type="button" className={`am-stat${filter === i.f ? ' am-stat--on' : ''}`} data-filter={i.f} aria-pressed={filter === i.f} onClick={() => setFilter(i.f)}>
              <strong>{i.n}</strong>
              <span>{i.label}</span>
            </button>
          ))}
        </div>
        {all.length === 0 && <p>{tx(T.marksEmpty)}</p>}
        {rows.length > 0 && (
          <div className="am-bulk">
            <button type="button" className="btn" disabled={busy} onClick={() => setPicked(new Set(rows.map((r) => r.learnerId)))}>{tx(T.selectAll)}</button>
            {chosen.length > 0 && (
              <>
                <span className="fh-hint" role="status">{tx(T.selectedCount, { n: chosen.length })}</span>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => bulk(true)}>{tx(T.bulkArab)}</button>
                <button type="button" className="btn btn--primary" disabled={busy} onClick={() => bulk(false)}>{tx(T.bulkNonArab)}</button>
                <button type="button" className="btn" disabled={busy} onClick={() => setPicked(new Set())}>{tx(T.clearSelection)}</button>
              </>
            )}
          </div>
        )}
        <ul className="am-list" data-testid="arab-mark-list">
          {rows.map((s) => (
            <li key={s.learnerId} className="am-row">
              <label className="am-tick">
                <input type="checkbox" checked={picked.has(s.learnerId)} disabled={busy} onChange={() => toggle(s.learnerId)} />
                <bdi>{s.name}</bdi>
                {s.byName && <span className="fh-hint">{tx(T.sumByName)}</span>}
              </label>
              <Choice value={s.isArab} disabled={busy} onPick={(v) => set.mutate({ learnerId: s.learnerId, isArab: v })} />
            </li>
          ))}
        </ul>
        {(set.error || many.error) && <p className="fh-hint" role="alert">{((set.error ?? many.error) as Error).message}</p>}
        {many.isSuccess && <p className="fh-hint" role="status">{tx(T.bulkDone, { n: many.data.changed })}</p>}
      </QueryBoundary>
    </Dialog>
  )
}

/** The button that opens the tick list; hidden from anyone the server would refuse. */
export function ArabMarkListButton({ teacherId, onOpen }: { teacherId: string; onOpen: () => void }) {
  const tx = useCopy()
  const can = useCanSetArabMark()
  if (!can.data?.canSet) return null
  return <button type="button" className="btn btn--sm" data-teacher={teacherId} onClick={onOpen}>{tx(T.marksTitle)}</button>
}
