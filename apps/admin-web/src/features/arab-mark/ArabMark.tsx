import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useCopy } from '@/features/organization/copy'
import { T } from '@/features/finance-hub/studentTierCopy'
import type { MarkedStudent } from './api'
import { useArabMarkList, useCanSetArabMark, useLearnerArabMark, useSetArabMark } from './hooks'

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

/** The quick tick list of one teacher's students. */
export function ArabMarkListDialog({ teacherId, onClose }: { teacherId: string; onClose: () => void }) {
  const tx = useCopy()
  const q = useArabMarkList(teacherId)
  const set = useSetArabMark()
  const rows: MarkedStudent[] = q.data?.students ?? []
  return (
    <Dialog title={`${tx(T.marksTitle)}${q.data ? `: ${q.data.teacher.name}` : ''}`} onClose={onClose} footer={<DialogCancelButton onClick={onClose} />}>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        <p className="fh-hint">{tx(T.marksHint)}</p>
        {rows.length === 0 && <p>{tx(T.marksEmpty)}</p>}
        <ul className="am-list" data-testid="arab-mark-list">
          {rows.map((s) => (
            <li key={s.learnerId} className="am-row">
              <label className="am-tick">
                <input
                  type="checkbox" checked={s.isArab === true} disabled={set.isPending}
                  onChange={(e) => set.mutate({ learnerId: s.learnerId, isArab: e.target.checked ? true : null })}
                />
                <bdi>{s.name}</bdi>
              </label>
              <span className="fh-hint">{s.isArab === true ? tx(T.markArab) : s.isArab === false ? tx(T.markNotArab) : tx(T.markUnset)}</span>
            </li>
          ))}
        </ul>
        {set.error && <p className="fh-hint" role="alert">{(set.error as Error).message}</p>}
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
