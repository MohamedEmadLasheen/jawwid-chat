import { useSession } from '@/core/auth/SessionProvider'
import { isSuperAdmin } from '@/core/permissions/capabilities'
import { useInstalmentAccess } from '@/features/instalments/hooks'
import { useBillingSettings } from '@/features/payments/hooks'
import { SETTINGS_SECTIONS, type SettingsSection } from './sections'

/**
 * The sections of Settings THIS person may change (listing is UX; the server decides every request again).
 *  - the super admin: every section;
 *  - anyone else: Payment settings when the server says they may edit them (the super admin and the Operations manager),
 *    and nothing else. Someone with no section gets no Settings entry at all.
 * The same answer drives the main menu, the list and each address, so they can never disagree.
 */
export function useAllowedSettingsSections(): { sections: SettingsSection[]; ready: boolean } {
  const { staff } = useSession()
  const superAdmin = staff !== null && isSuperAdmin(staff.role)
  const operator = staff !== null && !superAdmin
  const billing = useInstalmentAccess(operator)
  const askPayments = operator && billing.data?.billingReader === true
  const payments = useBillingSettings(askPayments)
  if (staff === null) return { sections: [], ready: true }
  if (superAdmin) return { sections: [...SETTINGS_SECTIONS], ready: true }
  const canEditPayments = askPayments && payments.data?.canEdit === true
  const waiting = billing.isLoading || (askPayments && payments.isLoading)
  return { sections: SETTINGS_SECTIONS.filter((s) => s.key === 'payments' && canEditPayments), ready: !waiting }
}
