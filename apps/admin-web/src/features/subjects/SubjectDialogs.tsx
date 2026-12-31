import { useId, useState, type ReactNode } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { describeError } from '@/features/subscriptions/copy'
import { journeyApi, journeyKeys } from '@/features/journey/api'
import { useLearnerOptions, useTeacherOptions } from '@/features/lesson-groups/hooks'
import { useQuery } from '@tanstack/react-query'
import { WeeklyTimesFields, emptyTimeRow, timesProblems, toTimes, type TimeRow } from '@/features/registration-subjects/WeeklyTimesFields'
import { useSubjects } from './hooks'
import { clashWithOthers } from './times'
import type { StudentSubject } from './api'
import { B, courseName, useCopy } from './copy'
import { useAddSubject, useAddSubjectPackage, useGrantSubjectExtra, useUpdateSubject } from './hooks'

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error">{error}</span>}
    </div>
  )
}

function Footer({ onCancel, onSave, pending, label }: { onCancel: () => void; onSave: () => void; pending: boolean; label: string }) {
  const tx = useCopy()
  return (
    <>
      <DialogCancelButton onClick={onCancel} />
      <button type="button" className="btn btn--primary" disabled={pending} onClick={onSave}>
        {pending ? tx(B.saving) : label}
      </button>
    </>
  )
}

function ServerError({ error }: { error: unknown }) {
  const { locale } = useI18n()
  if (!error) return null
  return <div className="banner banner--danger" role="alert">{describeError(error, locale)}</div>
}

function useTeacherChoices() {
  const q = useTeacherOptions()
  return (q.data?.teachers ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name }))
}
function useSupervisorChoices() {
  const q = useLearnerOptions()
  return (q.data?.filters.supervisors ?? []).map((s) => ({ value: s.id, label: s.name }))
}

/**
 * Add a subject: course, teacher, optionally another supervisor. "Same chat" is offered only when the chosen teacher is the
 * student's own teacher (case B); any other teacher gets the subject its own chat (case A).
 */
export function AddSubjectDialog({
  learnerId,
  studentTeacherId,
  onClose,
}: {
  learnerId: string
  studentTeacherId: string | null
  onClose: () => void
}) {
  const tx = useCopy()
  const add = useAddSubject(learnerId)
  const existing = useSubjects(learnerId)
  const courses = useQuery({ queryKey: journeyKeys.courses, queryFn: journeyApi.courses })
  const courseOptions = (courses.data?.courses ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.name }))
  const teacherOptions = useTeacherChoices()
  const supervisorOptions = useSupervisorChoices()
  const [courseId, setCourseId] = useState('')
  const [teacherId, setTeacherId] = useState('')
  const [supervisorId, setSupervisorId] = useState('')
  const [sameChat, setSameChat] = useState(false)
  const [lessons, setLessons] = useState('')
  const [planMonths, setPlanMonths] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [note, setNote] = useState('')
  const [rows, setRows] = useState<TimeRow[]>([emptyTimeRow()])
  const [duration, setDuration] = useState('30')
  const [tried, setTried] = useState(false)
  // "Same chat" needs the student's own chat to exist already (the main subject's); otherwise the subject gets its own.
  const studentHasChat = (existing.data ?? []).some((s) => s.isPrimary && !!s.conversationId)
  const canShareChat = !!teacherId && teacherId === studentTeacherId && studentHasChat
  const n = Number(lessons)
  const lessonsBad = !Number.isInteger(n) || n < 1 || n > 1000
  const minutes = Number(duration)
  const durationBad = !Number.isInteger(minutes) || minutes < 15 || minutes > 240
  const problems = timesProblems(rows)
  const clash = clashWithOthers(toTimes(rows), durationBad ? 30 : minutes, existing.data ?? [], null)
  const courseLabel = courseOptions.find((c) => c.value === courseId)?.label ?? ''
  const submit = () => {
    setTried(true)
    if (!courseId || !teacherId || lessonsBad || durationBad || problems.missing || problems.bad.length > 0 || clash) return
    add.mutate(
      {
        courseId,
        teacherId,
        ...(supervisorId ? { supervisorId } : {}),
        sameChat: canShareChat && sameChat,
        lessons: n,
        ...(planMonths ? { planMonths: Number(planMonths) } : {}),
        ...(startsOn ? { startsOn } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        schedule: toTimes(rows),
        durationMinutes: minutes,
      },
      { onSuccess: onClose },
    )
  }
  return (
    <Dialog title={tx(B.addTitle)} onClose={onClose} footer={<Footer onCancel={onClose} onSave={submit} pending={add.isPending} label={tx(B.save)} />}>
      <ServerError error={add.error} />
      <Field label={tx(B.course)} error={tried && !courseId ? tx(B.required) : null}>
        {(id) => <SearchableSelect id={id} className="select" value={courseId} onValueChange={setCourseId} options={courseOptions} placeholder={tx(B.choose)} />}
      </Field>
      <Field label={tx(B.teacher)} error={tried && !teacherId ? tx(B.required) : null}>
        {(id) => (
          <SearchableSelect
            id={id}
            className="select"
            value={teacherId}
            onValueChange={(v) => {
              setTeacherId(v)
              if (v !== studentTeacherId) setSameChat(false)
            }}
            options={teacherOptions}
            placeholder={tx(B.choose)}
          />
        )}
      </Field>
      <Field label={tx(B.supervisor)}>
        {(id) => <SearchableSelect id={id} className="select" value={supervisorId} onValueChange={setSupervisorId} options={supervisorOptions} placeholder={tx(B.noSupervisor)} />}
      </Field>
      {canShareChat && (
        <label className="field subj-check">
          <input type="checkbox" checked={sameChat} onChange={(e) => setSameChat(e.target.checked)} />
          <span>{tx(B.sameChat)}</span>
          <span className="field__hint">{tx(B.sameChatHint)}</span>
        </label>
      )}
      <Field label={tx(B.lessons)} error={tried && lessonsBad ? tx(B.invalidLessons) : null}>
        {(id) => <input id={id} className="input" type="number" min={1} max={1000} inputMode="numeric" value={lessons} onChange={(e) => setLessons(e.target.value)} />}
      </Field>
      <Field label={tx(B.planMonths)}>
        {(id) => (
          <SearchableSelect id={id} className="select" value={planMonths} onValueChange={setPlanMonths} clearable={false}>
            <option value="">{tx(B.noPlan)}</option>
            {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m}</option>)}
          </SearchableSelect>
        )}
      </Field>
      <Field label={tx(B.startsOn)}>
        {(id) => <input id={id} className="input" type="date" dir="ltr" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />}
      </Field>
      <WeeklyTimesFields rows={rows} onChange={setRows} duration={duration} onDuration={setDuration} missing={tried && problems.missing} badRows={tried ? problems.bad : []} />
      <p className="field__hint">{tx(B.timesHint)}</p>
      {clash && (
        <p className="banner banner--danger" role="alert">
          {tx(B.clash, { mine: courseLabel || tx(B.course), time: clash.time, other: courseName(clash.other, tx(B.noCourse)), otherTime: clash.otherTime })}
        </p>
      )}
      <Field label={tx(B.note)}>
        {(id) => <textarea id={id} className="input tf-textarea" dir="auto" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </Dialog>
  )
}

