import { NavLink } from 'react-router-dom'
import { F, useCopy } from '@/features/teacher-followup/copy'
import { PAYROLL_SETTINGS_PATH, TEACHER_PAY_PATH } from '@/features/teacher-followup/paths'
import { TAB_ORDER } from '@/features/payroll-tabs/api'
import { TAB_LABEL } from '@/features/payroll-tabs/copy'
import { usePayrollTabsAccess } from '@/features/payroll-tabs/hooks'
import { payrollTabPath } from '@/features/payroll-tabs/paths'
import { H } from '@/features/finance-hub/copy'
import { hubPath } from '@/features/finance-hub/paths'
import { useOpensTeacherFiles } from './hooks'
import '@/features/staff-accounts/staff-accounts.css'

/**
 * The tabs of Finance > Payroll: the department tabs the server confirms for this person (Sales, Operations, Teachers supervision,
 * Marketing, Other expenses), then Teacher pay and its settings. Links, not buttons: every tab is a URL. Without the department
 * tabs (feature off, or no department managed) it is exactly the old pair: Teacher pay, Settings.
 */
export function PayrollTabs() {
  const tx = useCopy()
  const opens = useOpensTeacherFiles()
  const access = usePayrollTabsAccess()
  const mine = new Set((access.data?.enabled ? access.data.tabs : []).map((t) => t.tab))
  // الحسابات (PD-82): where the payroll feature is on, the department tabs are the payslips of its المرتبات tab; this strip leads there.
  const hub = access.data?.enabled === true
  const dept = hub
    ? [{ key: 'hub', path: hubPath('payroll'), label: H.title }]
    : TAB_ORDER.filter((t) => mine.has(t)).map((t) => ({ key: t as string, path: payrollTabPath(t), label: TAB_LABEL[t] }))
  const teacher = opens || dept.length === 0
  const tabs = [
    ...dept,
    ...(teacher
      ? [
          { key: 'pay', path: TEACHER_PAY_PATH, label: F.tabTeacherPay },
          { key: 'settings', path: PAYROLL_SETTINGS_PATH, label: F.tabPayrollSettings },
        ]
      : []),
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
