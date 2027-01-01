import { ATTENDANCE_PATH, GRANTS_PATH } from '@/features/teacher-records/paths'
import { SALES_PIPELINE_PATH } from '@/features/sales-pipeline/paths'
import { LESSON_GROUPS_PATH } from '@/features/lesson-groups/paths'
import { isSuperAdmin, navAreas, type DepartmentAccess, type NavArea } from '@/core/permissions/capabilities'
import type { StaffRole } from '@/shared/types/domain'
import {
  ADMIN_GROUPS,
  ADMIN_SECTIONS,
  adminSectionPath,
  isUnfinishedAdminSection,
  type AdminSectionKey,
} from '@/features/admin/sections'
import type { Bilingual } from '@/features/admin/copy'
import { showUnfinishedAdminPages } from '@/core/featureFlags'
import type { IconName } from '@/shared/components/Icon'
import { SETTINGS_PATH } from '@/features/settings/sections'

/**
 * The primary navigation: a handful of destinations, each holding the routes
 * that belong to it. Every route a role may open has exactly one place here,
 * so shrinking the navigation never makes a page unreachable; and nothing a
 * role may not open is listed, so it never advertises a page that would only
 * answer "forbidden". (Listing is UX, not security: the server decides.)
 */

export type DestinationKey =
  | 'conversations'
  | 'dashboard'
  | 'people'
  | 'sales'
  | 'scheduling'
  | 'certificates'
  | 'hiring'
  | 'finance'
  | 'communication'
  | 'admin'
  | 'settings'

type OperatorArea = Exclude<NavArea, 'settings'>

export type EntryLabel = { text: Bilingual } | { message: `nav.${OperatorArea}` }

export interface NavEntry {
  /** The section or area key; unique within a role's navigation. */
  key: string
  path: string
  icon: IconName
  label: EntryLabel
  /** A placeholder page: it says so, and does nothing else. */
  inDevelopment: boolean
  /**
   * Another entry's path lies beneath this one's (`/trials` and
   * `/trials/new-students`): the link is current on its own page only.
   */
  exact?: boolean
  /** Current on this exact address only, in the whole app's sense too: `/teachers/files` is not this page (it is Teachers). */
  ownAddressOnly?: boolean
}

export interface NavEntryGroup {
  key: string
  /** A heading inside a destination; null when the destination needs none. */
  label: Bilingual | null
  entries: NavEntry[]
}

export interface Destination {
  key: DestinationKey
  icon: IconName
  label: Bilingual
  groups: NavEntryGroup[]
}

/**
 * The nine sections of the Admin Portal, in rail order (owner-approved
 * architecture). Each page has exactly one home; a destination with no page a
 * role may open is left out of that role's rail.
 */
const SETTINGS_LABEL: Bilingual = { en: 'Settings', ar: 'الإعدادات' }

export const DESTINATIONS: readonly { key: DestinationKey; icon: IconName; label: Bilingual }[] = [
  { key: 'conversations', icon: 'conversations', label: { en: 'Conversations', ar: 'المحادثات' } },
  // No rail item since Today absorbed the Dashboard, Tasks and Escalations: the shell's own Today link (the logo and its first row) is the way in.
  { key: 'dashboard', icon: 'home', label: { en: 'Today', ar: 'اليوم' } },
  { key: 'people', icon: 'people', label: { en: 'People & Organization', ar: 'الأشخاص والهيكل التنظيمي' } },
  { key: 'sales', icon: 'sales', label: { en: 'Sales', ar: 'المبيعات' } },
  // The lessons' place: the calendars, and the follow-up of lessons that
  // was its own Operations icon. Fewer icons on the folded rail, each easier to tell apart.
  { key: 'scheduling', icon: 'calendar', label: { en: 'Schedule & lessons', ar: 'الجدولة والحصص' } },
  // What the academy hands out: certificates and the educational materials (once two icons). The
  // Marketing designer's whole workspace is Certificates: alone, it is a direct link with its own name.
  { key: 'certificates', icon: 'certificates', label: { en: 'Certificates & materials', ar: 'الشهادات والمواد' } },
  { key: 'finance', icon: 'finance', label: { en: 'Finance', ar: 'المالية' } },
  { key: 'communication', icon: 'communication', label: { en: 'Communication', ar: 'التواصل' } },
  // Last, at the foot of the rail, apart from the everyday destinations.
  { key: 'admin', icon: 'admin', label: { en: 'Admin & Settings', ar: 'الإدارة والإعدادات' } },
  // The standalone Settings page (الإعدادات): the last item of the menu. Its sections are the person's own (features/settings).
  { key: 'settings', icon: 'settings', label: { en: 'Settings', ar: 'الإعدادات' } },
]

