import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

/**
 * The arrow keys move between lessons (the day) or days (the boards): along
 * the row by where each block sits on screen, so the keys follow the axis in
 * either direction; up and down to the nearest block in the next row that has
 * one. Enter opens it (each is a button); Escape closes what opened.
 */
export function moveBetweenBlocks(e: ReactKeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  const from = (e.target as HTMLElement).closest<HTMLElement>('[data-nav]')
  if (!from) return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')]
  const centre = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  const row = Number(from.dataset.row)
  const at = centre(from)
  let next: HTMLElement | undefined
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const sign = e.key === 'ArrowRight' ? 1 : -1
    next = items
      .filter((el) => el !== from && Number(el.dataset.row) === row && (centre(el).x - at.x) * sign > 0.5)
      .sort((a, b) => Math.abs(centre(a).x - at.x) - Math.abs(centre(b).x - at.x))[0]
  } else {
    const sign = e.key === 'ArrowDown' ? 1 : -1
    const rows = [...new Set(items.map((el) => Number(el.dataset.row)))].filter((r) => (r - row) * sign > 0).sort((a, b) => (a - b) * sign)
    const target = rows[0]
    if (target !== undefined) {
      next = items
        .filter((el) => Number(el.dataset.row) === target)
        .sort((a, b) => Math.abs(centre(a).x - at.x) - Math.abs(centre(b).x - at.x))[0]
    }
  }
  if (next) {
    e.preventDefault()
    next.focus()
    next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
}
