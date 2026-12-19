import type { ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useI18n } from '@/core/i18n/I18nProvider'
import { FilterChips } from '@/shared/components/FilterChips'
import { LoadingState } from '@/shared/components/States'
import { InstalmentsPage } from '@/features/instalments/InstalmentsPage'
import { PaymentsPage } from '@/features/payments/PaymentsPage'
import { MoneyInPage } from '@/features/money-in/MoneyInPage'
import { PM } from './copy'
import { useParentMoneyAccess, type ParentMoneySection } from './access'

/**
 * One page for what parents pay: الأقساط (the instalment queue), المدفوعات (receipts, transactions, card attempts, renewals, settings) and
 * الفلوس الداخلة (money in by month, the customer breakdown). Each tab is the page it was, unchanged; this page only holds them together.
 * The tab is in the address (`?section=`), so the old pages' addresses redirect to the matching tab. Whoever has one tab sees no strip.
 */
export function ParentMoneyPage({ eyebrow }: { eyebrow?: string }) {
  const [params, setParams] = useSearchParams()
  const access = useParentMoneyAccess(params.get('section') === 'income')
  // Before this page, money-in was a tab of Payments (`?tab=income`, its sub-view in `view`): those links land on the new tab.
  if (params.get('tab') === 'income') {
    const p = new URLSearchParams(params)
    p.delete('tab')
    p.set('section', 'income')
    if (p.get('view') === 'breakdown') p.set('tab', 'breakdown')
    p.delete('view')
    return <Navigate to={`?${p.toString()}`} replace />
  }
  if (access.loading) return <LoadingState />
  const { sections } = access
  const asked = params.get('section')
  const section: ParentMoneySection | null =
    sections.find((s) => s === asked) ?? sections.find((s) => s === 'payments') ?? sections[0] ?? null
  // None of the three is open to this person: the Money in page says so in words.
  if (section === null) return <MoneyInPage eyebrow={eyebrow} />
  const choose = (next: ParentMoneySection) => {
    // Each tab keeps its own filters in the address: moving to another tab leaves them behind.
    const p = new URLSearchParams()
    if (next !== 'payments') p.set('section', next)
    setParams(p, { replace: true })
  }
  return (
    <ParentMoneyBody section={section} sections={sections} choose={choose} eyebrow={eyebrow} />
  )
}

function ParentMoneyBody({
  section, sections, choose, eyebrow,
}: { section: ParentMoneySection; sections: ParentMoneySection[]; choose: (s: ParentMoneySection) => void; eyebrow?: string }) {
  const { locale } = useI18n()
  const label = (s: ParentMoneySection) => PM[s][locale === 'ar' ? 'ar' : 'en']
  const strip: ReactNode =
    sections.length > 1 ? (
      <div className="pm-sections">
        <FilterChips<ParentMoneySection>
          variant="tabs"
          label={PM.tabs[locale === 'ar' ? 'ar' : 'en']}
          value={section}
          onChange={choose}
          options={sections.map((s) => ({ value: s, label: label(s) }))}
        />
      </div>
    ) : undefined
  return section === 'instalments' ? (
    <InstalmentsPage eyebrow={eyebrow} sections={strip} />
  ) : section === 'income' ? (
    <MoneyInPage eyebrow={eyebrow} sections={strip} />
  ) : (
    <PaymentsPage eyebrow={eyebrow} sections={strip} />
  )
}
