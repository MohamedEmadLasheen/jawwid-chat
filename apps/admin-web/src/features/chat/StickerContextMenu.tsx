import '@/shared/components/menu.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface ContextItem {
  key: string
  label: string
  danger?: boolean
  onSelect: () => void
}

/** Where a context menu was asked for, from a `contextmenu` (right click) event. */
export function menuPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
  return { x: e.clientX, y: e.clientY }
}

/**
 * A small menu at the pointer, opened by a right click. Escape or a click outside closes it; the arrow keys move
 * between the items. Kept inside the window, so it is never cut off at an edge.
 */
export function ContextMenu({ at, items, label, onClose }: { at: { x: number; y: number }; items: ContextItem[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState(at)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const box = el.getBoundingClientRect()
    const x = Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8))
    const y = Math.max(8, Math.min(at.y, window.innerHeight - box.height - 8))
    setPos({ x, y })
  }, [at.x, at.y])

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key, true)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      className="menu__popover stk-ctx"
      role="menu"
      aria-label={label}
      style={{ position: 'fixed', insetInlineStart: 'auto', insetInlineEnd: 'auto', left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
        const at = all.indexOf(document.activeElement as HTMLElement)
        all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
      }}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          className={item.danger ? 'menu__item menu__item--danger' : 'menu__item'}
          onClick={() => {
            onClose()
            item.onSelect()
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  )
}
