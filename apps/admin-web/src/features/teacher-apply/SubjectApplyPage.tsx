import { Navigate, useParams } from 'react-router-dom'
import { ApplyPage } from './ApplyPage'

const SUBJECTS = ['quran', 'arabic', 'math', 'english', 'science']

/** PD-98: /apply/subjects/<subject>. Keyed by the subject so moving between subjects never carries one's answers into another. */
export function SubjectApplyPage() {
  const { subject = '' } = useParams()
  if (!SUBJECTS.includes(subject)) return <Navigate to="/apply" replace />
  return <ApplyPage key={subject} subject={subject} />
}
