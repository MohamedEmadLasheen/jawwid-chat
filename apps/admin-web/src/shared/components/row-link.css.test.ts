import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A row whose "open" link is stretched over the whole row (`.row-actions2__open > a::after`, absolute, inset 0) must be a
 * positioned box, or the link covers the nearest positioned ancestor instead: the whole page. On New students that was the
 * entered family's "Open parent" link, so a tap on ANY student card opened that family's parent page.
 * Every container that renders such a row is listed in the one rule that positions it.
 */
const css = readFileSync(resolve(__dirname, '../../core/theme/system.css'), 'utf8')
const rule = css.split('\n').find((l) => /:has\(> \* \.row-actions2--reveal/.test(l)) ?? ''
const containers = rule.match(/:is\(([^)]*)\)/)?.[1] ?? ''

describe('rows with a stretched open link', () => {
  it.each(['tr', 'li', '.rowx', '.ef-row'])('%s is positioned, so its link covers only that row', (sel) => {
    expect(containers.split(',').map((s) => s.trim())).toContain(sel)
    expect(rule).toMatch(/position:\s*relative/)
  })
})

describe('the controls inside such a row stay above its stretched link', () => {
  const lift = css.split('\n').find((l) => /:has\(\.row-actions2--reveal\) :is\(a, button/.test(l)) ?? ''
  it('lists .ef-row, so the code-copy button in an entered family is not swallowed by "Open parent"', () => {
    expect(lift.match(/:is\(([^)]*)\)/)?.[1]).toContain('.ef-row')
    expect(lift).toMatch(/z-index:\s*1/)
  })
})
