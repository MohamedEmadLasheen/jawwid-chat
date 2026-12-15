import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useText } from '@/features/admin/copy'
import { westernDigits } from '@/features/chat/chatView'
import { useAudienceSummary } from '@/features/stories/StoriesStudio'
import type { Campaign } from './api'
import { A } from './copy'
import { useCancelAnnouncement, useScheduledCampaigns } from './hooks'
import { scheduleErrorKind, useWhenText } from './schedule'

/** Campaigns waiting to go out. Role scoping is the server's; Edit is for the creator, Cancel for the creator or the super admin. */
export function ScheduledList({ onEdit }: { onEdit: (c: Campaign) => void }) {
  const tx = useText()
  const { locale } = useI18n()
  const { staff } = useSession()
  const summarize = useAudienceSummary()
  const whenText = useWhenText()
  const query = useScheduledCampaigns()
  const cancel = useCancelAnnouncement()
  const [target, setTarget] = useState<Campaign | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const list = query.data ?? []
  const pick = (m: Campaign['message']) => westernDigits(m.title[locale === 'ar' ? 'ar' : 'en'] || m.title.ar || m.title.en)

  const confirmCancel = () => {
    if (!target) return
    cancel.mutate(target.id, {
      onSuccess: () => { setTarget(null); setNotice({ tone: 'ok', text: tx(A.cancelledOk) }) },
      onError: (e) => {
        setTarget(null)
        const kind = scheduleErrorKind(e)
        setNotice({ tone: 'error', text: kind === 'notScheduled' ? tx(A.alreadyWent) : kind === 'notFound' ? tx(A.cancelNotFound) : tx(A.cancelFailed) })
      },
    })
  }

  return (
    <div className="ann-history ann-scheduled">
      {notice && (
        <p className={notice.tone === 'ok' ? 'ann-notice ann-notice--ok' : 'field__error'} role={notice.tone === 'ok' ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}
      <QueryBoundary
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={list.length === 0}
        emptyTitle={tx(A.scheduledEmpty)}
        emptyHint={tx(A.scheduledEmptyHint)}
        emptyIcon="notifications"
      >
        <ul className="ann-history__list">
          {list.map((c) => {
            const mine = staff?.id === c.createdBy.id
            const canCancel = mine || staff?.role === 'super_admin'
            return (
              <li key={c.id} className="ann-card">
                <div className="ann-card__head">
                  <strong className="ann-card__title">{pick(c.message)}</strong>
                  <Badge tone="waiting">{tx(A.statusScheduled)}</Badge>
                </div>
                <p className="ann-card__meta">
                  <span>{tx(A.scheduledFor)}: {c.schedule ? whenText(c.schedule) : ''}</span> · <span>{tx(A.colSender)}: {c.createdBy.name}</span> ·{' '}
                  <span>{summarize({ audiences: [{ kind: 'segment', refId: null, filter: c.audience }] })}</span>
                </p>
                {(mine || canCancel) && (
                  <div className="ann-card__actions">
                    {mine && (
                      <button type="button" className="btn btn--sm" onClick={() => { setNotice(null); onEdit(c) }} aria-label={`${tx(A.edit)}: ${pick(c.message)}`}>
                        {tx(A.edit)}
                      </button>
                    )}
                    {canCancel && (
                      <button type="button" className="btn btn--sm" onClick={() => { setNotice(null); setTarget(c) }} aria-label={`${tx(A.cancel)}: ${pick(c.message)}`}>
                        {tx(A.cancel)}
                      </button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </QueryBoundary>
      {target && (
        <Dialog
          title={tx(A.cancelTitle)}
          onClose={() => !cancel.isPending && setTarget(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setTarget(null)} disabled={cancel.isPending}>{tx(A.cancelKeep)}</button>
              <button type="button" className="btn btn--primary" onClick={confirmCancel} disabled={cancel.isPending}>
                {cancel.isPending ? tx(A.cancelling) : tx(A.cancelConfirm)}
              </button>
            </>
          }
        >
          <p>{pick(target.message)}</p>
          <p className="field__hint">{tx(A.cancelBody)}</p>
        </Dialog>
      )}
    </div>
  )
}
