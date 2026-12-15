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
export function MoneyInPage() {
  const tx = useCopy()
  const [params, setParams] = useSearchParams()
  const access = useMoneyInAccess()
  const tab: Tab = params.get('tab') === 'breakdown' ? 'breakdown' : 'list'
  const choose = (next: Tab) => {
    const p = new URLSearchParams(params)
    if (next === 'list') p.delete('tab')
    else p.set('tab', next)
    setParams(p, { replace: true })
  }
  const canManage = access.data?.canManage === true
  return (
    <div className="page mi-page">
      <div className="page__inner">
        <PageHeader
          title={tx(M.title)}
          tabs={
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
          }
        />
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
      </div>
    </div>
  )
}
