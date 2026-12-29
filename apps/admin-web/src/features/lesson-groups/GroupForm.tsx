import { useId, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog, DialogCancelButton } from '@/shared/components/Dialog'
import { Field } from '@/shared/components/Field'
import { Icon } from '@/shared/components/Icon'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { WEEKDAYS, describeScheduleError, useScheduleText } from '@/features/schedule/copy'
import type { CreateGroup, GroupDetail, GroupKind, GroupSlot, TrialMode } from './api'
import { G, KIND_TEXT, TRIAL_TEXT } from './copy'
import { useAddSubject, useCreateGroup, useLearnerOptions, useRemoveSubject, useSetSlots, useTeacherOptions, useUpdateGroup, useUpdateSubject } from './hooks'
import { hhmmOf, minuteOf, sortSlots, toMinor } from './model'

const clampMinutes = (n: number) => Math.min(240, Math.max(15, n || 60))
const DEFAULT_SLOT: GroupSlot = { weekday: 6, startMinute: 17 * 60, durationMinutes: 60 }

/** An extra subject being written: `id` is null until it is saved. */
interface SubjectDraft { key: string; id: string | null; subject: string; teacherId: string; substituteId: string; slots: GroupSlot[] }
interface SupervisorDraft { key: string; staffId: string; note: string }
let draftKey = 0
const nextKey = () => `d${++draftKey}`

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
  const addSubject = useAddSubject(group?.id ?? '')
  const updateSubject = useUpdateSubject(group?.id ?? '')
  const removeSubject = useRemoveSubject(group?.id ?? '')
  const teachers = useTeacherOptions()
  const supervisors = useLearnerOptions()
  const [kind, setKind] = useState<GroupKind>(group?.kind ?? 'monthly')
  const [name, setName] = useState(group?.name ?? '')
  const [subject, setSubject] = useState(group?.subject ?? '')
  const [teacherId, setTeacherId] = useState(group?.teacher.id ?? '')
  const [substituteId, setSubstituteId] = useState(group?.subjects?.find((x) => x.primary)?.substitute?.id ?? '')
  const [supervisorId, setSupervisorId] = useState(group?.supervisor.id ?? '')
  const [max, setMax] = useState(group?.maxStudents != null ? String(group.maxStudents) : '')
  const [price, setPrice] = useState(group ? String(group.priceMinor / 100) : '')
  const [startsOn, setStartsOn] = useState(group?.startsOn ?? '')
  const [endsOn, setEndsOn] = useState(group?.endsOn ?? '')
  const [lessons, setLessons] = useState(group?.lessonsTotal != null ? String(group.lessonsTotal) : '')
  const [trial, setTrial] = useState<TrialMode>(group?.trialMode ?? 'none')
  const [slots, setSlots] = useState<GroupSlot[]>(group?.slots.length ? sortSlots(group.slots) : [DEFAULT_SLOT])
  const [tried, setTried] = useState(false)
  // Several supervisors: the first is the one above; the rest (and each one's written note) are here.
  const [primaryNote, setPrimaryNote] = useState(group?.supervisors?.[0]?.responsibility ?? '')
  const [extraSups, setExtraSups] = useState<SupervisorDraft[]>(() => (group?.supervisors ?? []).slice(1).map((s) => ({ key: nextKey(), staffId: s.staffId, note: s.responsibility ?? '' })))
  // Several subjects: the first is the one above; the rest are here, each with its own teacher and times.
  const [extraSubjects, setExtraSubjects] = useState<SubjectDraft[]>(() =>
    (group?.subjects ?? []).filter((x) => !x.primary).map((x) => ({ key: nextKey(), id: x.id, subject: x.subject, teacherId: x.teacher.id, substituteId: x.substitute?.id ?? '', slots: sortSlots(x.slots) })),
  )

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
    : (substituteId !== '' && substituteId === teacherId) || extraSubjects.some((x) => x.substituteId !== '' && x.substituteId === x.teacherId) ? G.substituteIsTeacher
    : extraSubjects.some((x) => !x.subject.trim() || !x.teacherId || x.slots.length === 0) ? G.needSubjectTeacher
    : extraSups.some((x) => !x.staffId) ? G.needSupervisor
    : new Set([supervisorId, ...extraSups.map((x) => x.staffId)]).size !== extraSups.length + 1 ? G.needSupervisorsDistinct
    : null
  const pending = create.isPending || update.isPending || setTimes.isPending || addSubject.isPending || updateSubject.isPending || removeSubject.isPending
  const error = (create.error ?? update.error ?? setTimes.error ?? addSubject.error ?? updateSubject.error ?? removeSubject.error) as unknown

  const save = () => {
    setTried(true)
    if (problem || priceMinor === null) return
    const times = slots.map((s) => ({ ...s, durationMinutes: clampMinutes(s.durationMinutes) }))
    if (editing && group) {
      // The teacher and the weekly times go to their own routes; only what changed is sent.
      const sameTimes = JSON.stringify(sortSlots(times)) === JSON.stringify(sortSlots(group.slots))
      // The supervisors are sent as a list only when there are several (or there were), so a one-supervisor group saves as before.
      const hadMany = (group.supervisors?.length ?? 1) > 1
      const supList = extraSups.length > 0 || hadMany ? { supervisors: [{ staffId: supervisorId, responsibility: primaryNote.trim() || null }, ...extraSups.map((x) => ({ staffId: x.staffId, responsibility: x.note.trim() || null }))] } : { supervisorId }
      void (async () => {
        try {
          let saved = await update.mutateAsync({ name: name.trim(), ...(subject.trim() !== group.subject ? { subject: subject.trim() } : {}), maxStudents: maxN, priceMinor, ...supList, trialMode: trial, ...(teacherId !== group.teacher.id ? { teacherId } : {}), ...(substituteId !== (group.subjects?.find((x) => x.primary)?.substitute?.id ?? '') ? { substituteTeacherId: substituteId || null } : {}) })
          if (!sameTimes) saved = await setTimes.mutateAsync(times)
          // Extra subjects: the ones taken out are removed, the new ones added, the changed ones updated (only what changed is sent).
          const before = (group.subjects ?? []).filter((x) => !x.primary)
          for (const old of before) if (!extraSubjects.some((x) => x.id === old.id)) saved = await removeSubject.mutateAsync(old.id as string)
          for (const x of extraSubjects) {
            const slotsOut = x.slots.map((t) => ({ ...t, durationMinutes: clampMinutes(t.durationMinutes) }))
            const old = before.find((b) => b.id === x.id)
            if (!old) saved = await addSubject.mutateAsync({ subject: x.subject.trim(), teacherId: x.teacherId, ...(x.substituteId ? { substituteTeacherId: x.substituteId } : {}), slots: slotsOut })
            else {
              const body = {
                ...(x.subject.trim() !== old.subject ? { subject: x.subject.trim() } : {}),
                ...(x.teacherId !== old.teacher.id ? { teacherId: x.teacherId } : {}),
                ...(x.substituteId !== (old.substitute?.id ?? '') ? { substituteTeacherId: x.substituteId || null } : {}),
                ...(JSON.stringify(sortSlots(slotsOut)) !== JSON.stringify(sortSlots(old.slots)) ? { slots: slotsOut } : {}),
              }
              if (Object.keys(body).length > 0) saved = await updateSubject.mutateAsync({ subjectId: x.id as string, body })
            }
          }
          onSaved(saved)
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
      ...(substituteId ? { substituteTeacherId: substituteId } : {}),
      ...(extraSups.length > 0 ? { supervisors: [{ staffId: supervisorId, responsibility: primaryNote.trim() || null }, ...extraSups.map((x) => ({ staffId: x.staffId, responsibility: x.note.trim() || null }))] } : {}),
      ...(extraSubjects.length > 0 ? { subjects: extraSubjects.map((x) => ({ subject: x.subject.trim(), teacherId: x.teacherId, ...(x.substituteId ? { substituteTeacherId: x.substituteId } : {}), slots: x.slots.map((t) => ({ ...t, durationMinutes: clampMinutes(t.durationMinutes) })) })) } : {}),
      maxStudents: maxN,
      priceMinor,
      trialMode: trial,
      slots: times,
      ...(kind === 'course' ? { startsOn, endsOn, lessonsTotal: Number(lessons) } : {}),
    }
    create.mutate(body, { onSuccess: onSaved })
  }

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
        <SubstituteSelect id={`${uid}-subst`} value={substituteId} onChange={setSubstituteId} options={teacherOptions.filter((o) => o.value !== teacherId)} />
        <div className="field">
          <label className="field__label" htmlFor={`${uid}-sup`}>{tx(G.supervisor)}</label>
          <SearchableSelect id={`${uid}-sup`} className="select" value={supervisorId} onValueChange={setSupervisorId} options={supervisorOptions} placeholder={tx(G.choose)} aria-invalid={tried && !supervisorId} />
          <span className="field__hint">{tx(G.supervisorHint)}</span>
          {err(G.needSupervisor, tried) && <span className="field__error">{tx(G.needSupervisor)}</span>}
        </div>
        {extraSups.length > 0 && <Field label={tx(G.responsibility)} value={primaryNote} onChange={setPrimaryNote} />}
        {extraSups.map((x, i) => (
          <div key={x.key} className="lg-extra" data-testid="lg-extra-supervisor">
            <div className="field">
              <label className="field__label" htmlFor={`${uid}-sup-${x.key}`}>{tx(G.supervisorN, { n: i + 2 })}</label>
              <SearchableSelect id={`${uid}-sup-${x.key}`} className="select" value={x.staffId} onValueChange={(v) => setExtraSups((all) => all.map((y) => (y.key === x.key ? { ...y, staffId: v } : y)))} options={supervisorOptions} placeholder={tx(G.choose)} aria-invalid={tried && !x.staffId} />
            </div>
            <Field label={tx(G.responsibility)} value={x.note} onChange={(v) => setExtraSups((all) => all.map((y) => (y.key === x.key ? { ...y, note: v } : y)))} />
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setExtraSups((all) => all.filter((y) => y.key !== x.key))}>
              <Icon name="close" size={14} />
              {tx(G.removeSupervisor)}
            </button>
          </div>
        ))}
        <div className="field">
          <button type="button" className="btn btn--sm" onClick={() => setExtraSups((all) => [...all, { key: nextKey(), staffId: '', note: '' }])}>
            <Icon name="plus" size={14} />
            {tx(G.addSupervisor)}
          </button>
          {extraSups.length > 0 && <span className="field__hint">{tx(G.responsibilityHint)}</span>}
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
        <SlotRows slots={slots} onChange={setSlots} tried={tried} label={extraSubjects.length > 0 ? `${tx(G.times)} — ${subject.trim() || tx(G.firstSubject)}` : tx(G.times)} />
        {extraSubjects.map((x, n) => (
          <div key={x.key} className="lg-extra" data-testid="lg-extra-subject">
            <h3 className="field__label">{tx(G.extraSubject, { n: n + 2 })}</h3>
            <Field label={tx(G.subject)} value={x.subject} onChange={(v) => setExtraSubjects((all) => all.map((y) => (y.key === x.key ? { ...y, subject: v } : y)))} />
            <div className="field">
              <label className="field__label" htmlFor={`${uid}-t-${x.key}`}>{tx(G.teacher)}</label>
              <SearchableSelect id={`${uid}-t-${x.key}`} className="select" value={x.teacherId} onValueChange={(v) => setExtraSubjects((all) => all.map((y) => (y.key === x.key ? { ...y, teacherId: v } : y)))} options={teacherOptions} placeholder={tx(G.choose)} aria-invalid={tried && !x.teacherId} />
            </div>
            <SubstituteSelect id={`${uid}-subst-${x.key}`} value={x.substituteId} onChange={(v) => setExtraSubjects((all) => all.map((y) => (y.key === x.key ? { ...y, substituteId: v } : y)))} options={teacherOptions.filter((o) => o.value !== x.teacherId)} />
            <SlotRows slots={x.slots} onChange={(next) => setExtraSubjects((all) => all.map((y) => (y.key === x.key ? { ...y, slots: next } : y)))} tried={tried} label={`${tx(G.times)} — ${x.subject.trim() || tx(G.extraSubject, { n: n + 2 })}`} />
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setExtraSubjects((all) => all.filter((y) => y.key !== x.key))}>
              <Icon name="close" size={14} />
              {tx(G.removeSubject)}
            </button>
          </div>
        ))}
        <div className="field">
          <button type="button" className="btn btn--sm" onClick={() => setExtraSubjects((all) => [...all, { key: nextKey(), id: null, subject: '', teacherId: '', substituteId: '', slots: [DEFAULT_SLOT] }])}>
            <Icon name="plus" size={14} />
            {tx(G.addSubject)}
          </button>
          {extraSubjects.length > 0 && <span className="field__hint">{tx(G.subjectsHint)}</span>}
          {tried && problem === G.needSubjectTeacher && <span className="field__error">{tx(G.needSubjectTeacher)}</span>}
          {tried && problem === G.needSupervisorsDistinct && <span className="field__error">{tx(G.needSupervisorsDistinct)}</span>}
        </div>
        {error != null && <p className="field__error" role="alert">{describeScheduleError(error, locale)}</p>}
      </div>
    </Dialog>
  )
}

