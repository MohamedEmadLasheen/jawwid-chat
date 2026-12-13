import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * A menu that would run past the bottom of its pane opens upwards (Menu.tsx adds `menu__popover--up`).
 * The base popover rule sits under `:root` in system.css, so the upward rule must be at least as specific:
 * with a bare class it lost, the popover kept both its top and bottom edges and collapsed to a 10px sliver
 * with its items spilling out -- the "⋯" on the last card of a phone's board looked dead.
 */
const system = readFileSync(join(__dirname, '../../core/theme/system.css'), 'utf8')

/** Every declaration block that sets `prop` for a selector, in file order. */
function rules(selector: RegExp, prop: string): Array<{ selector: string; at: number }> {
  const out: Array<{ selector: string; at: number }> = []
  const re = /([^{}]+)\{([^}]*)\}/g
  for (let m = re.exec(system); m; m = re.exec(system)) {
    const sel = m[1]!.trim().replace(/\/\*[\s\S]*?\*\//g, '').trim()
    if (selector.test(sel) && new RegExp(`(^|[;\\s])${prop}\\s*:`).test(m[2]!)) out.push({ selector: sel, at: m.index })
  }
  return out
}
const weight = (sel: string) => (sel.match(/:root/g)?.length ?? 0) + (sel.match(/\.[a-z_-]+/gi)?.length ?? 0)

describe('menu popover, opening upwards', () => {
  it('the upward rule is not out-ranked by the base popover rule that sets the top edge', () => {
    const base = rules(/^:root \.menu__popover$/, 'inset-block-start')
    const up = rules(/\.menu__popover--up$/, 'inset-block-end')
    expect(base.length).toBe(1)
    expect(up.length).toBeGreaterThan(0)
    const upRule = up[up.length - 1]!
    expect(weight(upRule.selector)).toBeGreaterThanOrEqual(weight(base[0]!.selector))
    expect(upRule.at).toBeGreaterThan(base[0]!.at)
  })

  it('the upward rule frees the top edge as well as setting the bottom one', () => {
    const up = rules(/\.menu__popover--up$/, 'inset-block-start')
    expect(up.length).toBeGreaterThan(0)
  })
})
