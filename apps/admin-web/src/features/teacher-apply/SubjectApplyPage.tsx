import { Navigate, useParams } from 'react-router-dom'
import { ApplyPage } from './ApplyPage'

/** PD-99: the ready links of Quran, Arabic and Islamic Studies: /apply/subjects/<subject>/arabs and /non-arabs. */
const AUDIENCE_OF_LINK: Record<string, 'arabs' | 'non_arabs'> = { arabs: 'arabs', 'non-arabs': 'non_arabs' }

/**
 * PD-98: /apply/subjects/<subject>. Keyed by the subject so moving between subjects never carries one's answers into another.
 * PD-99: the subjects are the organization's (staff can add some), so the server says whether one exists: an unknown one goes
 * to the general form. A second part (/arabs, /non-arabs) opens the same form with that answer already chosen.
 */
export function SubjectApplyPage() {
  const { subject = '', audience } = useParams()
  if (audience !== undefined && !(audience in AUDIENCE_OF_LINK)) return <Navigate to={`/apply/subjects/${encodeURIComponent(subject)}`} replace />
  return <ApplyPage key={`${subject}/${audience ?? ''}`} subject={subject} audience={audience ? AUDIENCE_OF_LINK[audience] : undefined} />
}
