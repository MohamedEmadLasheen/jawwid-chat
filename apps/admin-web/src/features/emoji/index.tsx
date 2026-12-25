import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { Smile } from 'lucide-react'
import './emoji.css'

// The picker, its data and the emoji font are fetched when the button is first pressed, never with the chat.
const EmojiPicker = lazy(() => import('./EmojiPicker'))

/** Inserts `emoji` where the caret is in `field` (replacing a selection) and returns the new text and caret. */
export function insertAtCaret(text: string, start: number, end: number, emoji: string) {
  const a = Math.max(0, Math.min(start, text.length))
  const b = Math.max(a, Math.min(end, text.length))
  return { text: text.slice(0, a) + emoji + text.slice(b), caret: a + emoji.length }
}

/**
 * The emoji button for a message box, and its picker. `onInsert` receives the emoji; the box puts it at its caret.
 */
export function EmojiButton({ locale, label, onInsert, keepOpenOn, className = '' }: { locale: string; label: string; onInsert: (emoji: string) => void; /** A selector for the message box: pressing in it does not close the picker. */ keepOpenOn?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  return (
    <div className="emo-anchor" ref={anchor}>
      <button
        type="button"
        className={`btn btn--ghost btn--icon cw-composer__emoji ${className}`.trim()}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        // Pressing the button must not take the caret out of the message box.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Smile size={20} aria-hidden="true" />
      </button>
      {open && (
        <Suspense fallback={null}>
          <EmojiPicker locale={locale} onPick={onInsert} onClose={close} keepOpenOn={keepOpenOn} />
        </Suspense>
      )}
    </div>
  )
}

