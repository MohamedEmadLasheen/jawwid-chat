import type { PackageClosure } from './api'
import { S, useCopy } from './copy'
import './subscriptions.css'

/**
 * PD-63 stage 4: a group whose package has no lessons left, as staff (supervisor, sales, teacher) see it in the chat.
 * The same state the parent's app shows as its renewal screen. Informational: staff and the teacher can still write.
 */
export function PackageClosedBanner({ closure }: { closure: PackageClosure | null | undefined }) {
  const tx = useCopy()
  if (!closure || !closure.closed) return null
  return (
    <div className="banner banner--info sub-lock" role="status" data-testid="package-closed-banner">
      <strong>{tx(S.packageClosedBanner)}</strong>
      <ul>
        {closure.children.map((c) => (
          <li key={c.id}>
            <bdi>{c.name}</bdi>
          </li>
        ))}
      </ul>
    </div>
  )
}
