import { UsersView } from '@/features/admin/UsersView'
import { useDocumentTitle } from '@/features/admin/common'
import { SA, useCopy } from './copy'
import { useAccountsTabs } from './AccountsTabs'
import '@/features/accounts/accounts.css'
import './staff-accounts.css'

/**
 * Users, folded into Accounts: staff, teachers and family contacts, read-only,
 * with the details sheet, as the Directory tab. The list is GET /admin/users,
 * refused by the server to everyone but the super admin; the route says the
 * same. Acting on an account (reset, suspend, roles) stays on the other tabs.
 */
export function DirectoryPage() {
  const tx = useCopy()
  const tabs = useAccountsTabs()
  const title = tx(SA.tabDirectory)
  useDocumentTitle(title)
  return <UsersView title={title} tabs={tabs ?? undefined} />
}
