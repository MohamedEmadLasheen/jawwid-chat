import { ApiError, NetworkError } from '@/core/api/errors'
import type { DraftSaveInput, DraftSaveResult, MessageDraft } from './draftsApi'
import {
  isEmptySnapshot,
  readLocalDraft,
  removeLocalDraft,
  writeLocalDraft,
  type DraftSnapshot,
} from './draftStore'

/**
 * One chat's draft, kept in step with the server (PD-94, docs/engineering/message-drafts.md "Client behaviour").
 *
 * The box owns the text; this object only watches it:
 *   - every change is written to the device at once (cheap, synchronous), so closing the tab or losing the internet
 *     loses nothing, and typing never waits for the network;
 *   - ~1 s after the last change (or at once on `flush`) it is saved on the server, one request at a time;
 *   - a server copy is adopted into the box only when nothing was typed since the last save; typing in progress is
 *     never overwritten, and a save made from an older revision is MERGED by the server (never written over);
 *   - an empty box becomes a DELETE carrying the revision it saw, so an old empty copy cannot wipe newer text.
 */

export const SAVE_DEBOUNCE_MS = 1000
export const RETRY_MS = 5000

/** What the box should show after the server (or the device) spoke. */
export interface Adopted {
  text: string
  replyToMessageId: string | null
  visibility: 'customer' | 'internal'
  mentions: unknown[]
  /** Attachments the server holds for this draft (null = unknown: only the text came from the device). */
  server: MessageDraft['attachments'] | null
}

export interface DraftSessionApi {
  saveOwn(conversationId: string, input: DraftSaveInput): Promise<DraftSaveResult>
  remove(id: string, rev: number): Promise<unknown>
  send(id: string, rev?: number): Promise<{ ok: true; messageId: string }>
  list(conversationId: string): Promise<MessageDraft[]>
}

export interface DraftSessionOptions {
  accountId: string
  conversationId: string
  api: DraftSessionApi
  /** Put this in the box; null = the draft is gone, empty the box. */
  onAdopt: (a: Adopted | null) => void
  /** The server's copy after every successful save (the caller reconciles attachments). */
  onSaved?: (d: MessageDraft) => void
  /**
   * The attachments the server holds for MY draft, told even while text typed here waits to be saved (then the box
   * itself is not replaced): the box needs them to show, keep and send the draft's photo or recording.
   */
  onHeld?: (attachments: MessageDraft['attachments']) => void
  debounceMs?: number
  retryMs?: number
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const sameSnap = (a: DraftSnapshot | null, b: DraftSnapshot | null) => (a === null || b === null ? a === b : sameJson(a, b))

const asAdopted = (d: MessageDraft): Adopted => ({
  text: d.text ?? '',
  replyToMessageId: d.replyToMessageId,
  visibility: d.visibility,
  mentions: Array.isArray(d.mentions) ? d.mentions : [],
  server: d.attachments,
})

const snapOf = (d: MessageDraft): DraftSnapshot => ({
  text: d.text ?? '',
  replyToMessageId: d.replyToMessageId,
  visibility: d.visibility,
  mentions: Array.isArray(d.mentions) ? d.mentions : [],
  attachments: d.attachments.map((a) => ({ id: a.id })),
})

/** A refusal that retrying cannot fix. */
const isFinal = (e: unknown) => e instanceof ApiError && !(e instanceof NetworkError) && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429

export class DraftSession {
  private snap: DraftSnapshot | null = null
  private baseRev = 0
  private draftId: string | null = null
  private dirty = false
  private version = 0
  private inflight = false
  private chain: Promise<unknown> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  /** Set by a refusal retrying cannot fix: the device keeps the text, the server is not asked again until it changes. */
  private blocked = false
  /**
   * Attachments the device copy held when the chat was opened, until the server's copy arrives. The box has not learned
   * them yet (it only knows its own pickers and what the server sent), so without this a reload would save the draft
   * WITHOUT its photo or recording, or delete a draft that holds nothing else.
   */
  private carry: DraftSnapshot['attachments'] | null = null

  constructor(private readonly o: DraftSessionOptions) {}

  /** The revision and id the server knows, for "send this draft". */
  get known(): { id: string | null; rev: number } {
    return { id: this.draftId, rev: this.baseRev }
  }

  get pending(): boolean {
    return this.dirty || this.inflight
  }

