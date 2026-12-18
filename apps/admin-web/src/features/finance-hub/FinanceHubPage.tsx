import { useSearchParams } from 'react-router-dom'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { useMoneyOutAccess } from '@/features/money-out/hooks'
import { ExpensesPage } from '@/features/money-out/ExpensesPage'
import { MonthResultPage } from '@/features/month-result/MonthResultPage'
import { useMonthResultAccess } from '@/features/month-result/hooks'
import { usePayrollEngineAccess } from '@/features/payroll-engine/hooks'
import { H, useCopy } from './copy'
import type { HubTab } from './paths'
import { PayrollTab } from './PayrollTab'
import './finance-hub.css'

/**
 * الحسابات: one light page, three tabs. المرتبات (every department's payslips), المصاريف والإعلانات, نتيجة الشهر. A tab is offered only
 * when its own access says so; the server decides every request again. The tab is in the address (`?tab=`).
 * Parent payments are not here: they are one place of their own, the Payments page (its Money-in tab included).
 */
export function FinanceHubPage() {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const payroll = usePayrollEngineAccess()
  const out = useMoneyOutAccess()
  const result = useMonthResultAccess()
  const loading = payroll.isLoading || out.isLoading || result.isLoading
  const has = {
    payroll: payroll.data?.enabled === true && payroll.data.departments.length > 0,
    expenses: out.data?.enabled === true,
    result: result.data?.enabled === true,
  }
  const tabs: Array<{ value: HubTab; label: string }> = [
    ...(has.payroll ? [{ value: 'payroll' as const, label: tx(H.payrollTab) }] : []),
    ...(has.expenses ? [{ value: 'expenses' as const, label: tx(H.expensesTab) }] : []),
    ...(has.result ? [{ value: 'result' as const, label: tx(H.resultTab) }] : []),
  ]
  const asked = params.get('tab') as HubTab | null
  const tab = tabs.find((t) => t.value === asked)?.value ?? tabs[0]?.value
  const choose = (next: HubTab) => {
    const p = new URLSearchParams()
    p.set('tab', next)
    setParams(p, { replace: true })
  }
  return (
    <div className="page fh-page">
      <div className="page__inner">
        <PageHeader
          title={tx(H.title)}
          tabs={tabs.length > 1 ? <FilterChips<HubTab> variant="tabs" label={tx(H.tabs)} value={tab!} onChange={choose} options={tabs} /> : undefined}
        />
        {loading ? (
          <LoadingState />
        ) : !tab ? (
          <p className="fh-note" role="status">{tx(H.unavailable)}</p>
        ) : tab === 'payroll' ? (
          <PayrollTab access={payroll.data!} />
        ) : tab === 'expenses' ? (
          <ExpensesPage embedded />
        ) : (
          <MonthResultPage embedded />
        )}
      </div>
    </div>
  )
}
