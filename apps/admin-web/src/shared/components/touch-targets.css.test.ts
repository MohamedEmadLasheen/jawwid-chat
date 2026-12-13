import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * On a phone a control a finger has to hit is at least 44px each way. These were measured smaller in a real phone
 * viewport (the brand link 24px, "Back" and "View all" links 24-25px, the people's names in lists 21-27px,
 * the schedule's view switch 30px, tabs 27px wide). The rule is in the phone block of system.css.
 */
const system = readFileSync(join(__dirname, '../../core/theme/system.css'), 'utf8')
const marker = '/* ===== touch targets (phone) ===== */'
const block = system.includes(marker) ? system.slice(system.indexOf(marker)) : ''

const NEED_HEIGHT = ['.topbar__brand', '.mast__back', '.card__link', '.org-person', '.rw-name', '.tsx-name', '.sc-jump__button']
const NEED_WIDTH = ['.seg__item', '.tasks__tab', '.studio-tab']

describe('touch targets on a phone', () => {
  it('has its own labelled block, inside the phone breakpoint', () => {
    expect(block).not.toBe('')
    expect(block).toMatch(/@media \(max-width: 767px\)/)
  })

  it.each(NEED_HEIGHT)('%s is at least 44px tall', (selector) => {
    expect(block).toContain(selector)
    expect(block).toMatch(/min-block-size:\s*44px/)
  })

  it.each(NEED_WIDTH)('%s is at least 44px wide', (selector) => {
    expect(block).toContain(selector)
    expect(block).toMatch(/min-inline-size:\s*44px/)
  })
})
