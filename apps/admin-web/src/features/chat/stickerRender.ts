import { STICKER_SIZE, cropSquare, encodeWithinLimit, fitText, outlineFor, textDirection, type Crop, type ExportAttempt, type Measure } from './stickerMath'
import type { StickerShape } from './stickerApi'
import { WebpEncoderError, canvasToWebp } from './stickerWebp'

/**
 * PD-90: drawing a sticker on a canvas and encoding it as a 512 x 512 transparent WebP. Re-encoding from pixels also
 * drops every piece of photo metadata (location, camera). This file needs a real browser (canvas, fonts, WebP
 * encoding); the decisions it takes are in stickerMath.ts and are unit-tested.
 */

export interface StickerFont {
  key: string
  nameAr: string
  family: string
  weight: 400 | 700
}

/** The six bundled fonts; the first is preselected. */
export const STICKER_FONTS: StickerFont[] = [
  { key: 'tajawal', nameAr: 'تجوال', family: 'Sticker Tajawal', weight: 700 },
  { key: 'amiri', nameAr: 'أميري', family: 'Sticker Amiri', weight: 700 },
  { key: 'aref', nameAr: 'عارف رقعة', family: 'Sticker Aref Ruqaa', weight: 700 },
  { key: 'rakkas', nameAr: 'رقّاص', family: 'Sticker Rakkas', weight: 400 },
  { key: 'katibeh', nameAr: 'كتيبة', family: 'Sticker Katibeh', weight: 400 },
  { key: 'harmattan', nameAr: 'حرمتان', family: 'Sticker Harmattan', weight: 700 },
]

/** A shape drawn in code: the two plain ones used until the artwork arrives (and when a shape's picture will not load). */
export interface PlainShape {
  id: string
  nameAr: string
  textArea: { x: number; y: number; w: number; h: number }
  textColor: string
  draw: (ctx: CanvasRenderingContext2D) => void
}

export const PLAIN_SHAPES: PlainShape[] = [
  {
    id: 'plain-card',
    nameAr: 'مستطيل',
    textArea: { x: 0.1, y: 0.22, w: 0.8, h: 0.56 },
    textColor: '#16324f',
    draw(ctx) {
      ctx.beginPath()
      ctx.roundRect(24, 96, 464, 320, 56)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.lineWidth = 10
      ctx.strokeStyle = '#16324f'
      ctx.stroke()
    },
  },
  {
    id: 'plain-bubble',
    nameAr: 'دائرة',
    textArea: { x: 0.16, y: 0.24, w: 0.68, h: 0.5 },
    textColor: '#4a3200',
    draw(ctx) {
      ctx.beginPath()
      ctx.ellipse(256, 256, 232, 212, 0, 0, Math.PI * 2)
      ctx.fillStyle = '#fff3c4'
      ctx.fill()
      ctx.lineWidth = 10
      ctx.strokeStyle = '#4a3200'
      ctx.stroke()
    },
  },
]

/** What a words-only sticker is drawn on: a ready server shape (its picture, loaded) or a plain one drawn in code. */
export type ShapeArt = { kind: 'plain'; shape: PlainShape } | { kind: 'image'; shape: StickerShape; image: CanvasImageSource }

export const plainArt = (shape: PlainShape = PLAIN_SHAPES[0]!): ShapeArt => ({ kind: 'plain', shape })

/** The fonts are only on the page when asked for: wait for the one in use (and the words' own glyphs) before drawing. */
export async function ensureFont(font: StickerFont, text: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  try {
    await document.fonts.load(`${font.weight} 48px "${font.family}"`, text || 'جَوِّد')
  } catch {
    // The system fallback draws instead; the sticker is still made.
  }
}

/** Loads a server shape's picture for the canvas. `crossOrigin` keeps the canvas exportable when the server allows it. */
export function loadShapeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('shape'))
    img.src = url
  })
}

