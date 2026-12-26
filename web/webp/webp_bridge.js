// The browser WebP encoder for the teacher portal (PD-90).
//
// Safari and every iPhone browser (WebKit) cannot encode WebP from a canvas: they answer a PNG. This loads libwebp
// (the same encoder Chrome uses, compiled to WebAssembly by @jsquash/webp 1.5.0, Apache-2.0, see LICENSE-jsquash-libwebp.txt)
// from this folder, only when the portal needs it. It needs `script-src 'wasm-unsafe-eval'` (WebAssembly only), which the
// /teacher/ policy already has. The bytes are made from pixels, so no photo metadata survives.
import factory from './webp_enc.js'

const defaults = {
  quality: 75, target_size: 0, target_PSNR: 0, method: 4, sns_strength: 50, filter_strength: 60, filter_sharpness: 0,
  filter_type: 1, partitions: 0, segments: 4, pass: 1, show_compressed: 0, preprocessing: 0, autofilter: 0,
  partition_limit: 0, alpha_compression: 1, alpha_filtering: 1, alpha_quality: 100, lossless: 0, exact: 0, image_hint: 0,
  emulate_jpeg_size: 0, thread_level: 0, low_memory: 0, near_lossless: 100, use_delta_palette: 0, use_sharp_yuv: 0,
}

let loading = null
function load() {
  loading ??= (async () => {
    const response = await fetch(new URL('./webp_enc.wasm', import.meta.url))
    if (!response.ok) throw new Error(`encoder file ${response.status}`)
    const compiled = await WebAssembly.compile(await response.arrayBuffer())
    return factory({
      noInitialRun: true,
      instantiateWasm: (imports, callback) => {
        const instance = new WebAssembly.Instance(compiled, imports)
        callback(instance)
        return instance.exports
      },
    })
  })().catch((e) => { loading = null; throw e })
  return loading
}

/** RGBA pixels (straight alpha) -> WebP bytes; throws when the encoder cannot load or run. */
export async function encodeWebp(rgba, width, height, quality) {
  const module = await load()
  const bytes = module.encode(rgba, width, height, {
    ...defaults,
    quality,
    alpha_quality: quality < 60 ? 80 : 100,
    method: 4,
    exact: 0, // drops the colour hidden under fully transparent pixels: smaller, nothing visible lost
  })
  if (!bytes) throw new Error('empty')
  return bytes
}
