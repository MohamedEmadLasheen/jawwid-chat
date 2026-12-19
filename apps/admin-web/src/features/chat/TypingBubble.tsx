import { Icon } from '@/shared/components/Icon'
import { useI18n } from '@/core/i18n/I18nProvider'
import { liveCopyFor } from './liveCopy'
import type { Typer } from './useTyping'

/**
 * WhatsApp-style presence at the foot of the message list: an animated
 * three-dot bubble while someone types, a mic and "recording…" while someone
 * records a voice note (recording outranks typing). In a group the person's
 * name sits above it; there is no "X is typing…" sentence.
 */
export function TypingBubble({ typers, showName }: { typers: readonly Typer[]; showName: boolean }) {
  const { locale } = useI18n()
  if (typers.length === 0) return null
  const copy = liveCopyFor(locale)
  const recorders = typers.filter((t) => t.activity === 'recording')
  const recording = recorders.length > 0
  const who = recording ? recorders : typers
  const name = showName ? (who.length === 1 ? who[0]!.name : who.map((t) => t.name).join('، ')) : null
  return (
    <li
      className="bubble-row bubble-row--contact cw-live"
      data-testid="live-bubble"
      data-activity={recording ? 'recording' : 'typing'}
    >
      <div className="bubble cw-live__bubble">
        {name && (
          <span className="cw-live__name" dir="auto">
            {name}
          </span>
        )}
        {recording ? (
          <span className="cw-live__recording" role="status">
            <Icon name="mic" size={16} />
            <span>{copy.recordingBubble}</span>
          </span>
        ) : (
          <span className="cw-live__dots" role="status" aria-label={copy.typingBubble}>
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
    </li>
  )
}