export function AddSubjectPackageDialog({ learnerId, subject, onClose }: { learnerId: string; subject: StudentSubject; onClose: () => void }) {
  const tx = useCopy()
  const add = useAddSubjectPackage(learnerId)
  const existing = useSubjects(learnerId)
  const [lessons, setLessons] = useState('')
  const [planMonths, setPlanMonths] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [note, setNote] = useState('')
  const [invalid, setInvalid] = useState(false)
  // The subject's current weekly times come filled in and can be changed; with none, they are asked for.
  const hasTimes = (subject.times ?? []).length > 0
  const [rows, setRows] = useState<TimeRow[]>(hasTimes ? subject.times.map((x) => ({ weekday: String(x.weekday), time: x.time })) : [emptyTimeRow()])
  const [duration, setDuration] = useState(String(subject.durationMinutes ?? 30))
  const [tried, setTried] = useState(false)
  const minutes = Number(duration)
  const durationBad = !Number.isInteger(minutes) || minutes < 15 || minutes > 240
  const problems = timesProblems(rows)
  const clash = clashWithOthers(toTimes(rows), durationBad ? 30 : minutes, existing.data ?? [], subject.id)
  const submit = () => {
    setTried(true)
    const n = Number(lessons)
    if (!Number.isInteger(n) || n < 1 || n > 1000) return setInvalid(true)
    setInvalid(false)
    if (durationBad || problems.missing || problems.bad.length > 0 || clash) return
    add.mutate(
      {
        id: subject.id,
        lessons: n,
        ...(planMonths ? { planMonths: Number(planMonths) } : {}),
        ...(startsOn ? { startsOn } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        schedule: toTimes(rows),
        durationMinutes: minutes,
      },
      { onSuccess: onClose },
    )
  }
  return (
    <Dialog title={tx(B.packageTitle, { name: courseName(subject, tx(B.noCourse)) })} onClose={onClose} footer={<Footer onCancel={onClose} onSave={submit} pending={add.isPending} label={tx(B.save)} />}>
      <ServerError error={add.error} />
      <Field label={tx(B.lessons)} error={invalid ? tx(B.invalidLessons) : null}>
        {(id) => <input id={id} className="input" type="number" min={1} max={1000} inputMode="numeric" value={lessons} onChange={(e) => setLessons(e.target.value)} />}
      </Field>
      <Field label={tx(B.planMonths)}>
        {(id) => (
          <SearchableSelect id={id} className="select" value={planMonths} onValueChange={setPlanMonths} clearable={false}>
            <option value="">{tx(B.noPlan)}</option>
            {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m}</option>)}
          </SearchableSelect>
        )}
      </Field>
      <Field label={tx(B.startsOn)}>
        {(id) => <input id={id} className="input" type="date" dir="ltr" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />}
      </Field>
      {!hasTimes && <p className="banner banner--warn" role="status">{tx(B.noTimesYet)}</p>}
      <WeeklyTimesFields rows={rows} onChange={setRows} duration={duration} onDuration={setDuration} missing={tried && problems.missing} badRows={tried ? problems.bad : []} />
      <p className="field__hint">{tx(B.timesHint)}</p>
      {clash && (
        <p className="banner banner--danger" role="alert">
          {tx(B.clash, { mine: courseName(subject, tx(B.noCourse)), time: clash.time, other: courseName(clash.other, tx(B.noCourse)), otherTime: clash.otherTime })}
        </p>
      )}
      <Field label={tx(B.note)}>
        {(id) => <textarea id={id} className="input tf-textarea" dir="auto" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
    </Dialog>
  )
}

