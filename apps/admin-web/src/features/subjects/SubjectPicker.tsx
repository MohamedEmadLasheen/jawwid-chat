import { useId } from 'react'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { B, courseName, useCopy } from './copy'
import { hasAddedSubjects, useSubjects } from './hooks'

/**
 * Which subject a new schedule slot or lesson belongs to. Shown only when the student has added subjects; for everyone else it
 * renders nothing and `subjectId` stays undefined, so the request is byte-identical to today's. Value '' = the primary subject.
 */
export function SubjectPicker({ learnerId, value, onChange }: { learnerId: string; value: string; onChange: (subjectId: string) => void }) {
  const tx = useCopy()
  const id = useId()
  const q = useSubjects(learnerId)
  if (!hasAddedSubjects(q.data)) return null
  const options = (q.data ?? []).map((s) => ({
    value: s.isPrimary ? '' : s.id,
    label: s.isPrimary && s.course ? tx(B.subjectPrimary, { course: s.course.name }) : courseName(s, tx(B.noCourse)),
  }))
  return (
    <div className="field" data-testid="subject-picker">
      <label className="field__label" htmlFor={id}>{tx(B.subjectPicker)}</label>
      <SearchableSelect id={id} className="select" value={value} onValueChange={onChange} options={options} clearable={false} />
    </div>
  )
}

/** The body fragment for a picker value: nothing for the primary subject. */
export const subjectBody = (subjectId: string): { subjectId?: string } => (subjectId ? { subjectId } : {})