/**
 * Where each Admin Portal section lives. A Record, so a section added to the
 * registry does not compile until it has been given a place.
 *
 * The nine sections that have no backend yet (Quality, Academy operations,
 * Forms, Notifications, WhatsApp, Approvals, Integrations, Audit, Settings) are
 * marked "in development" wherever they sit, and the ones that are not
 * communication live under Admin & Settings, off the everyday rail.
 */
export const SECTION_DESTINATION: Record<AdminSectionKey, DestinationKey> = {
  conversations: 'conversations',
  dashboard: 'dashboard',
  tasks: 'dashboard',
  users: 'people',
  teams: 'people',
  teachers: 'people',
  parents: 'people',
  instalments: 'finance',
  payments: 'finance',
  stories: 'communication',
  calls: 'communication',
  notifications: 'communication',
  whatsapp: 'communication',
  quality: 'admin',
  academy: 'admin',
  forms: 'admin',
  approvals: 'admin',
  integrations: 'admin',
  audit: 'admin',
  settings: 'settings',
}

/** Operator areas. `settings` has no page, so it has no place (as before). */
export const AREA_DESTINATION: Record<NavArea, DestinationKey | null> = {
  chat: 'conversations',
  // Reports (البلاغات) are a tab of Attendance & complaints, not a rail entry; /moderation redirects there.
  moderation: null,
  dashboard: 'dashboard',
  tasks: 'dashboard',
  organization: 'people',
  teachers: 'people',
  parents: 'people',
  students: 'people',
  'teacher-profiles': 'people',
  accounts: 'people',
  'teacher-attendance': 'people',
  'teacher-grants': 'people',
  'money-in': 'finance',
  expenses: 'finance',
  'month-result': 'finance',
  'supervisor-month': 'finance',
  payroll: 'finance',
  'sales-pipeline': 'sales',
  'lesson-groups': 'scheduling',
  trials: 'sales',
  'new-students': 'sales',
  schedule: 'scheduling',
  // The two scheduling desks are the Students view of the Schedule now: pages of their own no more, no rail entry.
  'teacher-schedules': null,
  'student-schedules': null,
  // Needs action: no menu entry for any role (hidden 2026-12); its page and links still work.
  'needs-action': null,
  // Escalations are the Escalations tab of Tasks (PAGE_OF): a page, but no entry of its own in the rail.
  cases: null,
  certificates: 'certificates',
  hiring: 'people',
  materials: 'certificates',
  instalments: 'finance',
  payments: 'finance',
  calls: 'communication',
  stories: 'communication',
  announcements: 'communication',
  settings: null,
}

