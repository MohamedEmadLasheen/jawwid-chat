import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Menu } from './Menu'

/**
 * jsdom has no layout, so the popover's box is stubbed. A menu anchored at the far edge of a phone ran 140px off
 * the screen ("⋯" on a profile, "Export" on a list header): its items could not be reached.
 */
const rect = (left: number, right: number, top = 100, bottom = 140): DOMRect =>
  ({ left, right, top, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}) }) as DOMRect

describe('Menu keeps itself on the screen', () => {
  const original = Element.prototype.getBoundingClientRect
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  })
  afterEach(() => {
    Element.prototype.getBoundingClientRect = original
    vi.restoreAllMocks()
  })

  const stub = (popover: DOMRect, flipped: DOMRect) => {
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.getAttribute('role') === 'menu') return this.classList.contains('menu__popover--start') ? flipped : popover
      return rect(330, 374)
    }
  }
  const items = [{ key: 'a', label: 'Edit', onSelect: () => undefined }]

  it('opens the other way when it would run past the screen edge', async () => {
    stub(rect(330, 530), rect(174, 374))
    render(<Menu label="More" items={items} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    const menu = await screen.findByRole('menu')
    expect(menu.className).toContain('menu__popover--start')
    expect(menu.className).not.toContain('menu__popover--end')
  })

  it('stays where it was put when it fits', async () => {
    stub(rect(20, 220), rect(20, 220))
    render(<Menu label="More" items={items} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    expect((await screen.findByRole('menu')).className).toContain('menu__popover--end')
  })

  it('an alignment asked for as "start" flips to "end" when that is the side with room', async () => {
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.getAttribute('role') === 'menu') return this.classList.contains('menu__popover--end') ? rect(10, 210) : rect(-80, 120)
      return rect(20, 60)
    }
    render(<Menu label="More" items={items} align="start" />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    expect((await screen.findByRole('menu')).className).toContain('menu__popover--end')
  })
})
