import { useMemo } from 'react'
import { useSession } from '@/core/auth/SessionProvider'
import { canOpenArea, isSuperAdmin } from '@/core/permissions/capabilities'
import { useInstalmentAccess } from '@/features/instalments/hooks'
import { useMoneyInAccess } from '@/features/money-in/hooks'
import { useSupervisorMonthAccess } from '@/features/supervisor-month/hooks'
import { useDestinations } from '@/app/useDestinations'
import { entriesOf } from '@/app/navigation'

export type ParentMoneySection = 'instalments' | 'payments' | 'income'
export const PARENT_MONEY_SECTIONS: readonly ParentMoneySection[] = ['instalments', 'payments', 'income']

/**
 * Which of the three tabs this person has. The same rules the three pages had on their own: the instalments and payments follow the
 * billing-reader answer (the super admin always has them), the money-in view follows GET /money-in/access. The server decides every request again.
 */
export function useParentMoneyAccess(waitForIncome = false): { loading: boolean; sections: ParentMoneySection[] } {
  const { staff } = useSession()
  const operator = staff !== null && !isSuperAdmin(staff.role)
  const billing = useInstalmentAccess(operator)
  const moneyIn = useMoneyInAccess(staff !== null)
  // PD-103: the supervisor month is a view of the same tab, on its own server answer (the super admin and a department manager).
  const supervisorMonth = useSupervisorMonthAccess(staff !== null)
  return useMemo(() => {
    if (!staff) return { loading: true, sections: [] }
    // Only an explicit "no" from the server hides the instalment and payment tabs (the route already needs the role, as the pages did).
    const reader = isSuperAdmin(staff.role) || billing.data?.billingReader !== false
    const sections: ParentMoneySection[] = []
    if (reader && canOpenArea(staff.role, 'instalments')) sections.push('instalments')
    if (reader && canOpenArea(staff.role, 'payments')) sections.push('payments')
    if ((moneyIn.data?.enabled === true && canOpenArea(staff.role, 'money-in')) || (supervisorMonth.data?.enabled === true && (canOpenArea(staff.role, 'payments') || canOpenArea(staff.role, 'money-in')))) sections.push('income')
    // A link to the Money in tab waits for the server's word before falling back to Payments.
    return { loading: waitForIncome && (moneyIn.isLoading || supervisorMonth.isLoading), sections }
  }, [staff, billing.data, moneyIn.data, moneyIn.isLoading, supervisorMonth.data, supervisorMonth.isLoading, waitForIncome])
}

/** Where parent money lives for this person (the Payments item's path, `/payments` or `/admin/payments`), and the paths of the tabs they have: null when they have not that tab. */
export function useParentMoneyPaths(): { payments: string | null; instalments: string | null } {
  const destinations = useDestinations()
  const { sections } = useParentMoneyAccess()
  const base = useMemo(() => destinations.flatMap(entriesOf).map((e) => e.path).find((p) => p.endsWith('/payments')) ?? null, [destinations])
  return {
    payments: base && sections.includes('payments') ? base : null,
    instalments: base && sections.includes('instalments') ? `${base}?section=instalments` : null,
  }
}
