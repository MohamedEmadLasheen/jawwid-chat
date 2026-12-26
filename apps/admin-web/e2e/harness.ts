/**
 * Test-only page: runs the REAL sticker drawing and export code (the same modules the maker uses) in a real browser and
 * reports what came out. Not part of the app build (index.html is the only entry).
 */
import '../src/features/chat/stickerFonts.css'
import { PLAIN_SHAPES, STICKER_FONTS, drawPhotoSticker, drawWordsSticker, ensureFont, exportSticker, plainArt } from '../src/features/chat/stickerRender'
import { browserEncodesWebp } from '../src/features/chat/stickerWebp'

export interface Report {
  ok: boolean
  reason?: string
  nativeWebp: boolean
  type?: string
  size?: number
  chunks?: string[]
  decodedWidth?: number
  decodedHeight?: number
  cornerAlpha?: number
  centreAlpha?: number
  bytes?: number[]
}

async function report(made: Awaited<ReturnType<typeof exportSticker>>): Promise<Report> {
  const nativeWebp = await browserEncodesWebp()
  if (!made.ok) return { ok: false, reason: made.reason, nativeWebp }
  const buf = new Uint8Array(await made.file.arrayBuffer())
  const chunks: string[] = []
  for (let i = 12; i + 8 <= buf.length; ) {
    chunks.push(String.fromCharCode(buf[i]!, buf[i + 1]!, buf[i + 2]!, buf[i + 3]!))
    const len = buf[i + 4]! | (buf[i + 5]! << 8) | (buf[i + 6]! << 16) | (buf[i + 7]! << 24)
    i += 8 + len + (len & 1)
  }
  const bmp = await createImageBitmap(made.file)
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  const ctx = c.getContext('2d')!
  ctx.drawImage(bmp, 0, 0)
  const alphaAt = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[3]!
  return {
    ok: true,
    nativeWebp,
    type: made.file.type,
    size: made.file.size,
    chunks,
    decodedWidth: bmp.width,
    decodedHeight: bmp.height,
    cornerAlpha: alphaAt(1, 1),
    centreAlpha: alphaAt(Math.floor(bmp.width / 2), Math.floor(bmp.height / 2)),
    bytes: Array.from(buf.slice(0, 16)),
  }
}

const font = (key = 'tajawal') => STICKER_FONTS.find((f) => f.key === key) ?? STICKER_FONTS[0]!

async function words(text: string, shape = 0, fontKey?: string): Promise<Report> {
  const f = font(fontKey)
  await ensureFont(f, text)
  const art = plainArt(PLAIN_SHAPES[shape])
  return report(await exportSticker((ctx, scale) => drawWordsSticker(ctx, { text, art, font: f, scale })))
}

/** A photo-like picture (smooth light, texture, a little sensor noise) at a phone camera's proportions. */
async function photo(text: string, width = 1600, height = 1200): Promise<Report> {
  const src = document.createElement('canvas')
  src.width = width
  src.height = height
  const sctx = src.getContext('2d')!
  const img = sctx.createImageData(width, height)
  let seed = 7
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const wave = Math.sin(x / 90) * 28 + Math.cos(y / 60) * 24
      const noise = (rnd() - 0.5) * 14
      img.data[i] = 120 + (x / width) * 110 + wave + noise
      img.data[i + 1] = 90 + (y / height) * 120 + wave * 0.6 + noise
      img.data[i + 2] = 160 - (x / width) * 80 + wave * 0.4 + noise
      img.data[i + 3] = 255
    }
  }
  sctx.putImageData(img, 0, 0)
  const bmp = await createImageBitmap(src)
  const f = font()
  await ensureFont(f, text)
  return report(
    await exportSticker((ctx, scale) =>
      drawPhotoSticker(ctx, { image: bmp, width, height, crop: { zoom: 1, cx: 0.5, cy: 0.5 }, text, font: f, scale }),
    ),
  )
}

Object.assign(window, { stickerHarness: { words, photo, browserEncodesWebp } })
document.title = 'ready'
