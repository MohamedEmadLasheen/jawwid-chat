import { useMemo, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { fill, usePlural, useText } from '@/features/admin/copy'
import { westernDigits } from '@/features/chat/chatView'
import type { LogEntry, LogKind } from './api'
import { A, COUNT_FAMILIES, COUNT_RECIPIENTS, COUNT_TEACHERS } from './copy'
import { STATUS_LABEL } from './statusBadge'
import { useMomentFormat } from './schedule'
import { useLogSenders, useSentLog } from './hooks'

const KINDS: ReadonlyArray<{ key: LogKind | ''; label: typeof A.kindAll }> = [
  { key: '', label: A.kindAll },
  { key: 'announcement', label: A.kindAnnouncement },
  { key: 'story', label: A.kindStory },
]

const STATUS = {
  ...STATUS_LABEL,
  published: A.statusPublished,
  expired: A.statusExpired,
  deleted: A.statusDeleted,
} as const

const MEDIA = { image: A.mediaImage, video: A.mediaVideo, audio: A.mediaAudio } as const

/**
 * The sent log: announcements AND stories, newest first, one cursor over both.
 * The server derives who is visible from the caller (all senders, a department
 * manager's department, or her own), so there is no scope control here: the
 * supervisor filter simply offers the senders the server lists.
 */
export function SentLog() {
  const tx = useText()
  const { dateTime, locale } = useI18n()
  const plural = usePlural()
  const lang = locale === 'ar' ? 'ar' : 'en'
  const moment = useMomentFormat()
  const [senderId, setSenderId] = useState('')
  const [kind, setKind] = useState<LogKind | ''>('')
  const [open, setOpen] = useState<LogEntry | null>(null)
  const senders = useLogSenders()
  const log = useSentLog(senderId, kind)
  const entries = useMemo(() => log.data?.pages.flatMap((p) => p.entries) ?? [], [log.data])
  const list = senders.data?.senders ?? []
  // A supervisor reads herself only: nothing to choose.
  // A department manager's log lists his own sends and his members': a neutral "Sender" label, not "Supervisor".
  const neutral = senders.data?.scope === 'department'
  const showSenders = senders.data?.scope !== 'own' && list.length > 1

  return (
    <div className="ann-history ann-log">
      <div className="ann-log__filters">
        {showSenders && (
          <div className="field ann-log__sender">
            <label className="field__label">{tx(neutral ? A.filterSender : A.filterSupervisor)}</label>
            <SearchableSelect
              aria-label={tx(neutral ? A.filterSender : A.filterSupervisor)}
              value={senderId}
              options={[{ value: '', label: tx(neutral ? A.filterAllSenders : A.filterAllSupervisors) }, ...list.map((s) => ({ value: s.id, label: s.name }))]}
              onValueChange={setSenderId}
            />
          </div>
        )}
        <div className="seg ann-log__kinds" role="group" aria-label={tx(A.filterKind)}>
          {KINDS.map((k) => (
            <button key={k.key || 'all'} type="button" className="seg__item" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
              {tx(k.label)}
            </button>
          ))}
        </div>
      </div>

      <QueryBoundary
        isLoading={log.isLoading}
        error={log.error}
        onRetry={() => void log.refetch()}
        isEmpty={entries.length === 0}
        emptyTitle={tx(A.logEmpty)}
        emptyHint={tx(A.logEmptyHint)}
        emptyIcon="notifications"
      >
        <ul className="ann-history__list">
          {entries.map((e) => (
            <li key={`${e.kind}-${e.id}`} className="ann-card">
              <div className="ann-card__head">
                <Badge tone={e.kind === 'story' ? 'info' : 'internal'}>{tx(e.kind === 'story' ? A.badgeStory : A.badgeAnnouncement)}</Badge>
                <strong className="ann-card__title">{headline(e, tx, lang)}</strong>
                <Badge tone={logTone(e.status)}>{tx(STATUS[e.status])}</Badge>
              </div>
              <p className="ann-card__meta">
                <span>{dateTime(e.at)}</span>{e.sendAt && <> · <span>{tx(A.sendAtLabel)}: {moment(e.sendAt)}</span></>} · <span>{tx(A.colSender)}: {e.sender.name}</span> · <span>{audienceText(e, plural)}</span>
              </p>
              <Excerpts entry={e} />
              <Counts entry={e} />
              <button type="button" className="btn btn--sm" onClick={() => setOpen(e)} aria-label={`${tx(A.open)}: ${headline(e, tx, lang)}`}>
                {tx(A.open)}
              </button>
            </li>
          ))}
        </ul>
        {log.hasNextPage && (
          <button type="button" className="btn ann-log__more" onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>
            {log.isFetchingNextPage ? tx(A.loadingMore) : tx(A.loadMore)}
          </button>
        )}
      </QueryBoundary>
      {open && <LogDetail entry={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function logTone(status: LogEntry['status']): 'ok' | 'danger' | 'waiting' | 'info' | 'neutral' | 'warn' {
  if (status === 'sent' || status === 'published') return 'ok'
  if (status === 'deleted') return 'danger'
  if (status === 'scheduled') return 'info'
  if (status === 'cancelled') return 'neutral'
  if (status === 'skipped') return 'warn'
  return 'waiting'
}

type Tx = ReturnType<typeof useText>

function useLocaleKey() {
  return useI18n().locale === 'ar' ? 'ar' : 'en'
}

function headline(e: LogEntry, tx: Tx, lang: 'ar' | 'en'): string {
  if (e.kind === 'announcement') {
    return westernDigits(e.text.title[lang] || e.text.title.ar || e.text.title.en)
  }
  if (e.text.storyBody) return westernDigits(e.text.storyBody.length > 60 ? `${e.text.storyBody.slice(0, 60)}…` : e.text.storyBody)
  const media = e.text.mediaKind as keyof typeof MEDIA | null
  return media && MEDIA[media] ? fill(tx(A.storyMedia), { kind: tx(MEDIA[media]) }) : tx(A.badgeStory)
}

function audienceText(e: LogEntry, plural: ReturnType<typeof usePlural>): string {
  // A send that reached nobody as a family yet targeted people was to teachers (a Teachers manager's, or a teachers filter).
  if (e.audience.families === 0 && e.audience.targeted > 0) return plural(COUNT_TEACHERS, e.audience.targeted)
  return e.audience.families !== null
    ? plural(COUNT_FAMILIES, e.audience.families)
    : plural(COUNT_RECIPIENTS, e.audience.targeted)
}

/** The announcement's text, one block per language written, or the story's one text. */
function Excerpts({ entry: e }: { entry: LogEntry }) {
  const locale = useLocaleKey()
  if (e.kind === 'story') return null
  const langs = (['ar', 'en'] as const).filter((l) => e.text.title[l] || e.text.body[l])
  return (
    <div className="ann-log__texts">
      {langs.map((l) => (
        <p key={l} lang={l} dir={l === 'ar' ? 'rtl' : 'ltr'} className="ann-log__text" data-current={l === locale}>
          {westernDigits(e.text.body[l])}
        </p>
      ))}
    </div>
  )
}

const SKIP_REASON = {
  creator_inactive: A.skipCreatorInactive,
  creator_out_of_scope: A.skipCreatorOutOfScope,
  audience_empty: A.skipAudienceEmpty,
  rate_limited: A.skipRateLimited,
} as const

function Counts({ entry: e }: { entry: LogEntry }) {
  const tx = useText()
  const { number } = useI18n()
  if (e.kind === 'announcement' && (e.status === 'skipped' || e.status === 'cancelled')) {
    const reason = e.status === 'skipped' && e.reason ? SKIP_REASON[e.reason as keyof typeof SKIP_REASON] : undefined
    return <p className="ann-card__meta" data-testid="log-note">{tx(reason ?? (e.status === 'skipped' ? A.skippedNote : A.cancelledNote))}</p>
  }
  return e.kind === 'story' ? (
    <dl className="ann-card__counts">
      <Cell label={tx(A.cTargeted)} value={number(e.counts.targeted)} />
      <Cell label={tx(A.cViewed)} value={number(e.counts.read)} />
    </dl>
  ) : (
    <dl className="ann-card__counts">
      <Cell label={tx(A.cTargeted)} value={number(e.counts.targeted)} />
      <Cell label={tx(A.cSent)} value={number(e.counts.pushSent)} />
      <Cell label={tx(A.cDelivered)} value={number(e.counts.pushDelivered)} />
      <Cell label={tx(A.cFailed)} value={number(e.counts.pushFailed)} bad={e.counts.pushFailed > 0} />
      <Cell label={tx(A.cRead)} value={number(e.counts.read)} />
    </dl>
  )
}

function Cell({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className={bad ? 'ann-count-cell ann-count-cell--bad' : 'ann-count-cell'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

/** Everything the log knows about one item (the log entry is the whole record, so no second request). */
function LogDetail({ entry: e, onClose }: { entry: LogEntry; onClose: () => void }) {
  const tx = useText()
  const { dateTime } = useI18n()
  const plural = usePlural()
  const moment = useMomentFormat()
  return (
    <Dialog title={tx(A.logDetailTitle)} onClose={onClose} variant="sheet">
      <div className="ann-detail">
        <p className="ann-card__meta">
          <Badge tone={e.kind === 'story' ? 'info' : 'internal'}>{tx(e.kind === 'story' ? A.badgeStory : A.badgeAnnouncement)}</Badge>{' '}
          {dateTime(e.at)} · {tx(A.colSender)}: {e.sender.name} · {audienceText(e, plural)} · {tx(STATUS[e.status])}{e.sendAt ? ` · ${tx(A.sendAtLabel)}: ${moment(e.sendAt)}` : ''}
        </p>
        <div className="ann-detail__msgs">
          {e.kind === 'story' ? (
            <div>
              <strong>{tx(A.storyText)}</strong>
              <p dir="auto">{e.text.storyBody ? westernDigits(e.text.storyBody) : tx(A.noText)}</p>
            </div>
          ) : (
            (['ar', 'en'] as const)
              .filter((l) => e.text.title[l] || e.text.body[l])
              .map((l) => (
                <div key={l} lang={l} dir={l === 'ar' ? 'rtl' : 'ltr'}>
                  <strong>{westernDigits(e.text.title[l])}</strong>
                  <p>{westernDigits(e.text.body[l])}</p>
                </div>
              ))
          )}
        </div>
        <Counts entry={e} />
        {e.kind === 'announcement' && <p className="field__hint">{tx(A.deliveredHint)}</p>}
      </div>
    </Dialog>
  )
}
