import { useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { useText } from '@/features/admin/copy'
import { westernDigits } from '@/features/chat/chatView'
import { useAudienceSummary } from '@/features/stories/StoriesStudio'
import type { Campaign } from './api'
import { STATUS_LABEL, STATUS_TONE } from './statusBadge'
import { useWhenText } from './schedule'
import { A, LINK_LABEL } from './copy'
import { useCampaign, useCampaigns } from './hooks'

function useSummary() {
  const summarize = useAudienceSummary()
  return (c: Campaign) => summarize({ audiences: [{ kind: 'segment', refId: null, filter: c.audience }] })
}

export function CampaignHistory() {
  const tx = useText()
  const { number, dateTime, locale } = useI18n()
  const summary = useSummary()
  const whenText = useWhenText()
  const query = useCampaigns()
  const [openId, setOpenId] = useState<string | null>(null)
  const list = query.data ?? []
  const pick = (m: Campaign['message']) => westernDigits(m.title[locale === 'ar' ? 'ar' : 'en'] || m.title.ar || m.title.en)

  return (
    <div className="ann-history">
      <QueryBoundary
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={list.length === 0}
        emptyTitle={tx(A.historyEmpty)}
        emptyHint={tx(A.historyEmptyHint)}
        emptyIcon="notifications"
      >
        <p className="field__hint">{tx(A.deliveredHint)}</p>
        <ul className="ann-history__list">
          {list.map((c) => (
            <li key={c.id} className="ann-card">
              <div className="ann-card__head">
                <strong className="ann-card__title">{pick(c.message)}</strong>
                <Badge tone={STATUS_TONE[c.status]}>{tx(STATUS_LABEL[c.status])}</Badge>
              </div>
              <p className="ann-card__meta">
                <span>{dateTime(c.createdAt)}</span>{c.status === 'scheduled' && c.schedule && <> · <span>{tx(A.sendAtLabel)}: {whenText(c.schedule)}</span></>} · <span>{tx(A.colSender)}: {c.createdBy.name}</span> · <span>{summary(c)}</span>
              </p>
              <dl className="ann-card__counts">
                <Count label={tx(A.cTargeted)} value={number(c.counts.targeted)} />
                <Count label={tx(A.cSent)} value={number(c.counts.pushSent)} />
                <Count label={tx(A.cDelivered)} value={number(c.counts.pushDelivered)} />
                <Count label={tx(A.cFailed)} value={number(c.counts.pushFailed)} tone={c.counts.pushFailed > 0 ? 'bad' : undefined} />
                <Count label={tx(A.cRead)} value={number(c.counts.read)} />
              </dl>
              <button type="button" className="btn btn--sm" onClick={() => setOpenId(c.id)} aria-label={`${tx(A.open)}: ${pick(c.message)}`}>
                {tx(A.open)}
              </button>
            </li>
          ))}
        </ul>
      </QueryBoundary>
      {openId && <CampaignDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function Count({ label, value, tone }: { label: string; value: string; tone?: 'bad' }) {
  return (
    <div className={tone ? 'ann-count-cell ann-count-cell--bad' : 'ann-count-cell'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function CampaignDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const tx = useText()
  const { number, dateTime } = useI18n()
  const summary = useSummary()
  const query = useCampaign(id)
  const c = query.data
  return (
    <Dialog title={tx(A.detailTitle)} onClose={onClose} variant="sheet">
      <QueryBoundary isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
        {c && (
          <div className="ann-detail">
            <p className="ann-card__meta">
              {dateTime(c.createdAt)} · {tx(A.colSender)}: {c.createdBy.name} · {summary(c)}
            </p>
            <p className="ann-card__meta">{tx(A.opens)}: {tx(LINK_LABEL[c.linkKind])}</p>
            <div className="ann-detail__msgs">
              {(c.message.title.ar || c.message.body.ar) && (
                <div lang="ar" dir="rtl">
                  <strong>{westernDigits(c.message.title.ar)}</strong>
                  <p>{westernDigits(c.message.body.ar)}</p>
                </div>
              )}
              {(c.message.title.en || c.message.body.en) && (
                <div lang="en" dir="ltr">
                  <strong>{westernDigits(c.message.title.en)}</strong>
                  <p>{westernDigits(c.message.body.en)}</p>
                </div>
              )}
            </div>
            <dl className="ann-card__counts">
              <Count label={tx(A.cTargeted)} value={number(c.counts.targeted)} />
              <Count label={tx(A.cInbox)} value={number(c.counts.inboxCreated)} />
              <Count label={tx(A.cSent)} value={number(c.counts.pushSent)} />
              <Count label={tx(A.cDelivered)} value={number(c.counts.pushDelivered)} />
              <Count label={tx(A.cFailed)} value={number(c.counts.pushFailed)} tone={c.counts.pushFailed > 0 ? 'bad' : undefined} />
              <Count label={tx(A.cRead)} value={number(c.counts.read)} />
            </dl>
            <p className="field__hint">{tx(A.deliveredHint)}</p>
          </div>
        )}
      </QueryBoundary>
    </Dialog>
  )
}
