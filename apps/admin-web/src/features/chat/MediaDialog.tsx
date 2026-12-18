import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Dialog } from '@/shared/components/Dialog'
import { FilterChips } from '@/shared/components/FilterChips'
import { Icon } from '@/shared/components/Icon'
import { QueryBoundary } from '@/shared/components/States'
import { chatApi, chatKeys, type ChatAttachment, type ChatMessage, type SearchKind } from './chatApi'
import { chatCopyFor } from './copy'

/** One shared item: an attachment (or a URL, for a link) and the message that carried it. */
export interface SharedItem {
  message: ChatMessage
  attachment?: ChatAttachment
  url?: string
}

const LINK = /(?:https?:\/\/|www\.)[^\s<>"]+/gi

/** The links in a message text, trailing punctuation dropped; a bare www. link gets https://. */
export function linksIn(body: string | null | undefined): string[] {
  return (body?.match(LINK) ?? []).map((raw) => {
    const url = raw.replace(/[).,;:!?،؛]+$/, '')
    return url.toLowerCase().startsWith('www.') ? `https://${url}` : url
  })
}

const KIND_OF: Record<SearchKind, readonly string[]> = { media: ['image', 'video'], files: ['file'], voice: ['voice'], links: [] }

/** The items one tab shows for these messages, in the order given. */
export function sharedItemsOf(kind: SearchKind, messages: readonly ChatMessage[]): SharedItem[] {
  const items: SharedItem[] = []
  for (const message of messages) {
    if (kind === 'links') for (const url of linksIn(message.body)) items.push({ message, url })
    else for (const attachment of message.attachments ?? []) if (KIND_OF[kind].includes(attachment.kind)) items.push({ message, attachment })
  }
  return items
}

/** Items grouped by the calendar month they were sent, keeping their order. */
export function groupByMonth(items: readonly SharedItem[]): Array<{ key: string; month: Date; items: SharedItem[] }> {
  const groups: Array<{ key: string; month: Date; items: SharedItem[] }> = []
  for (const item of items) {
    const at = new Date(item.message.createdAt)
    const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(item)
    else groups.push({ key, month: new Date(at.getFullYear(), at.getMonth(), 1), items: [item] })
  }
  return groups
}

function size(bytes: number | undefined): string {
  if (!bytes) return ''
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * "Media, files and links": everything of one kind shared in a conversation, newest
 * first, grouped by month. Each tab is the server's own filtered message search, so it
 * lists only what this viewer may read (held, deleted and hidden messages never show)
 * and pages through the whole history.
 */
export function MediaDialog({ conversationId, onClose, onShow }: { conversationId: string; onClose: () => void; onShow: (messageId: string) => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const [kind, setKind] = useState<SearchKind>('media')
  const pages = useInfiniteQuery({
    queryKey: chatKeys.search(conversationId, '', kind),
    queryFn: ({ pageParam }) => chatApi.search(conversationId, '', pageParam, { kind }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  })
  const items = sharedItemsOf(kind, pages.data?.pages.flatMap((p) => p.hits) ?? [])
  const month = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' })

  return (
    <Dialog
      title={copy.mediaTitle}
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          {copy.close}
        </button>
      }
    >
      <FilterChips<SearchKind>
        variant="tabs"
        label={copy.searchFilters}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'media', label: copy.kindMedia },
          { value: 'files', label: copy.kindFiles },
          { value: 'voice', label: copy.kindVoice },
          { value: 'links', label: copy.kindLinks },
        ]}
      />
      <QueryBoundary
        isLoading={pages.isLoading}
        error={pages.error}
        onRetry={() => void pages.refetch()}
        isEmpty={items.length === 0 && !pages.hasNextPage}
        emptyTitle={copy.mediaEmpty}
        emptyIcon="image"
      >
        {groupByMonth(items).map((g) => (
          <section key={g.key} className="cw-media__month" aria-label={month.format(g.month)}>
            <h3 className="cw-media__month-title" data-testid={`media-month-${g.key}`}>{month.format(g.month)}</h3>
            <ul className={kind === 'media' ? 'cw-media__grid' : 'cw-media__list'}>
              {g.items.map((it, i) => (
                <li key={`${it.message.id}-${it.attachment?.id ?? it.url}-${i}`} className="cw-media__item">
                  <Item kind={kind} item={it} voiceLabel={copy.mediaVoiceNote} />
                  <button type="button" className="btn btn--ghost btn--icon btn--sm" title={copy.showInChat} aria-label={copy.showInChat} onClick={() => onShow(it.message.id)}>
                    <Icon name="chatText" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {pages.hasNextPage && (
          <button type="button" className="btn btn--sm" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
            {copy.loadOlder}
          </button>
        )}
      </QueryBoundary>
    </Dialog>
  )
}

function Item({ kind, item, voiceLabel }: { kind: SearchKind; item: SharedItem; voiceLabel: string }) {
  const a = item.attachment
  if (kind === 'links') {
    return (
      <a className="cw-media__link" href={item.url} target="_blank" rel="noreferrer noopener" dir="ltr">
        <Icon name="link" size={14} /> {item.url}
      </a>
    )
  }
  if (!a) return null
  if (kind === 'media') {
    const thumb = a.thumbnailUrl ?? (a.kind === 'image' ? a.url : null)
    return (
      <a className="cw-media__thumb" href={a.url ?? undefined} target="_blank" rel="noreferrer noopener" aria-label={a.originalName ?? a.kind}>
        {thumb ? <img src={thumb} alt="" loading="lazy" /> : <Icon name="image" size={24} />}
        {a.kind === 'video' && <Icon name="video" size={20} />}
      </a>
    )
  }
  if (kind === 'voice') {
    return a.url ? <audio controls preload="none" src={a.url} aria-label={voiceLabel} /> : <span>{voiceLabel}</span>
  }
  return (
    <a className="cw-media__file" href={a.url ?? undefined} target="_blank" rel="noreferrer noopener">
      <Icon name="file" size={16} /> <bdi>{a.originalName ?? ''}</bdi> <span className="cw-media__size">{size(a.byteSize)}</span>
    </a>
  )
}
