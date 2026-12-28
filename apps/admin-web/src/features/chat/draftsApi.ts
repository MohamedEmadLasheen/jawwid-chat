import { api } from '@/core/api/client'
import type { UploadedAttachment } from './chatApi'

/**
 * Message drafts (المسودة, PD-94): the client of docs/engineering/message-drafts.md.
 * The server decides who sees which draft; this module only asks and renders what it is given.
 */

export interface DraftAttachment {
  id: string
  kind: 'image' | 'video' | 'voice' | 'file' | string
  mimeType: string
  byteSize: number
  durationMs: number | null
  originalName: string | null
  width: number | null
  height: number | null
  url: string | null
  thumbnailUrl: string | null
}

export interface MessageDraft {
  id: string
  conversationId: string
  ownerId: string
  ownerName: string | null
  mine: boolean
  rev: number
  text: string | null
  attachments: DraftAttachment[]
  replyToMessageId: string | null
  visibility: 'customer' | 'internal'
  mentions: unknown[] | null
  updatedAt: string
  updatedById: string | null
}

/** One attachment in a save: keep an existing one by id, or add an uploaded one. */
export type DraftAttachmentInput = { id: string } | UploadedAttachment

export interface DraftSaveInput {
  text?: string
  attachments?: DraftAttachmentInput[]
  replyToMessageId?: string | null
  visibility?: 'customer' | 'internal'
  mentions?: unknown[]
  baseRev?: number
}

export interface DraftSaveResult {
  draft: MessageDraft
  merged: boolean
}

const base = '/message-drafts'

export const draftsApi = {
  /** Drafts I may see in one chat; with no id, every chat of my list. */
  async list(conversationId?: string): Promise<MessageDraft[]> {
    const res = await api.get<{ items?: MessageDraft[] } | null>(base, conversationId ? { conversationId } : undefined)
    return Array.isArray(res?.items) ? res!.items! : []
  },
  saveOwn: (conversationId: string, input: DraftSaveInput) =>
    api.put<DraftSaveResult>(`${base}/conversation/${encodeURIComponent(conversationId)}`, input),
  saveItem: (id: string, input: DraftSaveInput) => api.put<DraftSaveResult>(`${base}/item/${encodeURIComponent(id)}`, input),
  remove: (id: string, rev: number) => api.delete<{ ok: true }>(`${base}/item/${encodeURIComponent(id)}`, { rev }),
  send: (id: string, rev?: number) =>
    api.post<{ ok: true; messageId: string }>(`${base}/item/${encodeURIComponent(id)}/send`, rev === undefined ? {} : { rev }),
}

export const draftKeys = {
  all: ['chat', 'drafts'] as const,
  /** Every chat's drafts: the chat list's previews. */
  overview: ['chat', 'drafts', 'overview'] as const,
  conversation: (id: string) => ['chat', 'drafts', 'conversation', id] as const,
}

/** The first words of a draft for the chat list: its text, else a photo or recording mark. */
export function draftPreview(
  d: Pick<MessageDraft, 'text' | 'attachments'>,
  words: { photo: string; voice: string; video: string; file: string },
  max = 60,
): string {
  const text = (d.text ?? '').replace(/\s+/g, ' ').trim()
  if (text) return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
  const kind = d.attachments[0]?.kind
  if (kind === 'voice') return words.voice
  if (kind === 'image') return words.photo
  if (kind === 'video') return words.video
  return d.attachments.length > 0 ? words.file : ''
}

/**
 * What the chat list shows for one chat: my own draft wins (it is the one I would carry on), else the newest of a
 * colleague's. The prefix is the caller's wording.
 */
export function listDraftOf(drafts: readonly MessageDraft[]): { draft: MessageDraft; mine: boolean } | null {
  const mine = drafts.find((d) => d.mine)
  if (mine) return { draft: mine, mine: true }
  const others = drafts.filter((d) => !d.mine).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return others[0] ? { draft: others[0], mine: false } : null
}
