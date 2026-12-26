import { STICKER_SIZE } from './stickerMath'
import { OVERLAY_SIZE } from './stickerVideo'
import { PHOTO_TEXT_AREA, drawWords, drawPhotoSticker, exportSticker, type ExportResult, type StickerFont } from './stickerRender'

/** Words only on a transparent 512 square (the same look as the words on a photo sticker). Used live and for the overlay. */
export function drawVideoWords(ctx: CanvasRenderingContext2D, text: string, font: StickerFont): void {
  ctx.clearRect(0, 0, STICKER_SIZE, STICKER_SIZE)
  if (text.trim() === '') return
  drawWords(ctx, text.trim(), PHOTO_TEXT_AREA, font, '#ffffff', 72)
}

/** The 480 x 480 transparent PNG the server burns onto the clip; null when there are no words or the browser cannot make it. */
export async function makeOverlay(text: string, font: StickerFont): Promise<File | null> {
  if (text.trim() === '') return null
  const words = document.createElement('canvas')
  words.width = STICKER_SIZE
  words.height = STICKER_SIZE
  const wctx = words.getContext('2d')
  const out = document.createElement('canvas')
  out.width = OVERLAY_SIZE
  out.height = OVERLAY_SIZE
  const octx = out.getContext('2d')
  if (!wctx || !octx) return null
  drawVideoWords(wctx, text, font)
  octx.drawImage(words, 0, 0, OVERLAY_SIZE, OVERLAY_SIZE)
  const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/png'))
  return blob ? new File([blob], 'overlay.png', { type: 'image/png' }) : null
}

/** The still poster: the frame under the video's current time (already seeked), centre-cropped square, with the words. */
export function makePoster(video: HTMLVideoElement, text: string, font: StickerFont): Promise<ExportResult> {
  return exportSticker((ctx, scale) =>
    drawPhotoSticker(ctx, {
      image: video,
      width: video.videoWidth,
      height: video.videoHeight,
      crop: { zoom: 1, cx: 0.5, cy: 0.5 },
      text: text.trim(),
      font,
      scale,
    }),
  )
}

/** Move a video to `seconds` and wait until that frame is ready to draw. */
export function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - seconds) < 0.01 && video.readyState >= 2) return resolve()
    const done = () => {
      video.removeEventListener('seeked', done)
      resolve()
    }
    video.addEventListener('seeked', done)
    video.currentTime = seconds
    setTimeout(done, 3000)
  })
}

/** A picked video's length in ms. Some recorders write no length (Infinity): seeking far past the end makes the browser find it. */
export function readDuration(video: HTMLVideoElement): Promise<number> {
  return new Promise((resolve, reject) => {
    const finish = () => (Number.isFinite(video.duration) && video.duration > 0 ? resolve(Math.round(video.duration * 1000)) : reject(new Error('duration')))
    const onMeta = () => {
      if (video.duration === Infinity) {
        video.addEventListener('durationchange', () => {
          video.currentTime = 0
          finish()
        }, { once: true })
        video.currentTime = 1e101
      } else finish()
    }
    if (video.readyState >= 1) onMeta()
    else {
      video.addEventListener('loadedmetadata', onMeta, { once: true })
      video.addEventListener('error', () => reject(new Error('load')), { once: true })
    }
  })
}
