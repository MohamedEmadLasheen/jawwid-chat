import wasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url'

/**
 * PD-90: encoding the sticker canvas as WebP in EVERY browser.
 *
 * Chrome, Edge and Firefox encode WebP themselves (`canvas.toBlob('image/webp')`). Safari and every iPhone browser (they
 * all run WebKit) cannot: they quietly answer a PNG instead. So this tries the browser's own encoder first, once, and when
 * it does not really produce WebP it uses libwebp (the same encoder Chrome uses) compiled to WebAssembly and shipped with
 * the app. Either way the bytes are made from pixels, so the file carries no photo metadata (no location, no camera).
 *
 * The WebAssembly path needs `script-src 'wasm-unsafe-eval'` in the page's security policy (WebAssembly only; not eval,
 * not inline script). It is downloaded only when the browser's own encoder fails.
 */

/** Why the encoder could not run: the file with the encoder would not load, or it ran and failed. */
export class WebpEncoderError extends Error {
  constructor(readonly kind: 'load' | 'run', cause?: unknown) {
    super(kind === 'load' ? 'webp encoder did not load' : 'webp encoder failed', { cause })
    this.name = 'WebpEncoderError'
  }
}

let nativeProbe: Promise<boolean> | null = null

/** Does this browser's canvas really encode WebP? (Asked once: a 1 x 1 canvas; a PNG answer means no.) */
export function browserEncodesWebp(): Promise<boolean> {
  nativeProbe ??= new Promise<boolean>((resolve) => {
    try {
      const c = document.createElement('canvas')
      c.width = 1
      c.height = 1
      c.toBlob((b) => resolve(!!b && b.type === 'image/webp'), 'image/webp', 0.9)
    } catch {
      resolve(false)
    }
  })
  return nativeProbe
}

/** Test hook: forget what was learnt about the browser and the encoder. */
export function resetWebpEncoder(): void {
  nativeProbe = null
  wasmEncoder = null
}

interface WasmWebp {
  encode(data: BufferSource, width: number, height: number, options: Record<string, number>): Uint8Array | null
}
type EncodeOptions = Record<string, number>

let wasmEncoder: Promise<{ module: WasmWebp; defaults: EncodeOptions }> | null = null

function loadWasmEncoder() {
  wasmEncoder ??= (async () => {
    try {
      const [factory, utils, meta] = await Promise.all([
        import('@jsquash/webp/codec/enc/webp_enc.js'),
        import('@jsquash/webp/utils.js'),
        import('@jsquash/webp/meta.js'),
      ])
      const response = await fetch(wasmUrl)
      if (!response.ok) throw new Error(`encoder file ${response.status}`)
      const compiled = await WebAssembly.compile(await response.arrayBuffer())
      const module = (await utils.initEmscriptenModule(factory.default, compiled)) as unknown as WasmWebp
      return { module, defaults: meta.defaultOptions as unknown as EncodeOptions }
    } catch (e) {
      wasmEncoder = null // a dropped connection is retried on the next try, not remembered
      throw new WebpEncoderError('load', e)
    }
  })()
  return wasmEncoder
}

/**
 * The canvas as a WebP blob at `quality` (0..1). Null only when the browser's own encoder was asked and gave nothing;
 * a WebAssembly failure throws WebpEncoderError (so the maker can say what went wrong).
 */
export async function canvasToWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  if (await browserEncodesWebp()) {
    return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', quality))
  }
  const { module, defaults } = await loadWasmEncoder()
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // A picture the browser will not let us read back (cross-origin) throws a SecurityError here, left as it is.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  try {
    // exact: 0 lets the encoder drop the colour hidden under fully transparent pixels (smaller, no loss anyone can see).
    const bytes = module.encode(pixels.data, pixels.width, pixels.height, {
      ...defaults,
      quality: Math.round(quality * 100),
      alpha_quality: quality < 0.6 ? 80 : 100,
      method: 4,
      exact: 0,
    })
    if (!bytes) throw new Error('empty')
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/webp' })
  } catch (e) {
    throw new WebpEncoderError('run', e)
  }
}
