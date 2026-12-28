import { Link, useLocation } from 'react-router-dom'
import { T, useCopy } from './copy'
import { useApplicantAccess, useApplicantOfTeacher } from './hooks'
import './teacher-applicants.css'

/** On a Teacher File: a way back to the application the teacher came from. Shown only to who may view applications, and only when one exists. */
export function ApplicationCard({ teacherId }: { teacherId: string }) {
  const tx = useCopy()
  const { pathname } = useLocation()
  const access = useApplicantAccess()
  const found = useApplicantOfTeacher(teacherId, access.data?.canView === true)
  if (!found.data) return null
  const base = pathname.startsWith('/admin') ? '/admin/teachers/applicants' : '/teachers/applicants'
  return (
    <section className="sheet tap-filecard" aria-label={tx(T.fileCardTitle)}>
      <div className="tap-filecard__text">
        <h3 className="tap-filecard__title">{tx(T.fileCardTitle)}</h3>
        <span className="rw-sub">{tx(T.fileCardBody)}</span>
      </div>
      <Link className="btn btn--sm" to={`${base}/${encodeURIComponent(found.data.id)}`}>
        {tx(T.fileCardOpen)}
      </Link>
    </section>
  )
}
