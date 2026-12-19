import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { chatApi, chatKeys, type ChatMessage } from './chatApi'
import { ShieldPanel, ShieldText } from './ShieldParts'
import { shieldCopyFor } from './shieldCopy'

/**
 * PD-80: what a deciding manager sees from the task when the conversation itself is not theirs to open: the held
 * message with the detected parts marked, the last messages before it, and the three decisions. Read-only; the server
 * opens nothing else of the chat.
 */
export function ShieldReview({ conversationId, messageId }: { conversationId: string; messageId: string }) {
  const copy = shieldCopyFor(useI18n().locale)
  const view = useQuery({
    queryKey: chatKeys.shieldView(conversationId, messageId),
    queryFn: () => chatApi.shieldView(conversationId, messageId),
    retry: false,
  })
  return (
    <div className="cw-shield-review" data-testid="shield-review">
      <h2 className="cw-shield-review__title">{copy.reviewTitle}</h2>
      <p className="cw-shield-review__hint">{copy.reviewReadOnly}</p>
      {view.isPending && <p role="status">{copy.reviewLoading}</p>}
      {view.isError && <p role="alert">{copy.reviewFailed}</p>}
      {view.data && (
        <ol className="cw-shield-review__list">
          {view.data.messages.map((m: ChatMessage) => (
            <li key={m.id} className="cw-shield-review__item" data-held={m.shield?.holdId ? 'true' : undefined}>
              <span className="cw-shield-review__author">{m.authorDisplayName ?? ''}</span>
              <p className="cw-shield-review__body" dir="auto">
                {m.shield?.spans && m.body ? <ShieldText body={m.body} spans={m.shield.spans} /> : m.body}
              </p>
              {m.shield && <ShieldPanel message={m} />}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
