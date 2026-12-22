import type { ChatMention } from './chatApi'
import { mentionSegments } from './mentions'
import { linkParts } from './linkify'

/** Text with every web address as a link that opens directly (owner, 2026-12-22), whoever sent it. */
export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) =>
        p.href ? (
          <a key={i} className="cw-msglink" href={p.href} target="_blank" rel="noopener noreferrer" dir="ltr" onClick={(e) => e.stopPropagation()}>
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  )
}

/**
 * PD-36: a message's text with its "@..." drawn as chips. Each chip is a
 * <bdi>, so an Arabic name inside English text (or the reverse) keeps its own
 * direction and never drags the words around it. The chip names the person the
 * SERVER recorded; the text is only what the sender saw.
 */
export function MentionText({
  body,
  mentions,
  selfId,
}: {
  body: string
  mentions: readonly ChatMention[] | undefined
  /** The viewer: their own chip is drawn stronger. Role chips name no one in particular. */
  selfId?: string
}) {
  if (!mentions || mentions.length === 0) return <LinkedText text={body} />
  return (
    <>
      {mentionSegments(body, mentions).map((seg, i) =>
        seg.mention ? (
          <bdi
            key={i}
            className={seg.mention.actorId && seg.mention.actorId === selfId ? 'cw-mention cw-mention--me' : 'cw-mention'}
          >
            {seg.text}
          </bdi>
        ) : (
          <LinkedText key={i} text={seg.text} />
        ),
      )}
    </>
  )
}
