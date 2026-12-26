import { api } from '@/core/api/client'

/** PD-90: one sticker as the server lists it (library, favourites, most used, My stickers). */
export interface StickerItem {
  id: string
  kind: 'library' | 'user'
  /** Ties the boy / girl / both versions of one design together (`18`, `18-f`, `18-b`). */
  group: string | null
  version: 'boy' | 'girl' | 'both' | null
  text: string | null
  thumbUrl: string
  url: string
  width: number
  height: number
  favourite: boolean
  /** Video stickers: the clip (the still `thumbUrl` / `url` stays the poster). Older servers omit it. */
  video?: { url: string; durationMs: number; hasAudio: boolean; byteSize: number } | null
}

export interface StickerSectionInfo {
  id: string
  slug: string
  nameAr: string
  count: number
}

/** A ready shape for words-only stickers; `textArea` is in fractions of the 512 picture. */
export interface StickerShape {
  id: string
  key: string
  nameAr: string | null
  url: string
  textArea: { x: number; y: number; w: number; h: number }
  textColor: string
}

export interface StickerHome {
  /** false = the feature is off for this account: no sticker button at all. */
  enabled: boolean
  favourites: StickerItem[]
  mostUsed: StickerItem[]
  mine: StickerItem[]
  sections: StickerSectionInfo[]
  shapes: StickerShape[]
}

export interface StickerSection {
  id: string
  nameAr: string
  stickers: StickerItem[]
}

export const stickerKeys = {
  all: ['chat', 'stickers'] as const,
  home: ['chat', 'stickers', 'home'] as const,
  section: (id: string) => ['chat', 'stickers', 'section', id] as const,
}

const one = (id: string) => `/stickers/${encodeURIComponent(id)}`

export const stickerApi = {
  home: () => api.get<StickerHome>('/stickers/home'),
  section: (sectionId: string) => api.get<StickerSection>(`/stickers/library/${encodeURIComponent(sectionId)}`),
  favourite: (id: string, on: boolean) => (on ? api.post<{ ok: true }>(`${one(id)}/favourite`) : api.delete<{ ok: true }>(`${one(id)}/favourite`)),
  removeMine: (id: string) => api.delete<{ ok: true }>(one(id)),
  /** "حفظ الستيكر": a sticker received in a chat, into My stickers. */
  save: (messageId: string) => api.post<unknown>('/stickers/save', { messageId }),
}
