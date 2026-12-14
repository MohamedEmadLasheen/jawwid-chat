import { useState } from 'react'
import { PageHeader } from '@/shared/components/PageHeader'
import { useText } from '@/features/admin/copy'
import { useDocumentTitle } from '@/features/admin/common'
import { AnnouncementComposer } from './AnnouncementComposer'
import { CampaignHistory } from './CampaignHistory'
import { A } from './copy'
import '@/features/stories/stories.css'
import './announcements.css'

/**
 * Notifications center, phase 1: announcements. Super admin only; the route
 * gates the page and the server answers every request on its own (a 403 shows
 * the standard forbidden state).
 */
export function AnnouncementsPage() {
  const tx = useText()
  const [tab, setTab] = useState<'new' | 'history'>('new')
  const [sent, setSent] = useState(false)
  useDocumentTitle(tx(A.title))

  return (
    <div className="page stories-studio announcements">
      <div className="page__inner">
        <PageHeader
          title={tx(A.title)}
          subtitle={tx(A.subtitle)}
          tabs={
            <div className="seg studio-tabs" role="group" aria-label={tx(A.views)}>
              {(['new', 'history'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="seg__item studio-tab"
                  aria-pressed={tab === k}
                  aria-current={tab === k ? 'true' : undefined}
                  onClick={() => setTab(k)}
                >
                  {tx(k === 'new' ? A.tabNew : A.tabHistory)}
                </button>
              ))}
            </div>
          }
        />
        {sent && tab === 'history' && <p className="ann-notice ann-notice--ok" role="status">{tx(A.sentOk)}</p>}
        {tab === 'new' ? (
          <AnnouncementComposer
            onSent={() => {
              setSent(true)
              setTab('history')
            }}
          />
        ) : (
          <CampaignHistory />
        )}
      </div>
    </div>
  )
}
