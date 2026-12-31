import { useId } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { WEEKDAY } from '@/features/trials/copy'
import { CourseSelect } from './CourseSelect'
import { RS, clashText, useRs } from './copy'
import { MAX_SUBJECTS, emptySubject, findClash, type SubjectDraft } from './model'
import './subjects-editor.css'

export interface SubjectTeacher {
  id: string
  name: string
  /** A warning shown in the option (a teacher whose set-up is not finished); never blocks. */
  note?: string
}

/**
 * PD-97 (registration): "إضافة مادة" under the first subject. Each added subject has its own teacher, lesson times and (when the
 * form has prices) package price and size. With no added subject the form looks and works exactly as before.
 * The same block serves Sales' subscription form (`priced`) and the family entered by hand.
 */
export function SubjectsEditor({
  subjects,
  onChange,
  teachers,
  supervisors,
  defaultTeacherId = '',
  priced,
  errors,
  primary,
  idPrefix,
}: {
  subjects: SubjectDraft[]
  onChange: (next: SubjectDraft[]) => void
  teachers: SubjectTeacher[]
  /** When given, each subject can name its own supervisor ('' = the student's own, the default). */
  supervisors?: Array<{ id: string; name: string }>
  /** The first subject's teacher: a new subject starts with it (change it to another teacher). */
  defaultTeacherId?: string
  priced: boolean
  errors: Set<string>
  /** The first subject, for the clash check against its times. */
  primary: { course: string; schedule: Array<{ weekday: string; time: string }> }
  idPrefix: string
}) {
  const { locale } = useI18n()
  const t = useRs()
  const uid = useId()
  const set = (k: number, patch: Partial<SubjectDraft>) => onChange(subjects.map((s, i) => (i === k ? { ...s, ...patch } : s)))
  const clash = subjects.length > 0 ? findClash(primary, subjects) : null
  const bad = (key: string) => errors.has(`${idPrefix}.${key}`)
  return (
    <div className="rs" role="group" aria-label={t(RS.subject)}>
      {subjects.map((s, k) => (
        <div className="rs__subject" key={k} role="group" aria-label={`${t(RS.subject)} ${k + 2}`}>
          <div className="rs__head">
            <span className="rs__title">{t(RS.subject)} {k + 2}</span>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => onChange(subjects.filter((_, i) => i !== k))}>
              {t(RS.removeSubject)}
            </button>
          </div>
          <div className="rs__row">
            <div className="field">
              <label className="field__label" htmlFor={`${uid}-${k}-course`}>{t(RS.subjectName)}</label>
              <CourseSelect id={`${uid}-${k}-course`} value={s.course} invalid={bad(`x${k}.course`)} onValueChange={(v) => set(k, { course: v })} />
              {bad(`x${k}.course`) && <span className="field__error">{t(RS.required)}</span>}
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${uid}-${k}-teacher`}>{t(RS.teacher)}</label>
              <SearchableSelect id={`${uid}-${k}-teacher`} className="select" value={s.teacherId} aria-invalid={bad(`x${k}.teacherId`)} onValueChange={(v) => set(k, { teacherId: v })}>
                <option value="">—</option>
                {teachers.map((x) => (
                  <option key={x.id} value={x.id}>{x.note ? `${x.name} — ${x.note}` : x.name}</option>
                ))}
              </SearchableSelect>
              {bad(`x${k}.teacherId`) && <span className="field__error">{t(RS.required)}</span>}
            </div>
          </div>
          {supervisors && (
            <div className="rs__row">
              <div className="field">
                <label className="field__label" htmlFor={`${uid}-${k}-supervisor`}>{t(RS.supervisor)}</label>
                <SearchableSelect id={`${uid}-${k}-supervisor`} className="select" value={s.supervisorId} onValueChange={(v) => set(k, { supervisorId: v })}>
                  <option value="">{t(RS.sameSupervisor)}</option>
                  {supervisors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </SearchableSelect>
              </div>
            </div>
          )}
          <div className="rs__row">
            <div className="field">
              <label className="field__label" htmlFor={`${uid}-${k}-lessons`}>{t(RS.lessons)}</label>
              <input id={`${uid}-${k}-lessons`} className="input" type="number" inputMode="numeric" dir="ltr" value={s.lessons} aria-invalid={bad(`x${k}.lessons`)} onChange={(e) => set(k, { lessons: e.target.value })} />
            </div>
            {priced && (
              <div className="field">
                <label className="field__label" htmlFor={`${uid}-${k}-price`}>{t(RS.packagePrice)}</label>
                <input id={`${uid}-${k}-price`} className="input" type="number" inputMode="decimal" dir="ltr" value={s.packagePrice} aria-invalid={bad(`x${k}.packagePrice`)} onChange={(e) => set(k, { packagePrice: e.target.value })} />
                {bad(`x${k}.packagePrice`) && <span className="field__error">{t(RS.required)}</span>}
              </div>
            )}
          </div>
          <div className="rs__times" role="group" aria-label={t(RS.schedule)}>
            <span className="field__label">{t(RS.schedule)}</span>
            {s.schedule.map((x, j) => (
              <div className="rs__slot" key={j}>
                <SearchableSelect
                  className="select"
                  aria-label={t(RS.weekday)}
                  value={x.weekday}
                  aria-invalid={bad(`x${k}.t${j}`)}
                  onValueChange={(v) => set(k, { schedule: s.schedule.map((y, i) => (i === j ? { ...y, weekday: v } : y)) })}
                >
                  <option value="">{t(RS.weekday)}</option>
                  {[6, 7, 1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>{locale === 'ar' ? WEEKDAY[d]!.ar : WEEKDAY[d]!.en}</option>
                  ))}
                </SearchableSelect>
                <input
                  className="input"
                  type="time"
                  step={300}
                  dir="ltr"
                  aria-label={t(RS.time)}
                  value={x.time}
                  aria-invalid={bad(`x${k}.t${j}`)}
                  onChange={(e) => set(k, { schedule: s.schedule.map((y, i) => (i === j ? { ...y, time: e.target.value } : y)) })}
                />
                {s.schedule.length > 1 && (
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => set(k, { schedule: s.schedule.filter((_, i) => i !== j) })}>{t(RS.removeTime)}</button>
                )}
              </div>
            ))}
            {s.schedule.length < 14 && (
              <button type="button" className="btn btn--sm" onClick={() => set(k, { schedule: [...s.schedule, { weekday: '', time: s.schedule.at(-1)?.time ?? '' }] })}>{t(RS.addTime)}</button>
            )}
            {bad(`x${k}.schedule`) && <span className="field__error">{t(RS.required)}</span>}
          </div>
        </div>
      ))}
      {clash && <p className="banner banner--danger" role="alert">{clashText(clash, locale)}</p>}
      {subjects.length > 0 && <p className="field__hint">{t(RS.hint)}</p>}
      {subjects.length < MAX_SUBJECTS && (
        <button type="button" className="btn btn--sm rs__add" onClick={() => onChange([...subjects, emptySubject(defaultTeacherId)])}>
          {t(RS.addSubject)}
        </button>
      )}
    </div>
  )
}
