import { useSearchParams } from 'react-router-dom'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { M, useCopy } from './copy'
import { useMoneyOutAccess, useMoneyOutOptions } from './hooks'
import { ExpensesList } from './ExpensesList'
import { RecurringTab } from './RecurringTab'
import './money-out.css'

type Tab = 'expenses' | 'ads' | 'recurring'

/**
 * Phase 4: money out -- expenses, ad spend and recurring expenses. Offered
 * only when GET /money-out/access says enabled (the navigation hides it
 * otherwise); the server decides every request again, and `canManage` (the
 * super admin) alone shows add, reverse and the Recurring tab. Nothing is
 * ever edited or deleted: a correction is a reversal.
 */
export function ExpensesPage({ embedded = false }: { embedded?: boolean }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const access = useMoneyOutAccess()
  const enabled = access.data?.enabled === true
  const canManage = access.data?.canManage === true
  const options = useMoneyOutOptions(enabled)
  // Embedded in الحسابات, whose own `tab` is taken: the view is `view`.
  const key = embedded ? 'view' : 'tab'
  const wanted = params.get(key)
  const tab: Tab = wanted === 'ads' ? 'ads' : wanted === 'recurring' && canManage ? 'recurring' : 'expenses'
  const choose = (next: Tab) => {
    const p = new URLSearchParams(params)
    if (next === 'expenses') p.delete(key)
    else p.set(key, next)
    setParams(p, { replace: true })
  }
  const tabs: Array<{ value: Tab; label: string }> = [
    { value: 'expenses', label: tx(M.expensesTab) },
    { value: 'ads', label: tx(M.adsTab) },
    ...(canManage ? [{ value: 'recurring' as const, label: tx(M.recurringTab) }] : []),
  ]
  const chips = <FilterChips<Tab> variant="tabs" label={tx(M.tabs)} value={tab} onChange={choose} options={tabs} />
  const body = (
    <>
      {embedded ? <div className="mo-subtabs">{chips}</div> : <PageHeader title={tx(M.title)} tabs={chips} />}
      {access.isLoading ? (
        <LoadingState />
      ) : !enabled ? (
        <p className="mo-note" role="status">
          {tx(M.unavailable)}
        </p>
      ) : tab === 'recurring' ? (
        <RecurringTab options={options.data} />
      ) : (
        <ExpensesList key={tab} ads={tab === 'ads'} canManage={canManage} options={options.data} />
      )}
    </>
  )
  // Embedded (inside الحسابات): the hub supplies the page frame and title.
  if (embedded) return <div className="mo-page">{body}</div>
  return (
    <div className="page mo-page">
      <div className="page__inner">{body}</div>
    </div>
  )
}
