import { Link } from 'react-router-dom'
import { SA, useCopy } from './copy'

/**
 * The staff-accounts tab has two views of the same people: the accounts
 * (suspend, roles, set-up) and the directory set out under each reporting
 * manager (who leads whom, who is unplaced, whose profile is incomplete).
 * Links, not buttons: each is a real URL, and a link from elsewhere (the
 * Organization page's "unplaced" banner) can open the second with a filter on.
 * Offered only to someone who may open both; the server decides every read.
 */
export function StaffViews({ active }: { active: 'accounts' | 'team' }) {
  const tx = useCopy()
  return (
    <nav className="sa-views" aria-label={tx(SA.viewsLabel)}>
      <Link to="/accounts/staff" className="sa-view" aria-current={active === 'accounts' ? 'page' : undefined}>
        {tx(SA.viewAccounts)}
      </Link>
      <Link to="/accounts/staff?view=team" className="sa-view" aria-current={active === 'team' ? 'page' : undefined}>
        {tx(SA.viewByManager)}
      </Link>
    </nav>
  )
}
