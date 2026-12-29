import { useParams } from 'react-router-dom'
import { ApplyPage } from './ApplyPage'

/** PD-96: /apply/jobs/<slug>. Keyed by the slug so moving between jobs never carries one job's answers into another. */
export function JobApplyPage() {
  const { slug = '' } = useParams()
  return <ApplyPage key={slug} job={slug} />
}
