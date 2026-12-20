import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The Android scroll trap (2026-12-20): a board with `overscroll-behavior: contain` swallows a vertical swipe even when it only
 * scrolls sideways, so the page could not be scrolled on Chrome / the Android WebView. A real touch test needs a device; this
 * guards the rule that fixes it, and that iOS (`-webkit-touch-callout`) and the mouse (`pointer: coarse`) are left out of it.
 */
describe('schedule boards on touch screens', () => {
  const css = readFileSync(join(__dirname, 'schedule.css'), 'utf8')
  it('lets a vertical swipe on a board reach the page on non-iOS touch screens, keeping sideways contained', () => {
    const m = /@media \(pointer: coarse\) \{\s*@supports not \(-webkit-touch-callout: none\) \{([^}]*)\}/.exec(css)
    expect(m).not.toBeNull()
    expect(m![1]).toContain('.sc-db')
    expect(m![1]).toMatch(/overscroll-behavior-x:\s*contain/)
    expect(m![1]).toMatch(/overscroll-behavior-y:\s*auto/)
  })
})
