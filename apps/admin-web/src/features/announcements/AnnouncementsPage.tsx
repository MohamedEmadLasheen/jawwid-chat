import { useState } from 'react'
import { PageHeader } from '@/shared/components/PageHeader'
import { useText } from '@/features/admin/copy'
import { useDocumentTitle } from '@/features/admin/common'
import { AnnouncementComposer } from './AnnouncementComposer'
import { CampaignHistory } from './CampaignHistory'
import { SentLog } from './SentLog'
import { useAnnouncementMode } from './hooks'
import { QueryBoundary } from '@/shared/components/States'
import { A } from './copy'
import '@/features/stories/stories.css'
import './announcements.css'

/**
 * Notifications center: announcements and the sent log. The server decides who
 * is who (a supervisor is data, not a role), so the mode comes from its answers
 * (useAnnouncementMode): the super admin composes for everyone; a supervisor
 * composes for her own students' families only and reads her sends; the
 * Operations manager composes for all families and the Teachers manager for all
 * teachers (locked, the server clamps too) and both read their department's
 * log; a manager of any other department only reads that log. A refusal shows the
 * standard forbidden state.
 */
export function AnnouncementsPage() {
  const tx = useText()
  const { mode, isLoading, error, retry } = useAnnouncementMode()
  const [tab, setTab] = useState<'new' | 'history' | 'log'>('new')
  const [sent, setSent] = useState(false)
  useDocumentTitle(tx(A.title))

  const canSend = mode !== 'viewer' && mode !== null
  // The org keeps its announcement history; a supervisor's own sends are her log.
  const tabs: Array<'new' | 'history' | 'log'> = mode === 'org' ? ['new', 'history', 'log'] : canSend ? ['new', 'log'] : ['log']
  const active = tabs.includes(tab) ? tab : tabs[0]!
  const logLabel = mode === 'org' ? A.tabLogOrg : mode === 'supervisor' ? A.tabLogSupervisor : A.tabLogDepartment // managers and viewers: "Sent by my department"
  const label = (k: 'new' | 'history' | 'log') => tx(k === 'new' ? A.tabNew : k === 'history' ? A.tabHistory : logLabel)

  return (
    <div className="page stories-studio announcements">
      <div className="page__inner">
        <PageHeader
          title={tx(A.title)}
          subtitle={tx(mode === 'supervisor' ? A.subtitleSupervisor : mode === 'operations_manager' ? A.subtitleOpsManager : mode === 'teachers_manager' ? A.subtitleTeachersManager : mode === 'viewer' ? A.subtitleViewer : A.subtitle)}
          tabs={
            tabs.length > 1 ? (
              <div className="seg studio-tabs" role="group" aria-label={tx(A.views)}>
                {tabs.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="seg__item studio-tab"
                    aria-pressed={active === k}
                    aria-current={active === k ? 'true' : undefined}
                    onClick={() => setTab(k)}
                  >
                    {label(k)}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
        <QueryBoundary isLoading={isLoading} error={error} onRetry={retry}>
          {sent && active !== 'new' && <p className="ann-notice ann-notice--ok" role="status">{tx(A.sentOk)}</p>}
          {canSend && active === 'new' ? (
            <AnnouncementComposer
              scope={mode === 'org' || mode === null ? 'org' : mode}
              onSent={() => {
                setSent(true)
                setTab(mode === 'org' ? 'history' : 'log')
              }}
            />
          ) : active === 'history' ? (
            <CampaignHistory />
          ) : mode ? (
            <SentLog />
          ) : null}
        </QueryBoundary>
      </div>
    </div>
  )
}
