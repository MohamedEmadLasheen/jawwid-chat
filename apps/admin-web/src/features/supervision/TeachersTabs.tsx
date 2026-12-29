import { NavLink } from 'react-router-dom'
import { TeachersAreaTabs } from '@/features/teachers/area'
import { useSession } from '@/core/auth/SessionProvider'
import { holdsAny } from '@/core/permissions/capabilities'
import { showUnfinishedAdminPages } from '@/core/featureFlags'
import { BOARD_KEYS } from '@/features/teacher-boards/api'
import { S, useCopy } from './copy'
import { useApplicantAccess } from '@/features/teacher-applicants/hooks'
import { useHiringAccess } from '@/features/hiring/hooks'
import { T as AP, useCopy as useApCopy } from '@/features/teacher-applicants/copy'
import './supervision.css'

/**
 * The tab strip for a page of the Teachers department's work.
 *
 * Operators are in the Teachers area (/teachers): its one tab registry
 * (features/teachers/area.tsx, PD-11 T5) carries Statistics, Teacher files
 * and Supervision; certificates have their own page since PD-41. The super admin reaches the same pages from
 * Admin > Teachers (/admin/teachers), where Statistics lives under Admin >
 * Reports instead -- so that home shows its own three tabs.
 */
export function TeachersTabs({ basePath }: { basePath: string }) {
  const tx = useCopy()
  const { staff } = useSession()
  const apx = useApCopy()
  const applicants = useApplicantAccess()
  const hiring = useHiringAccess()
  if (!basePath.startsWith('/admin')) return <TeachersAreaTabs />
  const tabs = [
    { to: basePath, label: tx(S.tabTeachers), end: true },
    // Statistics is the operators' Teachers page (the same one): a tab here, not a rail entry of its own.
    { to: '/teachers', label: tx(S.tabStatistics), end: true },
    { to: `${basePath}/supervision`, label: tx(S.tabSupervision), end: false },
    // PD-39: the teachers' boards, read only.
    ...(showUnfinishedAdminPages() && holdsAny(staff, BOARD_KEYS) ? [{ to: `${basePath}/boards`, label: tx(S.tabBoards), end: false }] : []),
    // PD-92: new teachers' applications, offered by the server's answer.
    ...(applicants.data?.canView === true ? [{ to: `${basePath}/applicants`, label: apx(AP.tab), end: false }] : []),
    // PD-96: staff hiring, offered by the server's answer.
    ...(hiring.data?.canView === true ? [{ to: `${basePath}/hiring`, label: 'وظائف جَوِّد', end: false }] : []),
  ]
  return (
    <nav className="sv-tabs" aria-label={tx(S.sections)}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className="sv-tab">
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}

/** Where a teacher's file is, from a page in either home. */
export function teacherFilePath(basePath: string, teacherId: string): string {
  const id = encodeURIComponent(teacherId)
  return basePath.startsWith('/admin') ? `${basePath}/${id}` : `${basePath}/files/${id}`
}
