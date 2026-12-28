import type { DraftAttachmentInput } from './draftsApi'

/**
 * The device's own copy of what is being written (PD-94): per account, per chat. It is what keeps text alive when the
 * tab is closed or the internet drops, until the server has it. It holds text only: a photo or recording that was
 * not uploaded yet cannot live here.
 *
 * Signing out drops all of it (`clearLocalDrafts`); the drafts themselves stay on the server.
 */

export const DRAFT_KEY_PREFIX = 'jawwid.admin.draft.'

export interface DraftSnapshot {
  text: string
  replyToMessageId: string | null
  visibility: 'customer' | 'internal'
  mentions: unknown[]
  attachments: DraftAttachmentInput[]
}

export interface LocalDraft {
  snapshot: DraftSnapshot
  /** The server revision this copy was made from; 0 = this device never saw the draft on the server. */
  baseRev: number
  /** The server's id for this draft, once known. */
  draftId: string | null
  /** Typed here and not yet saved on the server. */
  dirty: boolean
  savedAt: number
}

const key = (accountId: string, conversationId: string) => `${DRAFT_KEY_PREFIX}${accountId}.${conversationId}`

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

export function readLocalDraft(accountId: string, conversationId: string): LocalDraft | null {
  const s = storage()
  if (!s) return null
  try {
    const raw = s.getItem(key(accountId, conversationId))
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<LocalDraft>
    if (!v || typeof v !== 'object' || !v.snapshot || typeof v.snapshot.text !== 'string') return null
    return {
      snapshot: {
        text: v.snapshot.text,
        replyToMessageId: v.snapshot.replyToMessageId ?? null,
        visibility: v.snapshot.visibility === 'internal' ? 'internal' : 'customer',
        mentions: Array.isArray(v.snapshot.mentions) ? v.snapshot.mentions : [],
        attachments: Array.isArray(v.snapshot.attachments) ? v.snapshot.attachments : [],
      },
      baseRev: typeof v.baseRev === 'number' ? v.baseRev : 0,
      draftId: typeof v.draftId === 'string' ? v.draftId : null,
      dirty: v.dirty === true,
      savedAt: typeof v.savedAt === 'number' ? v.savedAt : 0,
    }
  } catch {
    return null
  }
}

export function writeLocalDraft(accountId: string, conversationId: string, draft: LocalDraft): void {
  try {
    storage()?.setItem(key(accountId, conversationId), JSON.stringify(draft))
  } catch {
    // Storage full or blocked: typing goes on; the server copy is the fallback.
  }
}

export function removeLocalDraft(accountId: string, conversationId: string): void {
  try {
    storage()?.removeItem(key(accountId, conversationId))
  } catch {
    // nothing to do
  }
}

/** Sign-out: nothing of any account's drafts stays on this device. */
export function clearLocalDrafts(): void {
  const s = storage()
  if (!s) return
  try {
    const drop: string[] = []
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i)
      if (k && k.startsWith(DRAFT_KEY_PREFIX)) drop.push(k)
    }
    for (const k of drop) s.removeItem(k)
  } catch {
    // nothing to do
  }
}

export const isEmptySnapshot = (s: DraftSnapshot): boolean => s.text.trim() === '' && s.attachments.length === 0
