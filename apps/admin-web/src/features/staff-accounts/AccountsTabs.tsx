import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useSession } from '@/core/auth/SessionProvider'
import { holdsAny } from '@/core/permissions/capabilities'
import { SA, useCopy, type Pair } from './copy'
import { useOpensTeacherFiles } from '@/features/teacher-files/hooks'
import { F } from '@/features/teacher-followup/copy'
import { TEACHER_PAY_PATH } from '@/features/teacher-followup/paths'
import './staff-accounts.css'

/**
 * PD-40 PR-5 (plan §8: "a new tab on the existing Accounts page"): the
 * Accounts area's tabs. Staff accounts and Roles are tabs of the page every
 * staff role already has at /accounts, so the navigation is unchanged; each
 * tab is offered only for the permission keys GET /me reports. UX only: every
 * request behind them is decided by the server.
 */
export const STAFF_ACCOUNT_KEYS = ['staff_accounts.view'] as const
export const ROLE_PAGE_KEYS = ['staff_accounts.view', 'access_roles.manage'] as const

interface AccountsTab {
  key: string
  path: string
  label: Pair
  keys: readonly string[] | null
  /** The tab is for the super admin and the Teachers department (the file's own gate). */
  teachers?: boolean
}

const TABS: AccountsTab[] = [
  { key: 'accounts', path: '/accounts', label: SA.tabAccounts, keys: null },
  { key: 'staff', path: '/accounts/staff', label: SA.tabStaff, keys: STAFF_ACCOUNT_KEYS },
  { key: 'roles', path: '/accounts/roles', label: SA.tabRoles, keys: ROLE_PAGE_KEYS },
  // The Teacher File's Pay tab, moved here: same readers as the file itself.
  { key: 'teacher-pay', path: TEACHER_PAY_PATH, label: F.tabTeacherPay, keys: null, teachers: true },
]

/**
 * Links, not buttons: every tab is a real URL. One tab needs no strip, so the
 * hook answers null and the masthead is drawn without a tab row.
 */
export function useAccountsTabs(): ReactNode | null {
  const tx = useCopy()
  const { staff } = useSession()
  const opensTeachers = useOpensTeacherFiles()
  const tabs = TABS.filter((t) => (t.teachers ? opensTeachers : t.keys === null || holdsAny(staff, t.keys)))
  if (tabs.length < 2) return null
  return (
    <nav className="sa-tabs" aria-label={tx(SA.tabsLabel)}>
      {tabs.map((tab) => (
        <NavLink
          key={tab.key}
          to={tab.path}
          end
          className={({ isActive }) => `sa-tab${isActive ? ' sa-tab--active' : ''}`}
        >
          {tx(tab.label)}
        </NavLink>
      ))}
    </nav>
  )
}

/** The same strip for a page that sets it outside a masthead. */
export function AccountsTabs() {
  return <>{useAccountsTabs()}</>
}
