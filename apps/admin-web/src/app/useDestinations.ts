import { useCallback, useMemo } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { useLessonAccess } from '@/features/teachers/hooks'
import { useInstalmentAccess } from '@/features/instalments/hooks'
import { useMaterialsAccess } from '@/features/materials/hooks'
import { useCertificateAccess } from '@/features/certificates/hooks'
import { useHiringAccess } from '@/features/hiring/hooks'
import { useTeacherRecordsAccess } from '@/features/teacher-records/hooks'
import { useMoneyInAccess } from '@/features/money-in/hooks'
import { useMoneyOutAccess } from '@/features/money-out/hooks'
import { usePayrollTabsAccess } from '@/features/payroll-tabs/hooks'
import { useMonthResultAccess } from '@/features/month-result/hooks'
import { useSupervisorMonthAccess } from '@/features/supervisor-month/hooks'
import { useAnnouncementAccess } from '@/features/announcements/hooks'
import { canOpenArea, holdsAny, isSuperAdmin } from '@/core/permissions/capabilities'
import { useText } from '@/features/admin/copy'
import { useAllowedSettingsSections } from '@/features/settings/hooks'
import { destinationsFor, type Destination, type NavEntry } from './navigation'

/** The destinations the signed-in account may open: the rail, the drawer, the top bar and search all read this. */
export function useDestinations(): Destination[] {
  const { staff } = useSession()
  // Only operators need the answer; the super admin reaches statistics as a section.
  const operator = staff !== null && !isSuperAdmin(staff.role)
  const access = useLessonAccess(operator)
  const billing = useInstalmentAccess(operator)
  const lessonManager = access.data?.lessonManager === true
  const billingReader = billing.data?.billingReader === true
  const sales = access.data?.sales === true
  const operations = access.data?.operations === true
  const calendar = access.data?.calendar === true
  const supervisionPage = access.data?.supervisionPage === true
  const teacherFiles = access.data?.teacherFiles === true
  // Educational materials: the library's managers, its authors and its reviewers (the super admin's entry is a section).
  const materialsAccess = useMaterialsAccess(operator)
  const materialsWorkspace = materialsAccess.data?.canOpen === true
  // PD-41: the Certificates page, for whoever holds a certificates key (the Designer included).
  const certificateAccess = useCertificateAccess(operator)
  const certificates = certificateAccess.data?.canOpen === true
  // PD-96: new staff (الموظفين الجدد), on GET /hiring-applications/access (the super admin, a department's manager, the meeting's holder).
  const hiringAccess = useHiringAccess()
  const hiring = hiringAccess.data?.canView === true
  // PD-57: the moderation queue, on GET /me's permission keys (the super admin holds all). It is the Reports tab of Attendance & complaints, so it also opens that page.
  const moderation = holdsAny(staff, ['moderation.view'])
  // PD-52: the teacher-records pages, on the server's basis-and-key answer.
  const recordsAccess = useTeacherRecordsAccess(operator)
  // Attendance & Complaints also carries the grants and testimonials tabs: offered to whoever holds either.
  const teacherAttendance = recordsAccess.data?.attendance.view === true || recordsAccess.data?.grants.view === true || moderation
  const teacherGrants = recordsAccess.data?.grants.view === true
  // Announcements: a supervisor is data, not a role, so the entry waits for GET /announcements/log/senders (200).
  const announcementAccess = useAnnouncementAccess(staff !== null && operator && canOpenArea(staff.role, 'announcements'))
  const announcements = announcementAccess.data !== undefined
  // Phase 3: Money in -- shown only when GET /money-in/access says enabled.
  const moneyInAccess = useMoneyInAccess(staff !== null)
  const moneyIn = moneyInAccess.data?.enabled === true
  // Phase 4: Expenses -- shown only when GET /money-out/access says enabled.
  const moneyOutAccess = useMoneyOutAccess(staff !== null)
  const moneyOut = moneyOutAccess.data?.enabled === true
  // Phase 5: Month result -- shown only when GET /month-result/access says enabled.
  const monthResultAccess = useMonthResultAccess(staff !== null)
  const monthResult = monthResultAccess.data?.enabled === true
  // PD-103: the supervisor month -- shown only when GET /supervisor-month/access says enabled.
  const supervisorMonthAccess = useSupervisorMonthAccess(staff !== null)
  const supervisorMonth = supervisorMonthAccess.data?.enabled === true
  // Payroll tabs -- the department tabs of Payroll, shown only when GET /payroll-tabs/access says enabled.
  const payrollTabsAccess = usePayrollTabsAccess(staff !== null)
  const payrollTabs = payrollTabsAccess.data?.enabled === true
  // Settings: the same answer the Settings page itself uses.
  const settings = useAllowedSettingsSections().sections.length > 0
  return useMemo(
    () =>
      staff
        ? destinationsFor(staff.role, { moderation, lessonManager, sales, operations, billingReader, materialsWorkspace, calendar, supervisionPage, teacherFiles, certificates, hiring, teacherAttendance, teacherGrants, announcements, moneyIn, moneyOut, monthResult, supervisorMonth, payrollTabs, settings })
        : [],
    [staff, moderation, lessonManager, sales, operations, billingReader, materialsWorkspace, calendar, supervisionPage, teacherFiles, certificates, hiring, teacherAttendance, teacherGrants, announcements, moneyIn, moneyOut, monthResult, payrollTabs, settings],
  )
}

export function useEntryLabel() {
  const { t } = useI18n()
  const tx = useText()
  return useCallback(
    (entry: NavEntry) => ('text' in entry.label ? tx(entry.label.text) : t(entry.label.message)),
    [t, tx],
  )
}
