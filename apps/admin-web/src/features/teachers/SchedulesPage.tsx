import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/shared/components/PageHeader'
import { EmptyState, QueryBoundary } from '@/shared/components/States'
import { TeachersAreaTabs } from './area'
import { O } from './opsCopy'
import { useRoster } from './opsHooks'
import { StudentScheduleDesk, useTx } from './StudentScheduleDesk'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import './teachers.css'

/**
 * The Teachers department's scheduling desk (PD-11 T2-T3): pick a teacher, then
 * work through each of their students
 * the regular lesson times (lessons are created from them four weeks ahead),
 * a one-off lesson, moving one lesson, a change of teacher, or a pause / stop.
 * PD-31: every time is picked from the free times the server offers (chips),
 * never typed. Every save is re-checked by the server -- a time another student
 * holds, a teacher already busy -- and its refusal is shown as it is.
 */
export function SchedulesPage() {
  const tx = useTx()
  const roster = useRoster()
  const [params, setParams] = useSearchParams()
  const teacherId = params.get('teacher')

  const teachers = roster.data?.teachers ?? []
  const teacher = teachers.find((t) => t.id === teacherId) ?? null
  const students = useMemo(
    () => (roster.data?.learners ?? []).filter((l) => l.teacherId === teacherId),
    [roster.data, teacherId],
  )

  const pickTeacher = (id: string) => {
    const next = new URLSearchParams(params)
    if (id) next.set('teacher', id)
    else next.delete('teacher')
    setParams(next)
  }

  return (
    <div className="page">
      <div className="page__inner">
        <PageHeader
          title={tx(O.schedulesTitle)}
          subtitle={tx(O.schedulesSubtitle)}
          actions={
            /* Whose desk this is: the one control everything below answers to. */
            <label className="ts-pick__field">
              <span className="sr-only">{tx(O.chooseTeacher)}</span>
              <SearchableSelect className="select" value={teacherId ?? ''} onValueChange={(v) => pickTeacher(v)} aria-label={tx(O.chooseTeacher)}>
                <option value="">{tx(O.pickTeacher)}</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </SearchableSelect>
            </label>
          }
          tabs={<TeachersAreaTabs />}
        />
        <QueryBoundary isLoading={roster.isLoading} error={roster.error} onRetry={() => void roster.refetch()}>
          {!teacher && (
            <div className="sheet">
              <EmptyState title={tx(O.pickTeacher)} hint={tx(O.pickTeacherFirst)} />
            </div>
          )}
          {teacher && (
            <div>
              <div>
                <StudentScheduleDesk students={students} />
              </div>
            </div>
          )}
        </QueryBoundary>
      </div>
    </div>
  )
}
