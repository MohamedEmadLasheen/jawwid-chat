import { api } from '@/core/api/client'
import { chatApi, type UploadedAttachment } from './chatApi'

/**
 * PD-90 video stickers, client side: the pure decisions (the 6 s window, the recorder format, the send payload) and the
 * two calls (upload the original, ask the server to convert it). The server is the only thing that makes the real clip.
 */

export const CLIP_MAX_MS = 6000
/** The server's existing chat video limit. */
export const CLIP_MAX_SOURCE_BYTES = 100 * 1024 * 1024
export const OVERLAY_SIZE = 480

/** What POST /stickers/video returns: the converted clip, ready to be attached to the sticker message. */
export interface StickerClip {
  objectKey: string
  mimeType: string
  byteSize: number
  durationMs: number
  width: number
  height: number
  hasAudio: boolean
}

/** A clip longer than 6 s needs the person to choose the part they like. */
export const needsTrim = (durationMs: number): boolean => durationMs > CLIP_MAX_MS

/** The start of the 6 s window, kept inside the video (and at 0 for a clip that already fits). */
export function clampStart(startMs: number, durationMs: number): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(durationMs)) return 0
  const last = Math.max(0, durationMs - CLIP_MAX_MS)
  return Math.round(Math.min(Math.max(startMs, 0), last))
}

/** Where the window ends (never past the video, never longer than 6 s). */
export function windowEnd(startMs: number, durationMs: number): number {
  const start = clampStart(startMs, durationMs)
  return Math.min(durationMs, start + CLIP_MAX_MS)
}

/** Seconds as a short label, one decimal ("2.5"). */
export const seconds = (ms: number): string => (Math.round(ms / 100) / 10).toString()

/** The recorder formats we would like, best first: MP4 plays everywhere (Safari), WebM is what Chrome makes; the server converts either. */
export const RECORDER_MIMES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']

export function pickRecorderMime(isSupported: ((mime: string) => boolean) | undefined): string | undefined {
  if (!isSupported) return undefined
  return RECORDER_MIMES.find((m) => {
    try {
      return isSupported(m)
    } catch {
      return false
    }
  })
}

const BY_EXTENSION: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }

/**
 * The storage signs the exact content type and allows only `video/mp4|quicktime|webm`: a recorder's
 * "video/webm;codecs=vp9,opus" and a phone's empty type are made plain here. Anything else is refused (null).
 */
export function normalizeVideoFile(file: File): File | null {
  let type = (file.type || '').split(';')[0]!.trim().toLowerCase()
  if (!type) type = BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? ''
  if (type === 'video/x-m4v') type = 'video/mp4'
  if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(type)) return null
  if (type === file.type) return file
  return new File([file], file.name, { type, lastModified: file.lastModified })
}

/** The converted clip as the message attachment the server expects next to the poster. */
export function clipAttachment(clip: StickerClip): UploadedAttachment {
  return { kind: 'video', objectKey: clip.objectKey, mimeType: clip.mimeType, byteSize: clip.byteSize, durationMs: clip.durationMs, width: clip.width, height: clip.height }
}

/** The attachments of the send: exactly the still poster first, then the clip. */
export function stickerSendAttachments(poster: UploadedAttachment[] | undefined, clip: StickerClip | undefined): UploadedAttachment[] | undefined {
  if (!clip) return poster
  return [...(poster ?? []), clipAttachment(clip)]
}

/** What the maker hands the composer for a video sticker: the poster WebP, the words, the converted clip. */
export function videoStickerSend(input: { poster: File; body: string; clip: StickerClip; visibility: 'customer' | 'internal' }) {
  return {
    body: input.body.trim(),
    visibility: input.visibility,
    files: [input.poster],
    mentions: [] as never[],
    sticker: { create: true as const },
    clip: input.clip,
  }
}

/** Upload the original (and the words overlay), then have the server make the clip. Throws if anything is refused. */
export async function convertClip(input: {
  conversationId: string
  visibility: 'customer' | 'internal'
  original: File
  startMs: number
  overlay?: File | null
}): Promise<StickerClip> {
  const original = await chatApi.upload(input.conversationId, input.original, input.visibility)
  const overlay = input.overlay ? await chatApi.upload(input.conversationId, input.overlay, input.visibility) : null
  return api.post<StickerClip>('/stickers/video', {
    conversationId: input.conversationId,
    objectKey: original.objectKey,
    startMs: Math.round(input.startMs),
    ...(overlay ? { overlayObjectKey: overlay.objectKey } : {}),
  })
}