export function GrantSubjectExtraDialog({ learnerId, subject, onClose }: { learnerId: string; subject: StudentSubject; onClose: () => void }) {
  const tx = useCopy()
  const grant = useGrantSubjectExtra(learnerId)
  const [lessons, setLessons] = useState('1')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const submit = () => {
    const n = Number(lessons)
    const next: Record<string, string> = {}
    if (!Number.isInteger(n) || n < 1 || n > 100) next.lessons = tx(B.invalidExtra)
    if (!reason.trim()) next.reason = tx(B.required)
    setErrors(next)
    if (Object.keys(next).length > 0) return
    grant.mutate({ id: subject.id, lessons: n, reason: reason.trim() }, { onSuccess: onClose })
  }
  return (
    <Dialog title={tx(B.extraTitle, { name: courseName(subject, tx(B.noCourse)) })} onClose={onClose} footer={<Footer onCancel={onClose} onSave={submit} pending={grant.isPending} label={tx(B.grantExtra)} />}>
      <ServerError error={grant.error} />
      <Field label={tx(B.lessons)} error={errors.lessons}>
        {(id) => <input id={id} className="input" type="number" min={1} max={100} step={1} value={lessons} onChange={(e) => setLessons(e.target.value)} />}
      </Field>
      <Field label={tx(B.reason)} error={errors.reason}>
        {(id) => <textarea id={id} className="input tf-textarea" dir="auto" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  )
}

/** Change a subject's teacher and/or supervisor. A teacher change re-points the subject's open lessons and slots only. */
export function ChangeSubjectDialog({ learnerId, subject, onClose }: { learnerId: string; subject: StudentSubject; onClose: () => void }) {
  const tx = useCopy()
  const update = useUpdateSubject(learnerId)
  const teacherOptions = useTeacherChoices()
  const supervisorOptions = useSupervisorChoices()
  const [teacherId, setTeacherId] = useState(subject.teacher.id)
  const [supervisorId, setSupervisorId] = useState(subject.supervisor?.id ?? '')
  const teacherChanged = teacherId !== subject.teacher.id
  const supervisorChanged = supervisorId !== (subject.supervisor?.id ?? '')
  const submit = () => {
    if (!teacherChanged && !supervisorChanged) return onClose()
    update.mutate(
      { id: subject.id, ...(teacherChanged ? { teacherId } : {}), ...(supervisorChanged ? { supervisorId: supervisorId || null } : {}) },
      { onSuccess: onClose },
    )
  }
  return (
    <Dialog title={tx(B.changeTitle, { name: courseName(subject, tx(B.noCourse)) })} onClose={onClose} footer={<Footer onCancel={onClose} onSave={submit} pending={update.isPending} label={tx(B.save)} />}>
      <ServerError error={update.error} />
      <Field label={tx(B.teacher)}>
        {(id) => <SearchableSelect id={id} className="select" value={teacherId} onValueChange={setTeacherId} options={teacherOptions} clearable={false} />}
      </Field>
      <Field label={tx(B.supervisor)}>
        {(id) => <SearchableSelect id={id} className="select" value={supervisorId} onValueChange={setSupervisorId} options={supervisorOptions} placeholder={tx(B.clearSupervisor)} />}
      </Field>
    </Dialog>
  )
}
