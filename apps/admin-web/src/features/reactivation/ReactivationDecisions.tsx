import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import type { Pair } from '@/features/teachers/copy'
import { WEEKDAY, describeOpsError, formatDay } from '@/features/teachers/opsCopy'
import { useOp, useTeacherCandidates } from '@/features/teachers/opsHooks'

/**
 * A stopped family's account was reactivated (owner, 2026-12-20): nothing is on the schedule until a supervisor decides.
 * Shown to everyone who may change a child's regular times (GET /reactivation-decisions answers only for them): the primary
 * supervisor, the backup, the manager and the super admin. The server re-checks every decision.
 */
export interface Weekly {
  weekday: number
  start: string
  durationMinutes: number
}
export interface DecisionLearner {
  id: string
  name: string
  teacher: { id: string; name: string } | null
  slots: Weekly[]
  untaken: { upcoming: number; past: number }
}
export interface Decision {
  id: string
  familyId: string
  /** The family's parent accounts: reactivating one of them opens this decision at once. */
  accountIds: string[]
  familyName: string
  stoppedAt: string
  learners: DecisionLearner[]
}

export const reactivationKeys = { all: ['reactivation-decisions'] as const }
export const reactivationApi = {
  waiting: () => api.get<{ decisions: Decision[] }>('/reactivation-decisions'),
  decide: (id: string, choice: 'continue' | 'new-subscription', learners: unknown[]) =>
    api.post<unknown>(`/reactivation-decisions/${id}/${choice}`, { learners }),
}

const C = {
  title: { en: 'Waiting for a decision', ar: 'بانتظار قرار' } satisfies Pair,
  hint: {
    en: 'The account is active again, but none of its lessons are on the schedule until you choose.',
    ar: 'الحساب رجع يعمل، لكن لا توجد أي حصة له على الجدول حتى تختاري.',
  } satisfies Pair,
  decide: { en: 'Decide', ar: 'اتخاذ القرار' } satisfies Pair,
  stopped: { en: 'Stopped on {date}', ar: 'موقوف منذ {date}' } satisfies Pair,
  untaken: { en: '{n} lessons not taken', ar: '{n} حصة لم يأخذها' } satisfies Pair,
  dialogTitle: { en: 'Account reactivated: {name}', ar: 'رجوع الحساب: {name}' } satisfies Pair,
  choose: { en: 'What happens to the lessons?', ar: 'ماذا نفعل بالحصص؟' } satisfies Pair,
  keepOld: { en: 'Continue the old lessons', ar: 'يكمل حصصه القديمة' } satisfies Pair,
  keepOldHint: {
    en: 'The lessons not taken go back on the schedule. Keep the weekly times or change the days, times or teacher.',
    ar: 'الحصص التي لم يأخذها ترجع على الجدول. اتركي المواعيد كما هي أو غيّري الأيام والأوقات أو المعلم.',
  } satisfies Pair,
  fresh: { en: 'New subscription', ar: 'اشتراك جديد' } satisfies Pair,
  freshHint: {
    en: 'The old lessons not taken are deleted completely. Enter the new weekly times and teacher.',
    ar: 'الحصص القديمة التي لم يأخذها تُحذف تماماً من النظام. أدخلي المواعيد الأسبوعية الجديدة والمعلم.',
  } satisfies Pair,
  deleteWarn: {
    en: '{n} lessons will be deleted for good.',
    ar: 'سيتم حذف {n} حصة نهائياً.',
  } satisfies Pair,
  teacher: { en: 'Teacher', ar: 'المعلم' } satisfies Pair,
  day: { en: 'Day', ar: 'اليوم' } satisfies Pair,
  time: { en: 'Start', ar: 'البداية' } satisfies Pair,
  minutes: { en: 'Minutes', ar: 'الدقائق' } satisfies Pair,
  addTime: { en: 'Add a weekly time', ar: 'إضافة موعد أسبوعي' } satisfies Pair,
  removeTime: { en: 'Remove', ar: 'حذف' } satisfies Pair,
  notReturning: { en: 'No weekly times (this child does not return)', ar: 'بلا مواعيد (هذا الطفل لن يعود)' } satisfies Pair,
  confirmContinue: { en: 'Put the lessons back', ar: 'إعادة الحصص' } satisfies Pair,
  confirmFresh: { en: 'Delete the old lessons and start', ar: 'حذف الحصص القديمة وبدء الاشتراك' } satisfies Pair,
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' } satisfies Pair,
  needsTimes: { en: 'Each child needs at least one weekly time, or none if they do not return.', ar: 'لكل طفل موعد أسبوعي واحد على الأقل، أو بلا مواعيد إن لم يعد.' } satisfies Pair,
}
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '')