export const AREA_PATH: Record<OperatorArea, string> = {
  chat: '/chat',
  calls: '/calls',
  organization: '/organization',
  teachers: '/teachers',
  instalments: '/instalments',
  parents: '/parents',
  students: '/students',
  payments: '/payments',
  'sales-pipeline': SALES_PIPELINE_PATH,
  'lesson-groups': LESSON_GROUPS_PATH,
  trials: '/trials',
  'new-students': '/trials/new-students',
  'needs-action': '/teachers/needs-action',
  'teacher-schedules': '/teachers/schedules',
  'student-schedules': '/schedule/students',
  tasks: '/tasks',
  dashboard: '/dashboard',
  stories: '/stories',
  announcements: '/announcements',
  'teacher-profiles': '/teacher-profiles',
  accounts: '/accounts',
  materials: '/materials',
  schedule: '/schedule',
  cases: '/cases',
  certificates: '/certificates',
  hiring: '/hiring',
  moderation: '/moderation',
  'teacher-attendance': ATTENDANCE_PATH,
  'teacher-grants': GRANTS_PATH,
  'money-in': '/money-in',
  expenses: '/expenses',
  'month-result': '/month-result',
  'supervisor-month': '/supervisor-month',
  payroll: '/payroll',
}

const AREA_ICON: Record<OperatorArea, IconName> = {
  chat: 'conversations',
  calls: 'calls',
  organization: 'organization',
  teachers: 'teachers',
  instalments: 'instalments',
  parents: 'parents',
  students: 'students',
  payments: 'payments',
  'sales-pipeline': 'pipeline',
  'lesson-groups': 'users',
  trials: 'trials',
  'new-students': 'newStudents',
  'needs-action': 'needsAction',
  'teacher-schedules': 'teacherSchedules',
  'student-schedules': 'studentSchedules',
  tasks: 'tasks',
  dashboard: 'dashboard',
  stories: 'stories',
  announcements: 'notifications',
  'teacher-profiles': 'credentials',
  accounts: 'accounts',
  materials: 'materials',
  schedule: 'calendar',
  cases: 'tasks',
  certificates: 'certificates',
  hiring: 'accounts',
  moderation: 'moderation',
  'teacher-attendance': 'attendance',
  'teacher-grants': 'grants',
  'money-in': 'payments',
  expenses: 'payments',
  'month-result': 'payments',
  'supervisor-month': 'payments',
  payroll: 'payments',
}

/** The super admin's name for /chat, distinct from the read-only section's. */
export const ADMIN_CHAT_LABEL: Bilingual = { en: 'Chat', ar: 'الدردشة' }

/** PD-29: the educational materials library, a destination of its own. */
export const ADMIN_MATERIALS_LABEL: Bilingual = { en: 'Educational materials', ar: 'المواد التعليمية' }

/**
 * PD-82 part B: الحسابات, the one light finance page (payroll, expenses & ads, month result) at /finance. It replaces the separate Payroll,
 * Expenses and Month-result entries wherever the payroll feature is on for this person (GET /payroll-tabs/access); Money in is a tab of
 * Payments for whoever opens Payments, so parent payments are one place. "الحسابات" here is finance, never the login-accounts page (/accounts).
 */
/** One menu item for الأقساط، المدفوعات، الفلوس الداخلة (the three tabs of /payments). */
export const PARENT_MONEY_LABEL: Bilingual = { en: 'Parent payments', ar: 'مدفوعات أولياء الأمور' }
export const ADMIN_FINANCE_HUB_LABEL: Bilingual = { en: 'Accounting', ar: 'الحسابات' }
export const FINANCE_HUB_PATH = '/finance'
export const hubOn = (access: DepartmentAccess): boolean => access.payrollTabs === true

/** PD-38: the academy's calendar, first page of Scheduling. */
export const ADMIN_SCHEDULE_LABEL: Bilingual = { en: 'Academy calendar', ar: 'تقويم الأكاديمية' }

/** PD-11 T4 / PD-16: trial lessons, first page of Sales. */
export const ADMIN_TRIALS_LABEL: Bilingual = { en: 'Trial lessons', ar: 'الحصص التجريبية' }

/** PD-21: account administration, beside the read-only Users section. */
export const ADMIN_ACCOUNTS_LABEL: Bilingual = { en: 'Access & permissions', ar: 'الدخول والصلاحيات' }

