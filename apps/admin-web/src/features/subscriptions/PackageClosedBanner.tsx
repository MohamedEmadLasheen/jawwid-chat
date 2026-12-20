import { useState } from 'react'
import type { PackageClosure, PackageExtras } from './api'
import { S, useCopy } from './copy'
import { GrantExtraLessonsDialog } from './SubscriptionPanel'
import './subscriptions.css'

/**
 * Group package lock: a group whose package ended, as staff and the teacher see it in the chat. The group is LOCKED for the
 * teacher (cannot write) and the parent (sees only the notice); staff can still write. A supervisor, her backup, the department
 * manager and the super admin can reopen it with exceptional lessons.
 */
export function PackageClosedBanner({ closure }: { closure: PackageClosure | null | undefined }) {
  const tx = useCopy()
  const [granting, setGranting] = useState<string | null>(null)
  if (!closure || !closure.closed) return null
  return (
    <div className="banner banner--info sub-lock" role="status" data-testid="package-closed-banner">
      <strong>{closure.notice ? tx(closure.notice) : tx(S.packageClosedBanner)}</strong>
      <ul>
        {closure.children.map((c) => (
          <li key={c.id}>
            <bdi>{c.name}</bdi>
            {closure.canGrantExtraLessons && (
              <button type="button" className="btn btn--sm" data-testid="package-closed-grant" onClick={() => setGranting(c.id)}>
                {tx(S.extraLessons)}
              </button>
            )}
          </li>
        ))}
      </ul>
      {granting && <GrantExtraLessonsDialog learnerId={granting} onClose={() => setGranting(null)} />}
    </div>
  )
}

/** Exceptional lessons running in a group: after the report of the last one the group locks again. */
export function PackageExtrasBanner({ extras }: { extras: PackageExtras | null | undefined }) {
  const tx = useCopy()
  if (!extras || extras.children.length === 0) return null
  return (
    <div className="banner banner--info sub-lock" role="status" data-testid="package-extras-banner">
      <ul>
        {extras.children.map((c) => (
          <li key={c.id}>
            <bdi>{tx(S.extraLessonsLeft, { n: String(c.lessonsLeft), name: c.name })}</bdi>
          </li>
        ))}
      </ul>
    </div>
  )
}