  /** On opening: take what the device kept. Returns what the box should show first, if anything. */
  load(): Adopted | null {
    const local = readLocalDraft(this.o.accountId, this.o.conversationId)
    if (!local) return null
    this.snap = local.snapshot
    this.baseRev = local.baseRev
    this.draftId = local.draftId
    this.dirty = local.dirty
    this.carry = local.snapshot.attachments.length > 0 ? local.snapshot.attachments : null
    if (this.dirty) this.schedule(0)
    if (isEmptySnapshot(local.snapshot)) return null
    return {
      text: local.snapshot.text,
      replyToMessageId: local.snapshot.replyToMessageId,
      visibility: local.snapshot.visibility,
      mentions: local.snapshot.mentions,
      server: null,
    }
  }

  /** The box changed. */
  update(next: DraftSnapshot): void {
    if (this.disposed) return
    if (this.carry) {
      const have = new Set(next.attachments.map((a) => ('id' in a ? a.id : undefined)).filter(Boolean))
      const missing = this.carry.filter((a) => !('id' in a) || !have.has(a.id))
      // Once the box reports all of them it is the owner of the list again (and can remove one).
      if (missing.length === 0) this.carry = null
      else next = { ...next, attachments: [...missing, ...next.attachments] }
    }
    if (sameSnap(next, this.snap)) return
    if (this.snap === null && isEmptySnapshot(next)) {
      // The box was opened empty: that is where we start from, not a change to save (it would hide the server copy).
      this.snap = next
      return
    }
    this.snap = next
    this.version++
    this.dirty = true
    this.blocked = false
    this.persist()
    this.schedule(this.o.debounceMs ?? SAVE_DEBOUNCE_MS)
  }

  /** Save now (leaving the chat, tab hidden, back online). Resolves when nothing waits any more or the network refused. */
  flush(): Promise<void> {
    this.clearTimer()
    return this.enqueue(() => this.saveNow()).then(
      () => undefined,
      () => undefined,
    )
  }

  /** The server's answer to "drafts in this chat" (a read, a realtime signal, focus, reconnect). */
  receive(list: readonly MessageDraft[]): void {
    if (this.disposed) return
    const mine = list.find((d) => d.mine)
    if (!mine) {
      // Gone elsewhere (sent or deleted on another device) -- only if nothing here is waiting to be saved.
      if (this.draftId && !this.dirty && !this.inflight) {
        this.draftId = null
        this.baseRev = 0
        this.snap = null
        removeLocalDraft(this.o.accountId, this.o.conversationId)
        this.o.onAdopt(null)
      }
      return
    }
    if (this.dirty || this.inflight) {
      // Typing in progress is never overwritten. The revision stays the OLD one, so the server merges both texts.
      this.draftId = mine.id
      // Opened with a device copy that still waits to be saved: the box does not know this draft's photo or recording
      // yet. Tell it once, and keep them in every save until it does. (Not while a save of this box is in flight: then
      // the box knows what it uploaded itself.)
      if (this.carry && !this.inflight) {
        this.carry = mine.attachments.length > 0 ? mine.attachments.map((a) => ({ id: a.id })) : null
        this.o.onHeld?.(mine.attachments)
      }
      return
    }
    // A copy we already hold is skipped, except right after opening with attachments the box does not know yet: it
    // must be told them (held), or its first report would drop them.
    if (mine.id === this.draftId && mine.rev <= this.baseRev && !this.carry) return
    this.carry = mine.attachments.length > 0 ? mine.attachments.map((a) => ({ id: a.id })) : null
    this.draftId = mine.id
    this.baseRev = mine.rev
    this.snap = snapOf(mine)
    this.persist()
    this.o.onAdopt(asAdopted(mine))
  }

  /** After a normal send from the box: the draft is no more. Never blocks; a refused delete is left to the server. */
  discard(): Promise<void> {
    this.clearTimer()
    this.dirty = false
    this.snap = null
    this.version++
    removeLocalDraft(this.o.accountId, this.o.conversationId)
    return this.enqueue(async () => {
      const id = this.draftId
      if (!id) return
      try {
        await this.o.api.remove(id, this.baseRev)
      } catch {
        // 404 (already gone) and 409 (newer text elsewhere) are both fine: nothing more to do here.
      }
      this.draftId = null
      this.baseRev = 0
    })
  }

