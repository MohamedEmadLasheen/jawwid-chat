import { useSearchParams } from 'react-router-dom'
import { FilterChips } from '@/shared/components/FilterChips'
import { PageHeader } from '@/shared/components/PageHeader'
import { LoadingState } from '@/shared/components/States'
import { M, useCopy } from './copy'
import { useMoneyInAccess } from './hooks'
import { MoneyInList } from './MoneyInList'
import { BreakdownTab } from './BreakdownTab'
import './money-in.css'

type Tab = 'list' | 'breakdown'

/**
 * Phase 3: money that came in, by month, tagged Sales or Operations and shown
 * in USD; and the customer breakdown. Offered only when GET /money-in/access
 * says enabled (the navigation hides it otherwise); the server decides every
 * request again, and `canManage` (the super admin) alone shows retag, match
 * and the bands editor.
 */
export function MoneyInPage({ embedded = false }: { embedded?: boolean }) {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const access = useMoneyInAccess()
  // Embedded in المدفوعات, whose own `tab` is taken: the view is `view`.
  const key = embedded ? 'view' : 'tab'
  const tab: Tab = params.get(key) === 'breakdown' ? 'breakdown' : 'list'
  const choose = (next: Tab) => {
    const p = new URLSearchParams(params)
    if (next === 'list') p.delete(key)
    else p.set(key, next)
    setParams(p, { replace: true })
  }
  const canManage = access.data?.canManage === true
  const chips = (
    <FilterChips<Tab>
      variant="tabs"
      label={tx(M.tabs)}
      value={tab}
      onChange={choose}
      options={[
        { value: 'list', label: tx(M.listTab) },
        { value: 'breakdown', label: tx(M.breakdownTab) },
      ]}
    />
  )
  const body = (
    <>
      {embedded ? <div className="mi-subtabs">{chips}</div> : <PageHeader title={tx(M.title)} tabs={chips} />}
      {access.isLoading ? (
        <LoadingState />
      ) : access.data?.enabled !== true ? (
        <p className="mi-note" role="status">
          {tx({ en: 'Money in is not available to you.', ar: 'الفلوس الداخلة غير متاحة لك.' })}
        </p>
      ) : tab === 'list' ? (
        <MoneyInList canManage={canManage} />
      ) : (
        <BreakdownTab canManage={canManage} />
      )}
    </>
  )
  // Embedded (inside المدفوعات): the page supplies the frame and the title.
  if (embedded) return <div className="mi-page">{body}</div>
  return (
    <div className="page mi-page">
      <div className="page__inner">{body}</div>
    </div>
  )
}