/**
 * The pages the super admin holds beyond the Admin Portal's own sections: each
 * is an operator area (same path, same page) offered in the portal's rail. One
 * table, in the order they appear, so the placement of a page is one line and
 * the navigation, the routes and the tests cannot disagree about it.
 *
 * `into`: the first heading of the destination (every page here joins it), or
 * the Chat page, which leads its destination (PD-8: reply first, inspect second).
 */
interface AdminAreaEntry {
  area: OperatorArea
  /** Where the page is offered; the placement is the only thing that differs from the operator's. */
  destination: DestinationKey
  /** The super admin's own wording, where it differs from the operator's. */
  label?: Bilingual
  lead?: boolean
}

const ADMIN_AREA_ENTRIES: readonly AdminAreaEntry[] = [
  // PD-8: the super admin replies in the Chat workspace.
  { area: 'chat', destination: 'conversations', label: ADMIN_CHAT_LABEL, lead: true },
  // PD-21: Accounts, the page every staff role shares; Users stays read-only.
  { area: 'accounts', destination: 'people', label: ADMIN_ACCOUNTS_LABEL },
  // PD-60: the student directory, beside Parents.
  { area: 'students', destination: 'people' },
  // PD-38: the academy's schedule.
  { area: 'schedule', destination: 'scheduling', label: ADMIN_SCHEDULE_LABEL },
  // The two scheduling desks are the Students view of the Schedule now (their addresses redirect there).
  // PD-11 T4 / PD-16: trial lessons and new students: Sales' workspace.
  // PD-59: the Sales pipeline leads Sales' workspace: a lead comes before its trial.
  { area: 'sales-pipeline', destination: 'sales' },
  // PD-94: groups and courses, beside the schedule.
  { area: 'lesson-groups', destination: 'scheduling' },
  { area: 'trials', destination: 'sales', label: ADMIN_TRIALS_LABEL },
  { area: 'new-students', destination: 'sales' },
  // Teacher credential review is a tab of the teacher's file, and a "Needs review" filter of the Teachers list (no entry of its own).
  // Needs action has no menu entry (hidden 2026-12): its page stays reachable at /teachers/needs-action
  // from the dashboard tiles, the task links, the Teachers statistics and the Teachers tab.
  // PD-29: the Materials library.
  { area: 'materials', destination: 'certificates', label: ADMIN_MATERIALS_LABEL },
  // PD-41: the Certificates page and its types.
  { area: 'certificates', destination: 'certificates' },
  // PD-96: new staff (الموظفين الجدد), its own page under People; the server's word decides who is offered it.
  { area: 'hiring', destination: 'people' },
  // Money in is the third tab of the Payments item (الأقساط، المدفوعات، الفلوس الداخلة are one page): no entry of its own.
  // Phase 4: Expenses, on the server's word (GET /money-out/access).
  { area: 'expenses', destination: 'finance' },
  // Phase 5: Month result, on the server's word (GET /month-result/access).
  { area: 'month-result', destination: 'finance' },
  // PD-103: the supervisor month (حصيلة المشرفات), on the server's word (GET /supervisor-month/access).
  { area: 'supervisor-month', destination: 'finance' },
  // Teacher pay is finance, not login accounts: Payroll (المرتبات), first tab Teacher pay, then its settings.
  { area: 'payroll', destination: 'finance' },
]

const ADMIN_SUBGROUPS = {
  insight: { key: 'insight', label: { en: 'Reports & quality', ar: 'التقارير والجودة' } },
  system: { key: 'system', label: { en: 'System', ar: 'النظام' } },
} as const

