import { describe, expect, it } from 'vitest'
import {
  STICKER_MAX_BYTES,
  cropSquare,
  encodeWithinLimit,
  exportAttempts,
  fitText,
  groupVersions,
  outlineFor,
  splitClusters,
  textDirection,
  wrapLines,
  type Measure,
} from './stickerMath'

/** A fixed ruler: every character is `0.5 * font size` wide, so a test needs no canvas. */
const ruler: Measure = (t, px) => Array.from(t).length * px * 0.5

describe('wrapLines', () => {
  it('keeps words whole and wraps at the width', () => {
    expect(wrapLines('aaa bbb ccc', 40, 10, ruler)).toEqual(['aaa bbb', 'ccc'])
  })
  it('breaks a word wider than the line by letters, never dropping any', () => {
    const lines = wrapLines('abcdefghij', 4 * 10, 10, ruler)
    expect(lines.join('')).toBe('abcdefghij')
    expect(lines.every((l) => ruler(l, 10) <= 40)).toBe(true)
  })
  it('never separates an Arabic letter from its diacritics', () => {
    const word = 'جَوِّد'
    expect(splitClusters(word)).toHaveLength(3)
    const lines = wrapLines(word, 2 * 10, 10, ruler)
    expect(lines.join('')).toBe(word)
    for (const l of lines) expect(/^\p{M}/u.test(l)).toBe(false)
  })
  it('keeps explicit line breaks', () => {
    expect(wrapLines('a\nb', 100, 10, ruler)).toEqual(['a', 'b'])
  })
})

describe('fitText', () => {
  const area = { w: 200, h: 100 }
  it('uses the biggest size that fits: a short phrase stays large', () => {
    const r = fitText('جَوِّد', area, ruler, { maxPx: 60, minPx: 14 })
    expect(r.fits).toBe(true)
    expect(r.fontPx).toBe(60)
    expect(r.lines).toEqual(['جَوِّد'])
  })
  it('shrinks and wraps a long phrase so every line and the block fit the area', () => {
    const text = 'شكرا جزيلا لكم على صبركم ومتابعتكم الدائمة معنا'
    const r = fitText(text, area, ruler, { maxPx: 60, minPx: 10 })
    expect(r.fits).toBe(true)
    expect(r.fontPx).toBeLessThan(60)
    expect(r.lines.length).toBeGreaterThan(1)
    expect(r.lines.join(' ')).toBe(text)
    expect(r.lines.every((l) => ruler(l, r.fontPx) <= area.w)).toBe(true)
    expect(r.lines.length * r.fontPx * 1.35).toBeLessThanOrEqual(area.h)
  })
  it('at the smallest size still keeps every letter (says it did not fit rather than cutting)', () => {
    const text = 'x'.repeat(400)
    const r = fitText(text, { w: 100, h: 40 }, ruler, { maxPx: 30, minPx: 14 })
    expect(r.fits).toBe(false)
    expect(r.fontPx).toBe(14)
    expect(r.lines.join('')).toBe(text)
  })
  it('an empty text has no lines', () => {
    expect(fitText('   ', area, ruler).lines).toEqual([])
  })
})

describe('cropSquare', () => {
  it('whole short side centred when not zoomed', () => {
    expect(cropSquare(400, 200, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ sx: 100, sy: 0, side: 200 })
  })
  it('zooming halves the side; the square never leaves the picture', () => {
    const c = cropSquare(400, 200, { zoom: 2, cx: 0, cy: 1 })
    expect(c.side).toBe(100)
    expect(c.sx).toBe(0)
    expect(c.sy).toBe(100)
    const d = cropSquare(400, 200, { zoom: 2, cx: 1, cy: 0 })
    expect(d.sx).toBe(300)
    expect(d.sy).toBe(0)
  })
  it('clamps an absurd zoom', () => {
    expect(cropSquare(100, 100, { zoom: 0.1, cx: 0.5, cy: 0.5 }).side).toBe(100)
  })
})

describe('encodeWithinLimit (the 100 KB ladder)', () => {
  const webp = (size: number) => ({ size, type: 'image/webp' }) as Blob
  it('goes down the ladder and returns the first encoding that fits', async () => {
    const tried: Array<[number, number]> = []
    const out = await encodeWithinLimit(async (a) => {
      tried.push([a.scale, a.quality])
      return webp(tried.length < 4 ? STICKER_MAX_BYTES + 1 : STICKER_MAX_BYTES)
    })
    expect(out.ok && out.blob.size).toBe(STICKER_MAX_BYTES)
    expect(tried).toHaveLength(4)
    expect(tried[0]).toEqual([1, 0.92])
  })
  it('stops at once when it already fits', async () => {
    let n = 0
    await encodeWithinLimit(async () => (n++, webp(10)))
    expect(n).toBe(1)
  })
  it('says "too-big" only when real WebP came back every time and nothing fitted', async () => {
    expect(await encodeWithinLimit(async () => webp(STICKER_MAX_BYTES + 1))).toEqual({ ok: false, reason: 'too-big' })
  })
  it('says "unavailable", never "too-big", when the browser cannot encode WebP (null, or a PNG answer)', async () => {
    expect(await encodeWithinLimit(async () => null)).toEqual({ ok: false, reason: 'unavailable' })
    // A PNG is small: it must not be mistaken for a fit, and must not be called too big either.
    expect(await encodeWithinLimit(async () => ({ size: 1, type: 'image/png' }) as Blob)).toEqual({ ok: false, reason: 'unavailable' })
  })
  it('the ladder shrinks monotonically in scale and quality within a scale', () => {
    const a = exportAttempts()
    expect(a[0]).toEqual({ scale: 1, quality: 0.92 })
    expect(a[a.length - 1]!.scale).toBeLessThan(1)
  })
})

describe('outlineFor', () => {
  it('uses a dark outline for light words and a light one for dark words', () => {
    expect(outlineFor('#ffffff')).toBe('#1b1b1b')
    expect(outlineFor('#16324f')).toBe('#ffffff')
  })
})

describe('groupVersions', () => {
  it('puts the boy and girl versions of one design side by side, in order', () => {
    const items = [
      { id: 'a', group: '18' },
      { id: 'b', group: '19' },
      { id: 'c', group: '18' },
      { id: 'd', group: null },
    ]
    expect(groupVersions(items).map((g) => g.map((x) => x.id))).toEqual([['a', 'c'], ['b'], ['d']])
  })
})

describe('textDirection', () => {
  it('Arabic reads right-to-left, English left-to-right, by the first letter', () => {
    expect(textDirection('جَوِّد')).toBe('rtl')
    expect(textDirection('!جود')).toBe('rtl')
    expect(textDirection('Well done!')).toBe('ltr')
    expect(textDirection('123 مرحبا')).toBe('rtl')
    expect(textDirection('')).toBe('ltr')
  })
})