  /** Send the saved draft itself (it holds a photo or a recording the box cannot send): save, then POST send. */
  sendDraft(): Promise<{ messageId: string }> {
    this.clearTimer()
    return this.enqueue(async () => {
      await this.saveNow()
      if (this.dirty || !this.draftId) throw new NetworkError(new Error('draft not saved'))
      const res = await this.o.api.send(this.draftId, this.baseRev)
      this.draftId = null
      this.baseRev = 0
      this.snap = null
      this.version++
      removeLocalDraft(this.o.accountId, this.o.conversationId)
      return { messageId: res.messageId }
    }) as Promise<{ messageId: string }>
  }

  /** Leaving the chat: save what waits, stop listening. The device copy stays. */
  dispose(): Promise<void> {
    const done = this.flush()
    this.disposed = true
    return done
  }

  // ---------------------------------------------------------------------------------------------------------------

  private persist(): void {
    if (!this.snap) return
    writeLocalDraft(this.o.accountId, this.o.conversationId, {
      snapshot: this.snap,
      baseRev: this.baseRev,
      draftId: this.draftId,
      dirty: this.dirty,
      savedAt: Date.now(),
    })
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule(ms: number): void {
    this.clearTimer()
    this.timer = setTimeout(() => void this.flush(), ms)
  }

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.chain.then(op, op)
    this.chain = run.catch(() => undefined)
    return run
  }

  private async saveNow(): Promise<void> {
    while (this.dirty && this.snap && !this.blocked) {
      const sent = this.snap
      const v = this.version
      this.inflight = true
      try {
        if (isEmptySnapshot(sent)) {
          if (!this.draftId) {
            this.dirty = false
            removeLocalDraft(this.o.accountId, this.o.conversationId)
            return
          }
          try {
            await this.o.api.remove(this.draftId, this.baseRev)
          } catch (e) {
            if (e instanceof ApiError && e.status === 409) {
              // The draft has newer text than the empty copy we hold: take it, never wipe it.
              this.dirty = false
              this.inflight = false
              await this.readAndAdopt()
              return
            }
            if (!(e instanceof ApiError && e.status === 404)) throw e
          }
          this.draftId = null
          this.baseRev = 0
          if (v === this.version) {
            this.dirty = false
            removeLocalDraft(this.o.accountId, this.o.conversationId)
          }
          continue
        }
        const res = await this.o.api.saveOwn(this.o.conversationId, {
          text: sent.text,
          attachments: sent.attachments,
          replyToMessageId: sent.replyToMessageId,
          visibility: sent.visibility,
          mentions: sent.mentions,
          ...(this.baseRev > 0 ? { baseRev: this.baseRev } : {}),
        })
        this.draftId = res.draft.id
        this.o.onSaved?.(res.draft)
        const untouched = v === this.version
        if (res.merged) {
          if (untouched) {
            this.baseRev = res.draft.rev
            this.snap = snapOf(res.draft)
            this.dirty = false
            this.persist()
            if (!this.disposed) this.o.onAdopt(asAdopted(res.draft))
          } else if (this.snap && this.snap.text.startsWith(sent.text)) {
            // Typed on after that save: the server's text plus what came after it.
            const text = (res.draft.text ?? '') + this.snap.text.slice(sent.text.length)
            this.baseRev = res.draft.rev
            this.snap = { ...this.snap, text }
            this.version++
            this.persist()
            if (!this.disposed) this.o.onAdopt({ ...asAdopted(res.draft), text, server: null })
          }
          // Otherwise the revision stays the old one: the next save is merged again, and neither text is lost.
        } else {
          this.baseRev = res.draft.rev
          if (untouched) {
            this.dirty = false
            this.persist()
          } else {
            this.persist()
          }
        }
      } catch (e) {
        if (isFinal(e)) {
          // The server refused this text (no such chat, too long...): the device keeps it, no retry loop.
          this.blocked = true
        } else if (!this.disposed) {
          this.schedule(this.o.retryMs ?? RETRY_MS)
        }
        throw e
      } finally {
        this.inflight = false
      }
    }
  }

  private async readAndAdopt(): Promise<void> {
    try {
      this.receive(await this.o.api.list(this.o.conversationId))
    } catch {
      // Offline: the empty box stays; the next read adopts it.
    }
  }
}
