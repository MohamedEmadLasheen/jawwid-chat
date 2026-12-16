import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { adminApi, type AdminMessage } from '@/core/api/endpoints'
import { qk } from '@/core/api/queryKeys'
import { useI18n } from '@/core/i18n/I18nProvider'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { QueryBoundary } from '@/shared/components/States'
import { AUTHOR_KIND, MESSAGE_TYPE, MODERATION, PLURAL, TEXT, dayLabel, fill, useLabel, usePlural, useText } from '@/features/admin/copy'
import { chatCopyFor, systemText } from './copy'
import './chat.css'

/** The most messages the inspection read returns (the server's own cap). */
const MESSAGE_LIMIT = 100

/**
 * The full record of one conversation, for the super admin only: what the
 * inspection read (GET /admin/conversations/:id/messages, refused by the
 * server to everyone else) holds that the chat does not show -- messages a
 * moderator rejected, messages someone deleted only for themselves, and every
 * internal note -- each tagged. It was the read-only "All conversations" page;
 * the page is gone, this is the part of it a thread cannot show. Read-only.
 */
export function FullRecordSheet({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const tx = useText()
  const { locale, number } = useI18n()
  const query = useQuery({ queryKey: qk.adminMessages(conversationId), queryFn: () => adminApi.messages(conversationId) })
  const messages = query.data ?? []
  return (
    <Dialog variant="sheet" title={chatCopyFor(locale).fullRecordTitle} onClose={onClose}>
      <p className="thread-note">{chatCopyFor(locale).fullRecordHint}</p>
      <QueryBoundary
        compact
        isLoading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        isEmpty={messages.length === 0}
        emptyTitle={tx(TEXT.noMessages)}
        emptyIcon="conversations"
      >
        {messages.length >= MESSAGE_LIMIT && <p className="thread-note">{fill(tx(TEXT.latestMessages), { n: number(MESSAGE_LIMIT) })}</p>}
        <ol className="athread">
          {messages.map((m, i) => {
            const prev = messages[i - 1]
            const newDay = !prev || dayLabel(prev.createdAt, locale) !== dayLabel(m.createdAt, locale)
            const side = sideOf(m)
            const newAuthor = side !== 'system' && (newDay || !prev || prev.authorName !== m.authorName || prev.authorKind !== m.authorKind || sideOf(prev) !== side)
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <li className="athread__day">
                    <span>{dayLabel(m.createdAt, locale)}</span>
                  </li>
                )}
                <MessageItem m={m} side={side} showAuthor={newAuthor} />
              </Fragment>
            )
          })}
        </ol>
      </QueryBoundary>
    </Dialog>
  )
}

/** Facts on one line are joined with the language's own comma, never a middle dot. */
const separator = (locale: 'ar' | 'en') => chatCopyFor(locale).listSeparator

type Side = 'contact' | 'staff' | 'system' | 'internal'

function sideOf(m: AdminMessage): Side {
  if (m.visibility === 'internal') return 'internal'
  if (m.authorKind === 'system' || m.type === 'system') return 'system'
  return m.authorKind === 'contact' ? 'contact' : 'staff'
}

function MessageItem({ m, side, showAuthor }: { m: AdminMessage; side: Side; showAuthor: boolean }) {
  const tx = useText()
  const label = useLabel()
  const plural = usePlural()
  const { time, locale } = useI18n()
  const typeLabel = MESSAGE_TYPE[m.type] ? label(MESSAGE_TYPE, m.type) : null
  const hasAttachment = !m.deleted && (m.attachments > 0 || typeLabel !== null)
  // A card (a scheduled call, a moved lesson) is a reference: ruled, with a gold start edge, as in the chat workspace.
  const isCard = m.type === 'card' && !m.deleted

  if (side === 'system') {
    return (
      <li className="bubble-row bubble-row--system">
        <span className="sys-pill">
          {/* The body is the backend's `{ kind, ...facts }`: rendered as the chat workspace renders it, never raw. */}
          {m.body ? systemText(m.body, chatCopyFor(locale)) : label(AUTHOR_KIND, 'system')}
          <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
        </span>
      </li>
    )
  }

  return (
    <li className={`bubble-row bubble-row--${side}${isCard ? ' cw-msg cw-msg--card' : ''}`}>
      {showAuthor && (
        <div className="bubble-author">
          <span className="bubble-author__name" dir="auto">{m.authorName ?? tx(TEXT.unknownAuthor)}</span>
          <span className={`kind-chip kind-chip--${m.authorKind}`}>{label(AUTHOR_KIND, m.authorKind)}</span>
        </div>
      )}
      <div className="bubble">
        {side === 'internal' && (
          <span className="bubble__flag" title={tx(TEXT.internal)}>
            <Icon name="lock" size={14} />
            {chatCopyFor(locale).staffOnlyShort}
          </span>
        )}
        {m.deleted ? (
          <em className="bubble__deleted">{tx(TEXT.deleted)}</em>
        ) : (
          <>
            {hasAttachment && (
              <span className="bubble__attachment">
                <Icon name="paperclip" size={14} />
                {typeLabel ?? plural(PLURAL.attachments, m.attachments)}
                {typeLabel && m.attachments > 1 && <>{separator(locale)}{plural(PLURAL.attachments, m.attachments)}</>}
              </span>
            )}
            {/* This view reads what was sent, word for word. */}
            {m.body && (
              <span className="bubble__text" dir="auto">
                {m.body}
              </span>
            )}
          </>
        )}
        <span className="bubble__meta">
          {MODERATION[m.moderation] && (
            <Badge tone={m.moderation === 'rejected' ? 'danger' : 'warn'} dot>
              {label(MODERATION, m.moderation)}
            </Badge>
          )}
          <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
        </span>
      </div>
    </li>
  )
}