function adminDestinations(access: DepartmentAccess = {}): Map<DestinationKey, NavEntryGroup[]> {
  const out = new Map<DestinationKey, NavEntryGroup[]>()
  // Sections keep their registry order; inside a destination that spans more
  // than one registry group (More), each group becomes a heading.
  for (const group of ADMIN_GROUPS) {
    // Users, folded into Accounts (its Directory tab); /admin/users redirects.
    // 'conversations' (the read-only All conversations page) is gone from the menu: Chat is the one conversations page.
    // Unfinished pages are hidden for everyone while the flag is off (core/featureFlags.ts).
    // Finance settings is added after the Finance pages, below.
    for (const section of ADMIN_SECTIONS.filter(
      (s) => s.group === group.key && s.key !== 'users' && s.key !== 'settings' && s.key !== 'conversations' && s.key !== 'instalments' && (showUnfinishedAdminPages() || !isUnfinishedAdminSection(s)),
    )) {
      const dest = SECTION_DESTINATION[section.key]
      const groups = out.get(dest) ?? []
      // One heading-less group per destination, except Admin & Settings, whose
      // reports and quality pages are kept apart from the system's own.
      const split = dest === 'admin' ? ADMIN_SUBGROUPS[group.key === 'administration' ? 'system' : 'insight'] : null
      const bucketKey = split?.key ?? dest
      let bucket = groups.find((g) => g.key === bucketKey)
      if (!bucket) {
        bucket = { key: bucketKey, label: split?.label ?? null, entries: [] }
        groups.push(bucket)
      }
      bucket.entries.push({
        key: section.key,
        path: adminSectionPath(section.key),
        icon: section.icon,
        label: { text: section.navLabel ?? section.label },
        inDevelopment: section.status === 'in_development',
      })
      out.set(dest, groups)
    }
  }
  for (const e of ADMIN_AREA_ENTRIES) {
    if (e.area === 'expenses' && (access.moneyOut !== true || hubOn(access))) continue
    if (e.area === 'month-result' && (access.monthResult !== true || hubOn(access))) continue
    if (e.area === 'supervisor-month' && access.supervisorMonth !== true) continue
    const hub = e.area === 'payroll' && hubOn(access)
    const entry: NavEntry = {
      key: e.area,
      path: hub ? FINANCE_HUB_PATH : AREA_PATH[e.area],
      icon: AREA_ICON[e.area],
      label: hub ? { text: ADMIN_FINANCE_HUB_LABEL } : e.label ? { text: e.label } : { message: `nav.${e.area}` },
      inDevelopment: false,
    }
    // A destination with no registry section of its own (Sales, Scheduling) starts here.
    if (!out.has(e.destination)) out.set(e.destination, [{ key: e.destination, label: null, entries: [] }])
    const first = out.get(e.destination)![0]!
    if (e.lead) first.entries.unshift(entry)
    else first.entries.push(entry)
  }
  // Settings (الإعدادات): its own item, last in the menu. The finance settings are its section now, not the last page of Finance.
  out.set('settings', [{ key: 'settings', label: null, entries: [{ key: 'settings', path: SETTINGS_PATH, icon: 'settings', label: { text: SETTINGS_LABEL }, inDevelopment: false }] }])
  // PD-52: the two teacher-records pages (the super admin's own paths).
  // Grants & testimonials are a tab of this page now (no entry of their own).
  for (const area of ['teacher-attendance'] as const) {
    out.get('people')?.[0]?.entries.push({
      key: area,
      path: `/admin${AREA_PATH[area]}`,
      icon: AREA_ICON[area],
      label: { message: `nav.${area}` as const },
      inDevelopment: false,
    })
  }
  organizePeople(out)
  // A destination with one group needs no heading.
  for (const groups of out.values()) {
    if (groups.length === 1) groups[0]!.label = null
  }
  return out
}

/**
 * People & Organization, grouped by what each page is about. The same four
 * headings for every role; a heading with no page the role may open is left
 * out, and a single remaining heading is dropped (the rail then shows the
 * pages alone).
 */
export const PEOPLE_GROUPS: readonly { key: string; label: Bilingual; members: readonly string[] }[] = [
  { key: 'accounts', label: { en: 'Staff & accounts', ar: 'الموظفون والحسابات' }, members: ['accounts', 'hiring'] },
  { key: 'teachers', label: { en: 'Teachers', ar: 'المعلمون' }, members: ['teachers', 'teacher-attendance'] },
  { key: 'families', label: { en: 'Families', ar: 'العائلات' }, members: ['parents', 'students'] },
  { key: 'organization', label: { en: 'Organization', ar: 'الهيكل التنظيمي' }, members: ['teams', 'organization'] },
]