export function useReactivationDecisions() {
  return useQuery({ queryKey: reactivationKeys.all, queryFn: reactivationApi.waiting, staleTime: 15_000 })
}

/** The "needs decision" notice, at the top of the supervisors' queue. Renders nothing when no family waits. */
export function ReactivationDecisions() {
  const { locale, number } = useI18n()
  const tx = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  const q = useReactivationDecisions()
  const [open, setOpen] = useState<Decision | null>(null)
  const list = q.data?.decisions ?? []
  if (list.length === 0) return null
  return (
    <section className="sheet" aria-label={tx(C.title)}>
      <div className="sheet-bar">
        <strong>{tx(C.title)}</strong> <span className="ts-muted">{number(list.length)}</span>
        <p className="ts-muted">{tx(C.hint)}</p>
      </div>
      {list.map((d) => {
        const untaken = d.learners.reduce((n, l) => n + l.untaken.upcoming + l.untaken.past, 0)
        return (
          <div className="rowx" key={d.id}>
            <div className="rw-who">
              <span className="rw-who__text">
                <strong className="rw-name">
                  <bdi>{d.familyName}</bdi>
                </strong>
                <span className="rw-reason">
                  {d.learners.map((l) => l.name).join(locale === 'ar' ? '، ' : ', ')} · {fill(tx(C.untaken), { n: number(untaken) })} ·{' '}
                  {fill(tx(C.stopped), { date: formatDay(d.stoppedAt.slice(0, 10), locale) })}
                </span>
              </span>
            </div>
            <div className="cell-actions">
              <button type="button" className="btn btn--sm btn--primary" onClick={() => setOpen(d)}>
                {tx(C.decide)}
              </button>
            </div>
          </div>
        )
      })}
      {open && <ReactivationDialog decision={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

interface Draft {
  teacherId: string
  slots: Weekly[]
}

export function ReactivationDialog({ decision, onClose }: { decision: Decision; onClose: () => void }) {
  const { locale, number } = useI18n()
  const tx = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  const base = useId()
  const candidates = useTeacherCandidates()
  const op = useOp((f: () => Promise<unknown>) => f())
  const qc = useQueryClient()
  const [choice, setChoice] = useState<'continue' | 'new-subscription'>('continue')
  const [drafts, setDrafts] = useState<Record<string, Draft>>(
    Object.fromEntries(decision.learners.map((l) => [l.id, { teacherId: l.teacher?.id ?? '', slots: l.slots.map((s) => ({ ...s })) }])),
  )
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const upcoming = decision.learners.reduce((n, l) => n + l.untaken.upcoming + l.untaken.past, 0)
  const patch = (id: string, f: (d: Draft) => Draft) => setDrafts((s) => ({ ...s, [id]: f(s[id]!) }))
  const teachers = candidates.data?.teachers ?? []

  const submit = async () => {
    setPending(true)
    setError(null)
    try {
      const learners = decision.learners.map((l) => {
        const d = drafts[l.id]!
        const sameSlots = JSON.stringify(d.slots) === JSON.stringify(l.slots)
        const sameTeacher = d.teacherId === (l.teacher?.id ?? '')
        if (choice === 'continue' && sameSlots && sameTeacher) return { learnerId: l.id }
        return { learnerId: l.id, ...(sameTeacher || !d.teacherId ? {} : { teacherId: d.teacherId }), slots: d.slots }
      })
      await op.mutateAsync(() => reactivationApi.decide(decision.id, choice, learners))
      await qc.invalidateQueries({ queryKey: reactivationKeys.all })
      onClose()
    } catch (e) {
      setError(e)
      setPending(false)
    }
  }

  return (
    <Dialog
      title={fill(tx(C.dialogTitle), { name: decision.familyName })}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className={choice === 'continue' ? 'btn btn--primary' : 'btn btn--danger'} disabled={pending} onClick={() => void submit()}>
            {pending ? tx(C.saving) : tx(choice === 'continue' ? C.confirmContinue : C.confirmFresh)}
          </button>
        </>
      }
    >
      <fieldset className="field">
        <legend className="field__label">{tx(C.choose)}</legend>
        {(
          [
            ['continue', C.keepOld, C.keepOldHint],
            ['new-subscription', C.fresh, C.freshHint],
          ] as const
        ).map(([value, label, hint]) => (
          <label key={value} className="field__check">
            <input type="radio" name={`${base}-choice`} checked={choice === value} onChange={() => setChoice(value)} />
            <span>
              <strong>{tx(label)}</strong>
              <span className="ts-muted"> — {tx(hint)}</span>
            </span>
          </label>
        ))}
        {choice === 'new-subscription' && (
          <div className="banner banner--danger" role="alert">
            {fill(tx(C.deleteWarn), { n: number(upcoming) })}
          </div>
        )}
      </fieldset>
      {decision.learners.map((l) => {
        const d = drafts[l.id]!
        return (
          <fieldset className="field" key={l.id} data-learner={l.id}>
            <legend className="field__label">
              <bdi>{l.name}</bdi> · {fill(tx(C.untaken), { n: number(l.untaken.upcoming + l.untaken.past) })}
            </legend>
            <label className="field__label" htmlFor={`${base}-${l.id}-teacher`}>{tx(C.teacher)}</label>
            <SearchableSelect id={`${base}-${l.id}-teacher`} className="select" value={d.teacherId} onValueChange={(v) => patch(l.id, (x) => ({ ...x, teacherId: v }))}>
              {l.teacher && !teachers.some((t) => t.id === l.teacher?.id) && <option value={l.teacher.id}>{l.teacher.name}</option>}
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </SearchableSelect>
            {d.slots.length === 0 && <p className="ts-muted">{tx(C.notReturning)}</p>}
            {d.slots.map((s, i) => (
              <div className="rowx" key={i} data-slot={i}>
                <select
                  className="select"
                  aria-label={tx(C.day)}
                  value={s.weekday}
                  onChange={(e) => patch(l.id, (x) => ({ ...x, slots: x.slots.map((y, j) => (j === i ? { ...y, weekday: Number(e.target.value) } : y)) }))}
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((w) => (
                    <option key={w} value={w}>{tx(WEEKDAY[w]!)}</option>
                  ))}
                </select>
                <input
                  className="input"
                  type="time"
                  aria-label={tx(C.time)}
                  value={s.start}
                  onChange={(e) => patch(l.id, (x) => ({ ...x, slots: x.slots.map((y, j) => (j === i ? { ...y, start: e.target.value } : y)) }))}
                />
                <input
                  className="input"
                  type="number"
                  min={10}
                  max={240}
                  aria-label={tx(C.minutes)}
                  value={s.durationMinutes}
                  onChange={(e) => patch(l.id, (x) => ({ ...x, slots: x.slots.map((y, j) => (j === i ? { ...y, durationMinutes: Number(e.target.value) } : y)) }))}
                />
                <button type="button" className="btn btn--sm" onClick={() => patch(l.id, (x) => ({ ...x, slots: x.slots.filter((_, j) => j !== i) }))}>
                  {tx(C.removeTime)}
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => patch(l.id, (x) => ({ ...x, slots: [...x.slots, { weekday: 1, start: '17:00', durationMinutes: x.slots[0]?.durationMinutes ?? 30 }] }))}
            >
              {tx(C.addTime)}
            </button>
          </fieldset>
        )
      })}
      {error !== null && (
        <div className="banner banner--danger" role="alert">
          {describeOpsError(error, locale)}
        </div>
      )}
    </Dialog>
  )
}
