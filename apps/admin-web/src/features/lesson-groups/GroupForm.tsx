import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Field } from '@/shared/components/Field'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { WEEKDAYS, describeScheduleError, useScheduleText } from '@/features/schedule/copy'
import type { CreateGroup, GroupDetail, GroupKind, GroupSlot, TrialMode } from './api'
import { G, KIND_TEXT, TRIAL_TEXT } from './copy'
import { useCreateGroup, useLearnerOptions, useSetSlots, useTeacherOptions, useUpdateGroup } from './hooks'
import { hhmmOf, minuteOf, sortSlots, toMinor } from './model'

const clampMinutes = (n: number) => Math.min(240, Math.max(15, n || 60))
const DEFAULT_SLOT: GroupSlot = { weekday: 6, startMinute: 17 * 60, durationMinutes: 60 }

/**
 * Create or edit a group or a course. One teacher, ONE responsible supervisor, an optional maximum, the price per
 * student, the weekly times and the trial. A course also has its dates and its number of lessons. The teacher's
 * hourly rate is NOT here: it is a separate panel on the group's page, for the people who may set it.
 */
export function GroupForm({ group, onClose, onSaved }: { group?: GroupDetail; onClose: () => void; onSaved: (g: GroupDetail) => void }) {
  const { locale } = useI18n()
  const tx = useScheduleText()
  const uid = useId()
  const editing = !!group
  const create = useCreateGroup()
  const update = useUpdateGroup(group?.id ?? '')
  const setTimes = useSetSlots(group?.id ?? '')
  const teachers = useTeacherOptions()
  const supervisors = useLearnerOptions()
  const [kind, setKind] = useState<GroupKind>(group?.kind ?? 'monthly')
  const [name, setName] = useState(group?.name ?? '')
  const [subject, setSubject] = useState(group?.subject ?? '')
  const [teacherId, setTeacherId] = useState(group?.teacher.id ?? '')
  const [supervisorId, setSupervisorId] = useState(group?.supervisor.id ?? '')
  const [max, setMax] = useState(group?.maxStudents != null ? String(group.maxStudents) : '')
  const [price, setPrice] = useState(group ? String(group.priceMinor / 100) : '')
  const [startsOn, setStartsOn] = useState(group?.startsOn ?? '')
  const [endsOn, setEndsOn] = useState(group?.endsOn ?? '')
  const [lessons, setLessons] = useState(group?.lessonsTotal != null ? String(group.lessonsTotal) : '')
  const [trial, setTrial] = useState<TrialMode>(group?.trialMode ?? 'none')
  const [slots, setSlots] = useState<GroupSlot[]>(group?.slots.length ? sortSlots(group.slots) : [DEFAULT_SLOT])
  const [tried, setTried] = useState(false)

  const priceMinor = toMinor(price)
  const maxN = max.trim() === '' ? null : Number(max)
  const problem =
    !name.trim() ? G.needName
    : !subject.trim() ? G.needSubject
    : !teacherId ? G.needTeacher
    : !supervisorId ? G.needSupervisor
    : priceMinor === null ? G.needPrice
    : kind === 'course' && (!startsOn || !endsOn || !(Number(lessons) >= 1)) ? G.needCourse
    : slots.length === 0 ? G.noTimes
    : null
  const pending = create.isPending || update.isPending || setTimes.isPending
  const error = (create.error ?? update.error ?? setTimes.error) as unknown

  const save = () => {
    setTried(true)
    if (problem || priceMinor === null) return
    const times = slots.map((s) => ({ ...s, durationMinutes: clampMinutes(s.durationMinutes) }))
    if (editing && group) {
      // The teacher and the weekly times go to their own routes; only what changed is sent.
      const sameTimes = JSON.stringify(sortSlots(times)) === JSON.stringify(sortSlots(group.slots))
      void (async () => {
        try {
          const saved = await update.mutateAsync({ name: name.trim(), maxStudents: maxN, priceMinor, supervisorId, trialMode: trial, ...(teacherId !== group.teacher.id ? { teacherId } : {}) })
          onSaved(sameTimes ? saved : await setTimes.mutateAsync(times))
        } catch {
          /* the error shows under the form */
        }
      })()
      return
    }
    const body: CreateGroup = {
      kind,
      name: name.trim(),
      subject: subject.trim(),
      teacherId,
      supervisorId,
      maxStudents: maxN,
      priceMinor,
      trialMode: trial,
      slots: times,
      ...(kind === 'course' ? { startsOn, endsOn, lessonsTotal: Number(lessons) } : {}),
    }
    create.mutate(body, { onSuccess: onSaved })
  }

  const setSlot = (i: number, patch: Partial<GroupSlot>) => setSlots((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const teacherOptions = (teachers.data?.teachers ?? []).filter((t) => t.isActive).map((t) => ({ value: t.id, label: t.name }))
  const supervisorOptions = (supervisors.data?.filters.supervisors ?? []).map((s) => ({ value: s.id, label: s.name }))
  const err = (p: { en: string; ar: string }, show: boolean) => (show && problem === p ? tx(p) : null)

  return (
    <Dialog
      title={editing ? tx(G.editGroup) : tx(G.newGroup)}
      variant="sheet"
      onClose={onClose}
      footer={
        <>
          <DialogCancelButton onClick={onClose} />
          <button type="button" className="btn btn--primary" onClick={save} disabled={pending}>
            {pending ? tx(G.saving) : editing ? tx(G.save) : tx(G.create)}
          </button>
        </>
      }
    >
      <div className="lg-form">
        <div className="field">
          <span className="field__label" id={`${uid}-kind`}>{tx(G.kind)}</span>
          <div className="switch lg-kind" role="group" aria-labelledby={`${uid}-kind`}>
            {(['monthly', 'course'] as const).map((k) => (
              <button key={k} type="button" className="sc-view" aria-pressed={kind === k} disabled={editing} onClick={() => setKind(k)}>
                {tx(KIND_TEXT[k])}
              </button>
            ))}
          </div>
        </div>
        <Field label={tx(G.name)} value={name} onChange={setName} error={err(G.needName, tried)} />
        <Field label={tx(G.subject)} value={subject} onChange={setSubject} error={err(G.needSubject, tried)} />
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-teacher`}>{tx(G.teacher)}</label>
          <SearchableSelect id={`${uid}-teacher`} className="select" value={teacherId} onValueChange={setTeacherId} options={teacherOptions} placeholder={tx(G.choose)} aria-invalid={tried && !teacherId} />
          {err(G.needTeacher, tried) && <span className="field__error">{tx(G.needTeacher)}</span>}
        </div>
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-sup`}>{tx(G.supervisor)}</label>
          <SearchableSelect id={`${uid}-sup`} className="select" value={supervisorId} onValueChange={setSupervisorId} options={supervisorOptions} placeholder={tx(G.choose)} aria-invalid={tried && !supervisorId} />
          <span className="field__hint">{tx(G.supervisorHint)}</span>
          {err(G.needSupervisor, tried) && <span className="field__error">{tx(G.needSupervisor)}</span>}
        </div>
        <Field label={kind === 'course' ? tx(G.priceCourse) : tx(G.priceMonthly)} value={price} type="number" onChange={setPrice} error={err(G.needPrice, tried)} />
        <Field label={tx(G.maxStudents)} value={max} type="number" onChange={setMax} />
        {kind === 'course' && !editing && (
          <>
            <Field label={tx(G.startsOn)} value={startsOn} type="date" onChange={setStartsOn} />
            <Field label={tx(G.endsOn)} value={endsOn} type="date" onChange={setEndsOn} />
            <Field label={tx(G.lessonsTotal)} value={lessons} type="number" onChange={setLessons} error={err(G.needCourse, tried)} />
          </>
        )}
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-trial`}>{tx(G.trial)}</label>
          <SearchableSelect
            id={`${uid}-trial`}
            className="select"
            value={trial}
            clearable={false}
            onValueChange={(v) => setTrial(v as TrialMode)}
            options={(['none', 'private', 'group'] as const).map((m) => ({ value: m, label: tx(TRIAL_TEXT[m]) }))}
          />
        </div>
        {(
          <fieldset className="lg-slots">
            <legend className="field__label">{tx(G.times)}</legend>
            {slots.map((s, i) => (
              <div key={i} className="lg-slot">
                <SearchableSelect
                  className="select"
                  aria-label={tx(G.weekday)}
                  value={String(s.weekday)}
                  clearable={false}
                  onValueChange={(v) => setSlot(i, { weekday: Number(v) })}
                  options={WEEKDAYS.map((d) => ({ value: String(d.iso), label: tx(d.label) }))}
                />
                <input
                  className="input"
                  type="time"
                  dir="ltr"
                  aria-label={tx(G.start)}
                  value={hhmmOf(s.startMinute)}
                  onChange={(e) => {
                    const m = minuteOf(e.target.value)
                    if (m !== null) setSlot(i, { startMinute: m })
                  }}
                />
                <input
                  className="input"
                  type="number"
                  min={15}
                  max={240}
                  step={5}
                  dir="ltr"
                  aria-label={tx(G.minutes)}
                  value={s.durationMinutes || ''}
                  onChange={(e) => setSlot(i, { durationMinutes: Number(e.target.value) || 0 })}
                  onBlur={() => setSlot(i, { durationMinutes: clampMinutes(s.durationMinutes) })}
                />
                <button type="button" className="btn btn--icon btn--ghost" aria-label={tx(G.removeTime)} onClick={() => setSlots((all) => all.filter((_, j) => j !== i))}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            {tried && slots.length === 0 && <span className="field__error">{tx(G.noTimes)}</span>}
            <button type="button" className="btn btn--sm" onClick={() => setSlots((all) => [...all, DEFAULT_SLOT])}>
              <Icon name="plus" size={14} />
              {tx(G.addTime)}
            </button>
          </fieldset>
        )}
        {error != null && <p className="field__error" role="alert">{describeScheduleError(error, locale)}</p>}
      </div>
    </Dialog>
  )
}
