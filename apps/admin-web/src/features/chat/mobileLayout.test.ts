import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Owner, 2026-12-22: the archive tabs and the who-reacted list must work on a PHONE (his screenshots are Admin Web in an
 * iPhone browser). jsdom has no layout, so the rules that make them fit are pinned here; the real-browser check at 320, 375
 * and 390 px (no sideways scroll, tabs in two equal columns, list as a full-width bottom sheet) was run with Chromium.
 */
// The test runner drops CSS imports (css: false), so the stylesheet is read as text from the app folder.
const css = readFileSync(resolve(process.cwd(), 'src/features/chat/chat.css'), 'utf8')

describe('narrow screens', () => {
  it('the two archive tabs share one row in equal columns instead of scrolling sideways', () => {
    expect(css).toMatch(/\.cw-archive-tabs \.seg\s*\{[^}]*grid-template-columns:\s*1fr 1fr/)
    expect(css).toMatch(/\.cw-archive-tabs \.seg\s*\{[^}]*overflow-x:\s*visible/)
    expect(css).toMatch(/\.cw-archive-tabs \.seg__item\s*\{[^}]*min-inline-size:\s*0[^}]*white-space:\s*normal/)
  })
  it('on a phone the who-reacted list is a full-width sheet from the bottom edge, with thumb-sized rows', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 639px)', css.indexOf('Who reacted: on a phone')))
    expect(phone).toMatch(/\.dialog-backdrop:has\(\.cw-who\)\s*\{[^}]*place-items:\s*end stretch/)
    expect(phone).toMatch(/\.dialog:has\(\.cw-who\)\s*\{[^}]*inline-size:\s*100%/)
    expect(css).toMatch(/\.cw-who__row\s*\{\s*min-block-size:\s*44px/)
  })
})