/** Schedule & lessons: the calendars, then the follow-up of lessons (once the Operations icon). */
export const SCHEDULING_GROUPS: readonly { key: string; label: Bilingual; members: readonly string[] }[] = [
  { key: 'calendars', label: { en: 'Calendars', ar: 'التقاويم' }, members: ['schedule'] },
  { key: 'lessons', label: { en: 'Lesson follow-up', ar: 'متابعة الحصص' }, members: ['trials'] },
]

/** Certificates & materials: the certificates, then the library (once two icons). */
export const CONTENT_GROUPS: readonly { key: string; label: Bilingual; members: readonly string[] }[] = [
  { key: 'certificates', label: { en: 'Certificates', ar: 'الشهادات' }, members: ['certificates'] },
  { key: 'materials', label: { en: 'Educational materials', ar: 'المواد التعليمية' }, members: ['materials'] },
]

function organize(
  out: Map<DestinationKey, NavEntryGroup[]>,
  key: DestinationKey,
  plan: readonly { key: string; label: Bilingual; members: readonly string[] }[],
): void {
  const groups = out.get(key)
  if (!groups) return
  const entries = groups.flatMap((g) => g.entries)
  const bucketed: NavEntryGroup[] = plan.map((g) => ({ key: g.key, label: g.label, entries: [] }))
  for (const e of entries) {
    const i = plan.findIndex((g) => g.members.includes(e.key))
    // A page nobody placed lands in the last group rather than vanishing.
    bucketed[i === -1 ? bucketed.length - 1 : i]!.entries.push(e)
  }
  for (const [i, g] of bucketed.entries()) {
    const order = plan[i]!.members
    g.entries.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  }
  const kept = bucketed.filter((g) => g.entries.length > 0)
  if (kept.length === 1) kept[0]!.label = null
  out.set(key, kept)
}

function organizePeople(out: Map<DestinationKey, NavEntryGroup[]>): void {
  organize(out, 'people', PEOPLE_GROUPS)
  organize(out, 'scheduling', SCHEDULING_GROUPS)
  organize(out, 'certificates', CONTENT_GROUPS)
}

function operatorDestinations(role: StaffRole, access: DepartmentAccess): Map<DestinationKey, NavEntryGroup[]> {
  const out = new Map<DestinationKey, NavEntryGroup[]>()
  // navAreas, not visibleAreas: some areas wait for the server to confirm them.
  let areas = navAreas(role, access)
  if (hubOn(access)) {
    // الحسابات takes the place of Payroll, Expenses and Month result.
    const any = areas.some((a) => a === 'payroll' || a === 'expenses' || a === 'month-result')
    areas = areas.filter((a) => a !== 'expenses' && a !== 'month-result')
    if (any && !areas.includes('payroll')) areas = [...areas, 'payroll']
  }
  // Parent money is ONE item (الأقساط، المدفوعات، الفلوس الداخلة are its tabs): the Payments entry stands for the three. Someone who has only
  // Money in gets that entry in Money in's place; Instalments never has an entry of its own.
  areas = areas.flatMap((a) => (a === 'instalments' ? [] : a === 'money-in' ? (areas.includes('payments') ? [] : ['payments' as const]) : [a]))
  for (const area of areas) {
    // A Teachers-department account (the server confirms `lessonManager` only: neither `sales` nor
    // `operations`) keeps its Trial lessons page, but it is listed with the lessons: the Sales icon is
    // for Sales, Operations and the super admin.
    const dest = area === 'trials' && access.sales !== true && access.operations !== true ? 'scheduling' : AREA_DESTINATION[area]
    if (dest === null || area === 'settings') continue
    const groups = out.get(dest) ?? [{ key: dest, label: null, entries: [] }]
    groups[0]!.entries.push({
      key: area,
      // Operations and Sales open the Teachers area at its one tab for them, the Teacher files (owner 2026-12-17).
      path: area === 'payroll' && hubOn(access) ? FINANCE_HUB_PATH : area === 'teachers' && access.lessonManager !== true ? '/teachers/files' : AREA_PATH[area],
      icon: AREA_ICON[area],
      label: area === 'payroll' && hubOn(access) ? { text: ADMIN_FINANCE_HUB_LABEL } : area === 'payments' ? { text: PARENT_MONEY_LABEL } : { message: `nav.${area}` },
      inDevelopment: false,
    })
    out.set(dest, groups)
  }
  // Settings, for whoever the server lets change at least one section (Payment settings: the Operations manager).
  if (access.settings === true) {
    out.set('settings', [{ key: 'settings', label: null, entries: [{ key: 'settings', path: SETTINGS_PATH, icon: 'settings', label: { text: SETTINGS_LABEL }, inDevelopment: false }] }])
  }
  organizePeople(out)
  return out
}

