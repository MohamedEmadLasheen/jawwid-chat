import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { LOCALE_TAG, useI18n } from '@/core/i18n/I18nProvider'
import { api } from '@/core/api/client'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { describeError } from '@/features/subscriptions/copy'
import { journeyApi, journeyKeys } from '@/features/journey/api'
import { subjectKeys, subjectsApi, type StudentSubject } from '@/features/subjects/api'
import { WeeklyTimesFields, emptyTimeRow, timesProblems, toTimes, type TimeRow } from '@/features/registration-subjects/WeeklyTimesFields'
import { chatKeys } from './chatApi'

const T = {
  title: { en: 'Change lesson times — {name}', ar: 'تغيير المواعيد — {name}' },
  hint: {
    en: 'Tick what changes. Only lessons still to come move; finished lessons and reports stay as they are. Everything ticked is saved together, or nothing is.',
    ar: 'علّم على ما سيتغير. تتغير الحصص القادمة فقط؛ الحصص التي مضت وتقاريرها تبقى كما هي. كل ما علّمت عليه يُحفظ معًا أو لا يُحفظ شيء.',
  },
  change: { en: 'Change', ar: 'تغيير' },
  from: { en: 'From', ar: 'اعتبارًا من' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  nothing: { en: 'Tick at least one subject to change.', ar: 'علّم على مادة واحدة على الأقل لتغييرها.' },
  clash: {
    en: '{a} at {time} clashes with {b} at {other}: a student cannot have two lessons at once.',
    ar: 'موعد «{a}» الساعة {time} يتعارض مع «{b}» الساعة {other}: لا يمكن للطالب حضور حصتين في وقت واحد.',
  },
  main: { en: 'Main subject', ar: 'المادة الأساسية' },
  button: { en: 'Change lesson times', ar: 'تغيير المواعيد' },
  times: { en: 'Lesson times', ar: 'مواعيد الحصص' },
  done: { en: 'The times were changed everywhere: the schedule, the family, the teacher and the next reports.', ar: 'تغيّرت المواعيد في كل النظام: الجدول وحساب الأسرة والمعلم والتقارير القادمة.' },
} satisfies Record<string, { en: string; ar: string }>
export { T as GROUP_TIMES_COPY }

interface Unit {
  key: string
  learnerId: string
  learnerName: string
  subjectId: string | null
  subjectName: string
  rows: TimeRow[]
  duration: string
}
/** Weekday 1 = Monday … 7 (or 0) = Sunday, in the reader's language. */
const dayName = (w: string, locale: string) =>
  new Intl.DateTimeFormat(LOCALE_TAG[locale as keyof typeof LOCALE_TAG], { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, Number(w) || 7)))
const unitKey = (learnerId: string, subjectId: string | null) => `${learnerId}:${subjectId ?? ''}`
const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/**
 * PD-102: "change lesson times" from inside a lesson group. Every child of the group, and under each child every subject, with its
 * current days, hours and lesson length. Tick what changes, edit the times (each child / subject its own), and save: ONE request
 * (POST /schedule-batch) that applies them all together or none, with the free-time check on the final times so two subjects can
 * swap. It is the same rule and the same permission as changing times on the student's page; only future lessons move.
 */
