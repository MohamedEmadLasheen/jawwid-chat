/**
 * PD-90: the pure parts of making a sticker -- text that fits its area, the crop square, and the size ladder that
 * brings a WebP under the server's limit. No canvas here, so all of it is unit-tested; the drawing lives in
 * stickerRender.ts and needs a real browser.
 */

export const STICKER_SIZE = 512
/** The server's limit for one created sticker. */
export const STICKER_MAX_BYTES = 100 * 1024
export const STICKER_MAX_CHARACTERS = 120

export interface FittedText {
  lines: string[]
  fontPx: number
  /** false only when even the smallest size could not hold it (it is then broken by letters, never cut). */
  fits: boolean
}

/** Width in pixels of `text` at `fontPx`. The browser measures with the canvas; tests pass a fixed ruler. */
export type Measure = (text: string, fontPx: number) => number

/** Words kept whole where they fit; a word wider than a line is broken by letters (never cut off). */
export function wrapLines(text: string, maxWidth: number, fontPx: number, measure: Measure): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    const push = () => {
      if (line !== '') lines.push(line)
      line = ''
    }
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const tryLine = line === '' ? word : `${line} ${word}`
      if (measure(tryLine, fontPx) <= maxWidth) {
        line = tryLine
        continue
      }
      push()
      if (measure(word, fontPx) <= maxWidth) {
        line = word
        continue
      }
      // A single word wider than the line: break it by letters (never in the middle of a letter + its marks).
      let chunk = ''
      for (const cluster of splitClusters(word)) {
        if (chunk !== '' && measure(chunk + cluster, fontPx) > maxWidth) {
          lines.push(chunk)
          chunk = ''
        }
        chunk += cluster
      }
      line = chunk
    }
    push()
  }
  return lines
}

/** Letters with their diacritics attached, so a break never separates a mark from its letter. */
export function splitClusters(word: string): string[] {
  const out: string[] = []
  for (const ch of Array.from(word)) {
    if (out.length > 0 && /\p{M}/u.test(ch)) out[out.length - 1] += ch
    else out.push(ch)
  }
  return out
}

/**
 * The biggest font size (stepping down from `maxPx`) at which the wrapped text fits the area; never below `minPx`.
 * At the minimum the text is still wrapped (by letters if it must), so it is never cut -- `fits` says whether the
 * area was big enough.
 */
export function fitText(
  text: string,
  area: { w: number; h: number },
  measure: Measure,
  opts: { maxPx?: number; minPx?: number; step?: number; lineHeight?: number } = {},
): FittedText {
  const maxPx = opts.maxPx ?? 120
  const minPx = opts.minPx ?? 14
  const step = opts.step ?? 2
  const lineHeight = opts.lineHeight ?? 1.35
  const clean = text.trim()
  if (clean === '') return { lines: [], fontPx: maxPx, fits: true }
  let lastLines: string[] = []
  for (let px = maxPx; px >= minPx; px -= step) {
    const lines = wrapLines(clean, area.w, px, measure)
    lastLines = lines
    if (lines.length * px * lineHeight <= area.h && lines.every((l) => measure(l, px) <= area.w)) {
      return { lines, fontPx: px, fits: true }
    }
  }
  return { lines: lastLines, fontPx: minPx, fits: false }
}

export interface Crop {
  /** 1 = the whole short side; 3 = a third of it. */
  zoom: number
  /** Where the crop is centred, as fractions of the picture (0..1). */
  cx: number
  cy: number
}

/** The source square for a crop: always inside the picture. */
export function cropSquare(imgW: number, imgH: number, crop: Crop): { sx: number; sy: number; side: number } {
  const zoom = Math.min(Math.max(crop.zoom, 1), 8)
  const side = Math.min(imgW, imgH) / zoom
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(max, 0))
  return {
    sx: clamp(crop.cx * imgW - side / 2, imgW - side),
    sy: clamp(crop.cy * imgH - side / 2, imgH - side),
    side,
  }
}

/** One try at encoding: the picture's size inside the 512 canvas, and the WebP quality. */
export interface ExportAttempt {
  /** 1 = full; the drawing is shrunk towards the centre of the same 512 x 512 canvas. */
  scale: number
  quality: number
}

/** From best to smallest: quality first, then a smaller drawing at lower quality. */
export function exportAttempts(): ExportAttempt[] {
  const out: ExportAttempt[] = []
  for (const scale of [1, 0.9, 0.8, 0.7, 0.6]) {
    for (const quality of [0.92, 0.8, 0.65, 0.5, 0.35]) out.push({ scale, quality })
  }
  return out
}

/**
 * Walk the ladder until an encoding fits `limit` bytes. `encode` returns the bytes for one attempt (null when the
 * browser cannot encode WebP). Returns null when nothing fits or WebP is unavailable.
 */
export async function encodeWithinLimit(
  encode: (attempt: ExportAttempt) => Promise<Blob | null>,
  limit = STICKER_MAX_BYTES,
): Promise<{ blob: Blob; attempt: ExportAttempt } | null> {
  for (const attempt of exportAttempts()) {
    const blob = await encode(attempt)
    if (!blob) return null
    if (blob.type !== 'image/webp') return null // a browser that silently answers PNG cannot make a sticker
    if (blob.size <= limit) return { blob, attempt }
  }
  return null
}

/** Black or white, whichever reads against `hex`: the outline that keeps words readable on light and dark chats. */
export function outlineFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#ffffff'
  const n = parseInt(m[1]!, 16)
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
  return lum > 0.55 ? '#1b1b1b' : '#ffffff'
}

/** Pairs the boy / girl versions of one design so they sit side by side; ungrouped ones stand alone. */
export function groupVersions<T extends { group: string | null }>(items: T[]): T[][] {
  const out: T[][] = []
  const at = new Map<string, number>()
  for (const item of items) {
    if (item.group === null) {
      out.push([item])
      continue
    }
    const i = at.get(item.group)
    if (i === undefined) {
      at.set(item.group, out.length)
      out.push([item])
    } else out[i]!.push(item)
  }
  return out
}
