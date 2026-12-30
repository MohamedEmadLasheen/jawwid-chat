import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { isoToAcademyWallClock } from '@/core/time/academyTime'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import type { CalendarLesson } from '@/features/schedule/api'
import { S, dayLabel, describeScheduleError, groupLabel, joinList, useScheduleText } from '@/features/schedule/copy'
import { lessonTime } from '@/features/schedule/Timeline'
import { G, PRICE_KIND_TEXT } from './copy'
import { useGroupLessonActions, useGroupLessonStudents, useTeacherOptions } from './hooks'
import { lessonGroupPath } from './paths'

/**
 * The details of a GROUP lesson on the schedule: when, the teacher, the students (from GET /lessons/:id/group) and
 * the group's own actions -- postpone for the whole group, or put a substitute teacher in (the responsible supervisor
 * and the managers; the server says so with `canManage`). The student-private actions (an apology, moving one
 * student's lesson, pausing) are never offered here: a group lesson is one lesson for all of them.
 */
export function GroupLessonPanel({
  lesson,
  teacherName,
  clash,
  uncovered,
  onClose,
}: {
  lesson: CalendarLesson
  teacherName: string | null
  clash: boolean
  uncovered: boolean
  onClose: () => void
}) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const students = useGroupLessonStudents(lesson.id)
  const actions = useGroupLessonActions(lesson.id)
  const [picking, setPicking] = useState(false)
  const [subId, setSubId] = useState('')
  const suggested = students.data?.suggestedSubstitute ?? null
  // The subject's fixed substitute comes first and preselected; any other teacher can still be chosen.
  const chosen = subId || suggested?.id || ''
  const teachers = useTeacherOptions()
  // `/calendar` sends the block flat (groupId, groupName, studentCount); `/me/calendar` nests it.
  const g = lesson.anonymous ? null : typeof lesson.group === 'object' && lesson.group
    ? lesson.group
    : lesson.groupId ? { id: lesson.groupId, name: lesson.groupName ?? '', studentCount: lesson.studentCount ?? 0 } : null
  const name = g?.name || (students.data?.group.name ?? tx(S.groupLesson))
  const count = students.data?.students.length ?? g?.studentCount ?? 0
  const title = groupLabel(name, count, locale)
  const may = students.data?.canManage === true && (lesson.anonymous || !lesson.outcome) && new Date(lesson.endsAt).getTime() > Date.now()
  const day = dayLabel(isoToAcademyWallClock(lesson.startsAt).date, locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const error = (actions.postpone.error ?? actions.substitute.error) as unknown
  const groupId = g?.id ?? students.data?.group.id

  return (
    <Dialog
      title={title}
      variant="sheet"
      onClose={onClose}
      footer={
        <>
          {may && <button type="button" className="btn btn--sm" disabled={actions.postpone.isPending} onClick={() => actions.postpone.mutate(undefined, { onSuccess: onClose })}>{tx(G.postpone)}</button>}
          {may && <button type="button" className="btn btn--sm" onClick={() => setPicking((v) => !v)}>{tx(G.substitute)}</button>}
          {groupId && <Link className="btn btn--sm btn--primary" to={lessonGroupPath(groupId)}>{tx(G.openGroup)}</Link>}
        </>
      }
    >
      {(clash || uncovered) && (
        <ul className="sc-details__notes">
          {uncovered && <li className="sc-note sc-note--urgent">{tx(S.needsSubstitute)}</li>}
          {clash && <li className="sc-note sc-note--urgent">{lesson.anonymous || !lesson.studentClash ? tx(S.clash) : tx(S.studentClash)}</li>}
        </ul>
      )}
      <dl className="sc-details">
        <div className="kv"><dt className="kv__k">{tx(S.when)}</dt><dd className="kv__v" dir="auto">{joinList([day, lessonTime(lesson, locale), tx(S.atCairo)], locale)}</dd></div>
        {teacherName && <div className="kv"><dt className="kv__k">{tx(S.teacher)}</dt><dd className="kv__v" dir="auto">{teacherName}</dd></div>}
        <div className="kv"><dt className="kv__k">{tx(S.fKind)}</dt><dd className="kv__v">{tx(S.groupLesson)}</dd></div>
      </dl>
      {picking && may && (
        <div className="sc-group__sub">
          <label className="field__label" htmlFor="gl-sub">{tx(G.substitutePick)}</label>
          <SearchableSelect
            id="gl-sub"
            className="select"
            value={chosen}
            placeholder={tx(G.choose)}
            options={(teachers.data?.teachers ?? []).filter((t) => t.isActive && t.id !== lesson.teacherId).map((t) => ({ value: t.id, label: t.name }))}
            onValueChange={setSubId}
          />
          {suggested && chosen === suggested.id && <span className="field__hint">{tx(G.substituteSuggested)}</span>}
          <button type="button" className="btn btn--sm btn--primary" disabled={!chosen || actions.substitute.isPending} onClick={() => actions.substitute.mutate({ teacherId: chosen }, { onSuccess: onClose })}>{tx(G.substituteConfirm)}</button>
        </div>
      )}
      {may && <p className="lg-hint">{tx(G.postponeHint)}</p>}
      {error != null && <p className="field__error" role="alert">{describeScheduleError(error, locale)}</p>}
      <section className="sc-group" aria-label={tx(G.lessonStudents)}>
        <h3 className="sc-group__title">{tx(G.lessonStudents)}</h3>
        {students.isLoading && <p className="lg-hint">{tx(G.loadingStudents)}</p>}
        {students.isError && <p className="lg-hint">{tx(G.studentsHidden)}</p>}
        {students.data && (
          <ul className="sc-group__list">
            {students.data.students.map((s) => (
              <li key={s.learnerId} className="sc-group__item">
                <span className="sc-group__name" dir="auto">{s.name}</span>
                <span className="sc-group__badges">
                  {s.present !== null && <Badge tone={s.present ? 'ok' : 'warn'}>{tx(s.present ? G.present : G.absent)}</Badge>}
                  {s.priceKind && s.priceKind !== 'normal' && <Badge tone="info">{tx(PRICE_KIND_TEXT[s.priceKind])}</Badge>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Dialog>
  )
}
