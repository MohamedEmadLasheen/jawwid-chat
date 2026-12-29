import { NavLink } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { holdsAny } from '@/core/permissions/capabilities'
import { showUnfinishedAdminPages } from '@/core/featureFlags'
import { BOARD_KEYS } from '@/features/teacher-boards/api'
import { useLessonAccess } from './hooks'
import { useApplicantAccess } from '@/features/teacher-applicants/hooks'
import { useHiringAccess } from '@/features/hiring/hooks'
import type { Pair } from './copy'

/**
 * The Teachers area: one nav entry (`teachers`, "Teachers"), one gate
 * (GET /lessons/access -> lessonManager, see TEACHERS_DEPARTMENT_AREAS), and
 * its pages as tabs. Each page renders <TeachersAreaTabs /> at its top.
 *
 * ADDING A TAB is appending to TEACHERS_TABS and registering its route(s) in
 * AppRoutes under the same `teachers` area -- nothing else. `segment` is
 * relative to the area's base ('' is the base itself, matched exactly); a tab
 * whose pages have sub-routes (`files/:teacherId`) stays selected on them.
 *
 * Coordination (2026-10-19, owner-approved plan): Statistics is PD-11 T5;
 * Needs action, Schedules and Students are the supervisors' daily operations
 * (PD-11 T1-T3); Teacher files, Certificates and Leave requests arrive with
 * PD-12 S1 (#48), appended after them in that order.
 */
export interface TeachersTab {
  key: string
  /** Relative to the area base: '' (the base), 'files', 'supervision', ... */
  segment: string
  label: Pair
  /** PD-40: offered only to an account holding one of these keys (the server still decides each read). */
  anyOf?: readonly string[]
}

export const TEACHERS_AREA_BASE = '/teachers'

export const TEACHERS_TABS: TeachersTab[] = [
  { key: 'statistics', segment: '', label: { en: 'Statistics', ar: 'الإحصائيات' } },
  { key: 'needs-action', segment: 'needs-action', label: { en: 'Needs action', ar: 'بحاجة إلى إجراء' } },
  { key: 'schedules', segment: 'schedules', label: { en: 'Schedules', ar: 'الجداول' } },
  { key: 'students', segment: 'students', label: { en: 'Students', ar: 'الطلاب' } },
  // PD-10 Teacher File and PD-12 S1's queues.
  { key: 'files', segment: 'files', label: { en: 'Teacher files', ar: 'ملفات المعلمين' } },
  // PD-26: leave, apologies and absences, lateness, rewards and complaints (was Leave requests + Discipline).
  { key: 'supervision', segment: 'supervision', label: { en: 'Supervision', ar: 'الإشراف' } },
  // PD-39: the teachers' boards, read only, for whoever may read them.
  { key: 'boards', segment: 'boards', label: { en: 'Boards', ar: 'السبورات' }, anyOf: BOARD_KEYS },
  // PD-92: new teachers' applications. Shown only when GET /teacher-applications/access says canView (never by role).
  { key: 'applicants', segment: 'applicants', label: { en: 'New teachers', ar: 'المعلمون الجدد' } },
  // PD-96: staff hiring (وظائف جَوِّد). Same rule: shown only when GET /hiring-applications/access says canView.
  { key: 'hiring', segment: 'hiring', label: { en: 'Jawwid jobs', ar: 'وظائف جَوِّد' } },
]

export function teachersTabPath(tab: TeachersTab, base: string = TEACHERS_AREA_BASE): string {
  return tab.segment ? `${base}/${tab.segment}` : base
}

/** The area's tab strip. Links, not buttons: every tab is a real URL. */
export function TeachersAreaTabs({ base = TEACHERS_AREA_BASE }: { base?: string }) {
  const { locale } = useI18n()
  const access = useLessonAccess()
  const { staff } = useSession()
  const applicants = useApplicantAccess()
  const hiring = useHiringAccess()
  if (TEACHERS_TABS.length < 2) return null // one page needs no tabs
  // PD-26 amendment: Operations is offered the Supervision page and nothing else of the
  // Teachers area. Until the server answers, the tabs stay as they were.
  const pageOnly = access.data !== undefined && access.data.lessonManager !== true && access.data.supervisionPage === true
  const held = TEACHERS_TABS.filter((t) => t.key !== 'applicants' && t.key !== 'hiring').filter((t) => (t.key !== 'boards' || showUnfinishedAdminPages()) && (!t.anyOf || holdsAny(staff, t.anyOf)))
  const tabs = pageOnly ? held.filter((t) => t.key === 'supervision') : held
  // Owner 2026-12-17: Operations and Sales (not the Teachers department) are offered the Teacher files tab and nothing else here.
  const filesOnly = access.data !== undefined && access.data.lessonManager !== true && access.data.teacherFiles === true
  const baseTabs = filesOnly ? held.filter((t) => t.key === 'files') : tabs
  // PD-92: the applicants tab follows the server's answer alone (Operations and Sales do not get it with Teacher files).
  const applicantTab = TEACHERS_TABS.find((t) => t.key === 'applicants')
  const hiringTab = TEACHERS_TABS.find((t) => t.key === 'hiring')
  const withApplicants = applicants.data?.canView === true && applicantTab ? [...baseTabs, applicantTab] : baseTabs
  const shown = hiring.data?.canView === true && hiringTab ? [...withApplicants, hiringTab] : withApplicants
  return (
    <nav
      className="ts-tabs"
      aria-label={locale === 'ar' ? 'المعلمون' : 'Teachers'}
      ref={(el) => el?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' })}
    >
      {shown.map((tab) => (
        <NavLink
          key={tab.key}
          to={teachersTabPath(tab, base)}
          end={tab.segment === ''}
          className={({ isActive }) => `ts-tab${isActive ? ' ts-tab--active' : ''}`}
        >
          {locale === 'ar' ? tab.label.ar : tab.label.en}
        </NavLink>
      ))}
    </nav>
  )
}