/** The weekly times of one subject: day, start, minutes; add and remove. */
function SlotRows({ slots, onChange, tried, label }: { slots: GroupSlot[]; onChange: (next: GroupSlot[]) => void; tried: boolean; label: string }) {
  const tx = useScheduleText()
  const setSlot = (i: number, patch: Partial<GroupSlot>) => onChange(slots.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  return (
    <fieldset className="lg-slots">
      <legend className="field__label">{label}</legend>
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
          <button type="button" className="btn btn--icon btn--ghost" aria-label={tx(G.removeTime)} onClick={() => onChange(slots.filter((_, j) => j !== i))}>
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
      {tried && slots.length === 0 && <span className="field__error">{tx(G.noTimes)}</span>}
      <button type="button" className="btn btn--sm" onClick={() => onChange([...slots, DEFAULT_SLOT])}>
        <Icon name="plus" size={14} />
        {tx(G.addTime)}
      </button>
    </fieldset>
  )
}

/** The optional fixed substitute of a subject. An empty choice means none (and changes nothing for existing groups). */
function SubstituteSelect({ id, value, onChange, options }: { id: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) {
  const tx = useScheduleText()
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{tx(G.fixedSubstitute)}</label>
      <SearchableSelect id={id} className="select" value={value} onValueChange={onChange} options={options} placeholder={tx(G.noSubstitute)} />
      <span className="field__hint">{tx(G.fixedSubstituteHint)}</span>
    </div>
  )
}
