import type { ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { M, useCopy } from './copy'
import { useMoneyInAccess } from './hooks'
import { useSupervisorMonthAccess } from '@/features/supervisor-month/hooks'
import { SupervisorMonthPage } from '@/features/supervisor-month/SupervisorMonthPage'
import { MoneyInList } from './MoneyInList'
import { BreakdownTab } from './BreakdownTab'
import './money-in.css'

type Tab = 'supervisors' | 'list' | 'breakdown'

/**
 * Phase 3: money that came in, by month, tagged Sales or Operations and shown
 * in USD; and the customer breakdown. Offered only when GET /money-in/access
 * says enabled (the navigation hides it otherwise); the server decides every
 * request again, and `canManage` (the super admin) alone shows retag, match
 * and the bands editor.
 */
export function MoneyInPage({ eyebrow, sections }: { eyebrow?: string; sections?: ReactNode }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const access = useMoneyInAccess()
  const svmAccess = useSupervisorMonthAccess()
  const key = 'tab'
  // PD-103: this tab (حصيلة المشرفات) holds three views, each on its own server answer: the supervisors (first), all payments, the customer breakdown.
  const hasMoney = access.data?.enabled === true
  const hasSupervisors = svmAccess.data?.enabled === true
  const views: Tab[] = [...(hasSupervisors ? (['supervisors'] as Tab[]) : []), ...(hasMoney ? (['list', 'breakdown'] as Tab[]) : [])]
  const asked = params.get(key)
  const tab: Tab = views.find((v) => v === asked) ?? views[0] ?? 'list'
  const choose = (next: Tab) => {
    // Each view keeps its own filters in the address: moving to another view leaves the month and supervisor behind.
    const p = new URLSearchParams(params)
    p.delete('month')
    p.delete('staff')
    if (next === views[0]) p.delete(key)
    else p.set(key, next)
    setParams(p, { replace: true })
  }
  const canManage = access.data?.canManage === true
  const label = (v: Tab) => tx(v === 'supervisors' ? M.supervisorsTab : v === 'list' ? M.listTab : M.breakdownTab)
  const chips =
    views.length > 1 ? (
      <FilterChips<Tab> variant="tabs" label={tx(M.tabs)} value={tab} onChange={choose} options={views.map((v) => ({ value: v, label: label(v) }))} />
    ) : undefined
  const loading = access.isLoading || svmAccess.isLoading
  const body = (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title={tx(M.title)}
        tabs={
          <>
            {sections}
            {chips}
          </>
        }
      />
      {loading ? (
        <LoadingState />
      ) : views.length === 0 ? (
        <p className="mi-note" role="status">
          {tx({ en: 'Supervisor month is not available to you.', ar: 'حصيلة المشرفات غير متاحة لك.' })}
        </p>
      ) : tab === 'supervisors' ? (
        <SupervisorMonthPage />
      ) : tab === 'list' ? (
        <MoneyInList canManage={canManage} />
      ) : (
        <BreakdownTab canManage={canManage} />
      )}
    </>
  )
  return (
    <div className="page mi-page">
      <div className="page__inner">{body}</div>
    </div>
  )
}