/**
 * The destinations this role sees, in rail order; empty ones are left out.
 * `opts` is the server's answers to GET /lessons/access (PD-11 T4/T5) and
 * GET /instalments/access (PD-12 S3).
 */
export function destinationsFor(role: StaffRole, opts: DepartmentAccess = {}): Destination[] {
  const byKey = isSuperAdmin(role) ? adminDestinations(opts) : operatorDestinations(role, opts)
  // The Dashboard and Tasks are tabs of the Today page, which the shell links to itself: no rail item of their own.
  byKey.delete('dashboard')
  const all = [...byKey.values()].flatMap((gs) => gs.flatMap((g) => g.entries))
  for (const e of all) if (all.some((o) => o.path.startsWith(`${e.path}/`))) e.exact = true
  return DESTINATIONS.filter((d) => byKey.has(d.key)).map((d) => ({ ...d, groups: byKey.get(d.key)! }))
}

export function entriesOf(destination: Destination): NavEntry[] {
  return destination.groups.flatMap((g) => g.entries)
}

/**
 * A destination with a single page is that page: the rail links straight to
 * it, under the page's own name and icon, instead of opening a one-item menu.
 */
export function soleEntry(destination: Destination): NavEntry | null {
  const entries = entriesOf(destination)
  return entries.length === 1 ? entries[0]! : null
}

/** Pages reached from another page's tab strip rather than from the rail: the rail item they belong to. None now: Escalations are a tab of /today. */
const PAGE_OF: Readonly<Record<string, string>> = {}

/**
 * The entry the current page belongs to: the entry whose path it sits under most
 * closely, so `/teachers/needs-action` is Needs action and not Teachers. A super admin
 * reaches operator pages (`/teachers/files`, `/tasks`) under the names its own places
 * link to (`/admin/teachers`, `/admin/tasks`): the entry is the same.
 */
export function entryForPath(
  destinations: Destination[],
  pathname: string,
): { destination: DestinationKey; entry: string } | null {
  const host = Object.entries(PAGE_OF).find(([p]) => pathname === p || pathname.startsWith(`${p}/`))
  if (host) pathname = host[1]
  const closest = (path: string) => {
    let found: { destination: DestinationKey; entry: string } | null = null
    let length = -1
    for (const d of destinations) {
      for (const e of entriesOf(d)) {
        if ((path === e.path || (!e.ownAddressOnly && path.startsWith(`${e.path}/`))) && e.path.length > length) {
          found = { destination: d.key, entry: e.key }
          length = e.path.length
        }
      }
    }
    return found
  }
  return closest(pathname) ?? (pathname.startsWith('/admin/') ? null : closest(`/admin${pathname}`))
}

/** Which destination the current page belongs to, if any. */
export function destinationForPath(destinations: Destination[], pathname: string): DestinationKey | null {
  return entryForPath(destinations, pathname)?.destination ?? null
}
