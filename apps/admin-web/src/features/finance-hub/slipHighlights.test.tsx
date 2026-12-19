import { describe, expect, it, vi } from 'vitest'
import type { SlipLine } from '@/features/payroll-engine/api'
import { renderSlipImage } from './slipImage'
import { slipHighlights } from './slipRows'

const tx = (p: { ar: string }) => p.ar
const L = (key: SlipLine['key'], amountMinor: number): SlipLine => ({ key, sign: 1, amountMinor, detail: {} })

describe('slip highlights (KPI added / grant added)', () => {
  it('none without a KPI or bonus line (name requests, awards and base do not count)', () => {
    expect(slipHighlights({ lines: [L('base', 5), L('hours', 5), L('name_request', 5), L('sales_commission', 5)] }, tx)).toEqual([])
  })
  it('KPI only, grant only, both: each with the summed amount', () => {
    expect(slipHighlights({ lines: [L('kpi', 4000)] }, tx)).toEqual([{ key: 'kpi', label: 'تم إضافة KPIs لحضرتك', amountMinor: 4000 }])
    expect(slipHighlights({ lines: [L('bonus', 100), L('bonus', 250)] }, tx)).toEqual([{ key: 'grant', label: 'تم إضافة منحة لحضرتك', amountMinor: 350 }])
    expect(slipHighlights({ lines: [L('kpi', 4000), L('bonus', 100)] }, tx).map((h) => h.key)).toEqual(['kpi', 'grant'])
  })
})

/** A canvas that only records what is drawn. */
function fakeDoc() {
  const texts: string[] = []
  const ctx = new Proxy({ measureText: (s: string) => ({ width: s.length * 8 }), fillText: (s: string) => texts.push(s), scale: vi.fn() } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
    set: (t, k: string, v) => ((t[k] = v), true),
  })
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (cb: (b: Blob) => void) => cb(new Blob(['x'])) }
  return { doc: { createElement: () => canvas } as unknown as Document, texts }
}
const base = { rtl: true, brand: 'جَوِّد', title: 't', name: 'n', sub: 's', rows: [{ label: 'row', calc: null, amountText: '1', negative: false }], totals: [{ label: 'net', text: '9' }], notes: [] }

describe('the payslip image', () => {
  it('draws the highlighted lines apart from the rows, with their amounts', async () => {
    const { doc, texts } = fakeDoc()
    await renderSlipImage({ ...base, highlights: [{ label: 'تم إضافة KPIs لحضرتك', amountText: '+40.00 EGP' }, { label: 'تم إضافة منحة لحضرتك', amountText: '+50.00 EGP' }] }, doc)
    expect(texts).toEqual(expect.arrayContaining(['تم إضافة KPIs لحضرتك', '+40.00 EGP', 'تم إضافة منحة لحضرتك', '+50.00 EGP']))
    expect(texts.indexOf('row')).toBeLessThan(texts.indexOf('تم إضافة KPIs لحضرتك'))
    expect(texts.indexOf('تم إضافة منحة لحضرتك')).toBeLessThan(texts.indexOf('net'))
  })
  it('draws none without them', async () => {
    const { doc, texts } = fakeDoc()
    await renderSlipImage({ ...base, highlights: [] }, doc)
    expect(texts.join('|')).not.toContain('لحضرتك')
  })
})