export function GroupTimesDialog({ conversationId, name, onClose, onDone }: { conversationId: string; name: string; onClose: () => void; onDone: (text: string) => void }) {
  const { locale } = useI18n()
  const tx = (p: { en: string; ar: string }) => (locale === 'ar' ? p.ar : p.en)
  const qc = useQueryClient()
  const learners = useQuery({ queryKey: journeyKeys.learners(conversationId), queryFn: () => journeyApi.groupLearners(conversationId) })
  const list = learners.data?.learners ?? []
  const subjectQs = useQueries({ queries: list.map((l) => ({ queryKey: subjectKeys.learner(l.id), queryFn: () => subjectsApi.list(l.id) })) })
  const loading = learners.isLoading || subjectQs.some((q) => q.isLoading)
  const error = learners.error ?? subjectQs.find((q) => q.error)?.error ?? null
  const ready = !loading && !error

  const units: Unit[] = []
  list.forEach((l, i) => {
    const subs: StudentSubject[] = subjectQs[i]?.data ?? []
    // A child whose subjects could not be read still has the main subject's times from the group's own payload.
    const rows = subs.length > 0 ? subs : [{ id: null, isPrimary: true, course: l.course, times: l.schedule.map((s) => ({ weekday: s.weekday, time: s.start })), durationMinutes: l.schedule[0]?.durationMinutes ?? 30 } as unknown as StudentSubject]
    for (const s of rows) {
      const sid = s.isPrimary ? null : s.id
      units.push({
        key: unitKey(l.id, sid),
        learnerId: l.id,
        learnerName: l.name,
        subjectId: sid,
        subjectName: s.course?.name ?? tx(T.main),
        rows: (s.times ?? []).length > 0 ? s.times.map((x) => ({ weekday: String(x.weekday), time: x.time })) : [emptyTimeRow()],
        duration: String(s.durationMinutes ?? 30),
      })
    }
  })

  const [edits, setEdits] = useState<Record<string, { rows: TimeRow[]; duration: string }>>({})
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const [from, setFrom] = useState('')
  const [tried, setTried] = useState(false)
  const save = useMutation({
    mutationFn: (body: unknown) => api.post<{ changed: number }>('/schedule-batch', body),
    onSuccess: () => {
      void qc.invalidateQueries()
      void qc.invalidateQueries({ queryKey: chatKeys.all })
      onDone(tx(T.done))
    },
  })

  const current = (u: Unit) => edits[u.key] ?? { rows: u.rows, duration: u.duration }
  const onlyOne = units.length === 1
  const isOn = (u: Unit) => onlyOne || ticked[u.key] === true
  const chosen = units.filter(isOn)

  // The final times of each child (ticked: the edited ones; others: as they are): one student, one lesson at a time.
  let clash: string | null = null
  for (const l of list) {
    const mine = units.filter((u) => u.learnerId === l.id)
    for (let a = 0; a < mine.length && !clash; a++) {
      for (let b = a + 1; b < mine.length && !clash; b++) {
        const A = isOn(mine[a]!) ? current(mine[a]!) : { rows: mine[a]!.rows, duration: mine[a]!.duration }
        const B = isOn(mine[b]!) ? current(mine[b]!) : { rows: mine[b]!.rows, duration: mine[b]!.duration }
        for (const x of toTimes(A.rows)) {
          for (const y of toTimes(B.rows)) {
            if (x.weekday === y.weekday && minuteOf(x.time) < minuteOf(y.time) + (Number(B.duration) || 30) && minuteOf(y.time) < minuteOf(x.time) + (Number(A.duration) || 30)) {
              clash = tx(T.clash).replace('{a}', mine[a]!.subjectName).replace('{time}', x.time).replace('{b}', mine[b]!.subjectName).replace('{other}', y.time)
            }
          }
        }
      }
    }
  }

  const problems = chosen.map((u) => ({ u, p: timesProblems(current(u).rows), d: Number(current(u).duration) }))
  const invalid = problems.some(({ p, d }) => p.missing || p.bad.length > 0 || !Number.isInteger(d) || d < 15 || d > 240)
  const submit = () => {
    setTried(true)
    if (chosen.length === 0 || invalid || clash) return
    save.mutate({
      items: chosen.map((u) => ({
        learnerId: u.learnerId,
        ...(u.subjectId ? { subjectId: u.subjectId } : {}),
        slots: toTimes(current(u).rows).map((t) => ({ weekday: t.weekday, start: t.time, durationMinutes: Number(current(u).duration) })),
        ...(from ? { effectiveFrom: from } : {}),
      })),
    })
  }

  return (
    <Dialog
      title={tx(T.title).replace('{name}', name)}
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" disabled={!ready || save.isPending} onClick={submit}>
            {save.isPending ? tx(T.saving) : tx(T.save)}
          </button>
        </>
      }
    >
      <QueryBoundary isLoading={loading} error={error} onRetry={() => void learners.refetch()}>
        <p className="field__hint">{tx(T.hint)}</p>
        {save.error && <div className="banner banner--danger" role="alert">{describeError(save.error, locale)}</div>}
        {tried && chosen.length === 0 && <p className="field__error" role="alert">{tx(T.nothing)}</p>}
        {clash && <p className="banner banner--danger" role="alert">{clash}</p>}
        {units.map((u) => {
          const on = isOn(u)
          const cur = current(u)
          const pr = timesProblems(cur.rows)
          return (
            <fieldset className="tj-fieldset" key={u.key} data-testid={`gt-${u.key}`}>
              <legend className="tj-legend">{list.length > 1 ? `${u.learnerName} · ${u.subjectName}` : u.subjectName}</legend>
              {!onlyOne && (
                <label className="field subj-check">
                  <input type="checkbox" checked={on} onChange={(e) => setTicked({ ...ticked, [u.key]: e.target.checked })} />
                  <span>{tx(T.change)}</span>
                </label>
              )}
              {on ? (
                <WeeklyTimesFields
                  rows={cur.rows}
                  onChange={(rows) => setEdits({ ...edits, [u.key]: { ...cur, rows } })}
                  duration={cur.duration}
                  onDuration={(duration) => setEdits({ ...edits, [u.key]: { ...cur, duration } })}
                  missing={tried && pr.missing}
                  badRows={tried ? pr.bad : []}
                />
              ) : (
                <p dir="ltr" className="tf-muted">
                  {u.rows.filter((r) => r.weekday).map((r) => `${dayName(r.weekday, locale)} ${r.time}`).join('  ·  ') || '—'}
                </p>
              )}
            </fieldset>
          )
        })}
        <div className="field">
          <label className="field__label" htmlFor="gt-from">{tx(T.from)}</label>
          <input id="gt-from" className="input" type="date" dir="ltr" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
      </QueryBoundary>
    </Dialog>
  )
}
