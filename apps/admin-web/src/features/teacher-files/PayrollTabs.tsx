import { NavLink } from 'react-router-dom'
import { F, useCopy } from '@/features/teacher-followup/copy'
import { PAYROLL_SETTINGS_PATH, TEACHER_PAY_PATH } from '@/features/teacher-followup/paths'
import '@/features/staff-accounts/staff-accounts.css'

/** The tabs of Finance > Payroll: Teacher pay first, then its settings. Links, not buttons: every tab is a URL. */
export function PayrollTabs() {
  const tx = useCopy()
  const tabs = [
    { key: 'pay', path: TEACHER_PAY_PATH, label: F.tabTeacherPay },
    { key: 'settings', path: PAYROLL_SETTINGS_PATH, label: F.tabPayrollSettings },
  ]
  return (
    <nav className="sa-tabs" aria-label={tx(F.payrollTabsLabel)}>
      {tabs.map((tab) => (
        <NavLink key={tab.key} to={tab.path} end className={({ isActive }) => `sa-tab${isActive ? ' sa-tab--active' : ''}`}>
          {tx(tab.label)}
        </NavLink>
      ))}
    </nav>
  )
}