export function drawWords(
  ctx: CanvasRenderingContext2D,
  text: string,
  area: { x: number; y: number; w: number; h: number },
  font: StickerFont,
  color: string,
  maxPx: number,
) {
  const box = { x: area.x * STICKER_SIZE, y: area.y * STICKER_SIZE, w: area.w * STICKER_SIZE, h: area.h * STICKER_SIZE }
  const measure: Measure = (t, px) => {
    ctx.font = `${font.weight} ${px}px "${font.family}"`
    return ctx.measureText(t).width
  }
  // English must not be laid out right-to-left (that moves its punctuation to the wrong end).
  ctx.direction = textDirection(text)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const fitted = fitText(text, box, measure, { maxPx, minPx: 14 })
  if (fitted.lines.length === 0) return
  const lineHeight = fitted.fontPx * 1.35
  const top = box.y + (box.h - lineHeight * fitted.lines.length) / 2 + lineHeight / 2
  ctx.font = `${font.weight} ${fitted.fontPx}px "${font.family}"`
  ctx.lineJoin = 'round'
  // An outline in the opposite tone keeps the words readable whatever the chat's background is.
  ctx.lineWidth = Math.max(3, fitted.fontPx / 8)
  ctx.strokeStyle = outlineFor(color)
  ctx.fillStyle = color
  fitted.lines.forEach((line, i) => {
    const y = top + i * lineHeight
    ctx.strokeText(line, box.x + box.w / 2, y)
    ctx.fillText(line, box.x + box.w / 2, y)
  })
}

/** Draws a words-only sticker; `scale` < 1 shrinks the whole drawing towards the centre (the size ladder). */
export function drawWordsSticker(
  ctx: CanvasRenderingContext2D,
  input: { text: string; art: ShapeArt; font: StickerFont; scale?: number },
): void {
  const s = input.scale ?? 1
  ctx.clearRect(0, 0, STICKER_SIZE, STICKER_SIZE)
  ctx.save()
  ctx.translate(STICKER_SIZE / 2, STICKER_SIZE / 2)
  ctx.scale(s, s)
  ctx.translate(-STICKER_SIZE / 2, -STICKER_SIZE / 2)
  const art = input.art
  if (art.kind === 'plain') art.shape.draw(ctx)
  else ctx.drawImage(art.image, 0, 0, STICKER_SIZE, STICKER_SIZE)
  const area = art.shape.textArea
  const color = art.shape.textColor
  drawWords(ctx, input.text, area, input.font, color, 110)
  ctx.restore()
}

export const PHOTO_TEXT_AREA = { x: 0.06, y: 0.74, w: 0.88, h: 0.2 }

/** Draws a photo sticker: the chosen square of the picture (transparency kept) and, optionally, words along the bottom. */
export function drawPhotoSticker(
  ctx: CanvasRenderingContext2D,
  input: { image: CanvasImageSource; width: number; height: number; crop: Crop; text: string; font: StickerFont; scale?: number },
): void {
  const s = input.scale ?? 1
  ctx.clearRect(0, 0, STICKER_SIZE, STICKER_SIZE)
  ctx.save()
  ctx.translate(STICKER_SIZE / 2, STICKER_SIZE / 2)
  ctx.scale(s, s)
  ctx.translate(-STICKER_SIZE / 2, -STICKER_SIZE / 2)
  const { sx, sy, side } = cropSquare(input.width, input.height, input.crop)
  ctx.drawImage(input.image, sx, sy, side, side, 0, 0, STICKER_SIZE, STICKER_SIZE)
  drawWords(ctx, input.text, PHOTO_TEXT_AREA, input.font, '#ffffff', 72)
  ctx.restore()
}

/** What `exportSticker` answers: the file, or the one reason it could not be made (each has its own message). */
export type ExportResult =
  | { ok: true; file: File }
  | { ok: false; reason: 'too-big' | 'encoder-load' | 'encoder-run' | 'canvas' }

/**
 * Draw with `draw(ctx, attempt.scale)` on a fresh 512 x 512 canvas and step quality / size down until the WebP is within
 * the server's limit. The WebP comes from the browser's own encoder, or from the bundled one where the browser has none
 * (Safari, every iPhone browser). A browser or encoder that cannot do it is never reported as "too big".
 * A picture the canvas refuses to export (cross-origin) is thrown to the caller, which can try another shape.
 */
export async function exportSticker(draw: (ctx: CanvasRenderingContext2D, scale: number) => void): Promise<ExportResult> {
  const canvas = document.createElement('canvas')
  canvas.width = STICKER_SIZE
  canvas.height = STICKER_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return { ok: false, reason: 'canvas' }
  let result
  try {
    result = await encodeWithinLimit(async (a: ExportAttempt) => {
      draw(ctx, a.scale)
      return canvasToWebp(canvas, a.quality)
    })
  } catch (e) {
    if (e instanceof WebpEncoderError) return { ok: false, reason: e.kind === 'load' ? 'encoder-load' : 'encoder-run' }
    throw e
  }
  if (!result.ok) return { ok: false, reason: result.reason === 'too-big' ? 'too-big' : 'encoder-run' }
  return { ok: true, file: new File([result.blob], 'sticker.webp', { type: 'image/webp' }) }
}
