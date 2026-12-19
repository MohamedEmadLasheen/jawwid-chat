import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A sheet or dialog must scroll on its own on a phone. Three things keep it from getting stuck there:
 * the page behind it is locked while it is open (a touch inside a fixed sheet that sits in a scrolling page
 * would otherwise scroll the page, and the sheet looks frozen), its own scroll does not chain out to the page,
 * and its height follows the visible screen (`dvh`), not the tall one (`vh`) that Safari reports with the address bar hidden.
 */
const system = readFileSync(join(__dirname, '../../core/theme/system.css'), 'utf8')
const block = (selector: string) => {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
  return re.exec(system)?.[2] ?? ''
}

describe('dialogs and sheets on a phone', () => {
  it('lock the scrolling page behind them while open', () => {
    expect(system).toMatch(/\.page:has\(\.dialog-backdrop\)\s*\{[^}]*overflow:\s*hidden/)
  })

  it('keep their own scroll to themselves', () => {
    expect(block('.dialog')).toMatch(/overscroll-behavior:\s*contain/)
  })

  it('size to the visible screen, with vh only as the fallback', () => {
    const dialog = block('.dialog')
    expect(dialog).toMatch(/max-block-size:\s*86dvh/)
    expect(dialog.indexOf('86vh')).toBeGreaterThanOrEqual(0)
    expect(dialog.indexOf('86vh')).toBeLessThan(dialog.indexOf('86dvh'))
  })
})
