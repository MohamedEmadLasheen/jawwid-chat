import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '@/core/api/errors'
import { DraftSession, SAVE_DEBOUNCE_MS, type Adopted, type DraftSessionApi } from './draftSession'
import type { DraftSaveInput, MessageDraft } from './draftsApi'
import { clearLocalDrafts, readLocalDraft } from './draftStore'
import type { DraftSnapshot } from './draftStore'

const ACCOUNT = 'staff_a'
const CHAT = 'c1'

const draft = (over: Partial<MessageDraft> = {}): MessageDraft => ({
  id: 'd1', conversationId: CHAT, ownerId: ACCOUNT, ownerName: 'Admin A', mine: true, rev: 1, text: 'hello', attachments: [],
  replyToMessageId: null, visibility: 'customer', mentions: null, updatedAt: '2026-12-01T10:00:00.000Z', updatedById: ACCOUNT, ...over,
})
const snap = (text: string, over: Partial<DraftSnapshot> = {}): DraftSnapshot => ({
  text, replyToMessageId: null, visibility: 'customer', mentions: [], attachments: [], ...over,
})
const conflict = () => new ApiError({ status: 409, code: 'COMM.DRAFT_STALE', messageEn: 'stale', messageAr: 'قديمة' })
const missing = () => new ApiError({ status: 404, code: 'COMM.DRAFT_NOT_FOUND', messageEn: 'gone', messageAr: 'غير موجودة' })

function make(api: Partial<DraftSessionApi> = {}) {
  const adopted: Array<Adopted | null> = []
  const full: DraftSessionApi = {
    saveOwn: vi.fn(async (_c: string, input: DraftSaveInput) => ({ draft: draft({ text: input.text ?? '' }), merged: false })),
    remove: vi.fn(async () => ({ ok: true })),
    send: vi.fn(async () => ({ ok: true as const, messageId: 'm1' })),
    list: vi.fn(async () => []),
    ...api,
  }
  const s = new DraftSession({ accountId: ACCOUNT, conversationId: CHAT, api: full, onAdopt: (a) => adopted.push(a) })
  return { s, api: full, adopted }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('saving in the background', () => {
  it('writes to the device at once and saves on the server about a second after the last keystroke', async () => {
    const { s, api } = make()
    s.update(snap('h'))
    s.update(snap('he'))
    expect(readLocalDraft(ACCOUNT, CHAT)).toMatchObject({ dirty: true, snapshot: { text: 'he' } })
    expect(api.saveOwn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(api.saveOwn).toHaveBeenCalledTimes(1)
    expect(api.saveOwn).toHaveBeenCalledWith(CHAT, expect.objectContaining({ text: 'he' }))
    // A draft this device never saw on the server names no base revision.
    expect((api.saveOwn as ReturnType<typeof vi.fn>).mock.calls[0]![1]).not.toHaveProperty('baseRev')
    expect(readLocalDraft(ACCOUNT, CHAT)).toMatchObject({ dirty: false, baseRev: 1, draftId: 'd1' })
  })

  it('keeps the text on the device when the internet is down, and saves it when it returns', async () => {
    let up = false
    const { s, api } = make({
      saveOwn: vi.fn(async (_c, input) => {
        if (!up) throw new NetworkError()
        return { draft: draft({ text: input.text ?? '' }), merged: false }
      }),
    })
    s.update(snap('written offline'))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(readLocalDraft(ACCOUNT, CHAT)).toMatchObject({ dirty: true, snapshot: { text: 'written offline' } })

    // The tab is closed and opened again, still offline: the text is there.
    const again = make({ saveOwn: api.saveOwn })
    expect(again.s.load()).toMatchObject({ text: 'written offline' })

    up = true
    await again.s.flush()
    expect(readLocalDraft(ACCOUNT, CHAT)).toMatchObject({ dirty: false })
  })

  it('retries by itself while it is offline', async () => {
    const saveOwn = vi.fn()
      .mockRejectedValueOnce(new NetworkError())
      .mockResolvedValue({ draft: draft({ text: 'x' }), merged: false })
    const { s } = make({ saveOwn })
    s.update(snap('x'))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(saveOwn).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(saveOwn).toHaveBeenCalledTimes(2)
  })

  it('a refusal that retrying cannot fix keeps the text and does not loop', async () => {
    const saveOwn = vi.fn().mockRejectedValue(new ApiError({ status: 400, code: 'COMM.MESSAGE_TOO_LONG', messageEn: 'long', messageAr: 'طويلة' }))
    const { s } = make({ saveOwn })
    s.update(snap('x'))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS + 20_000)
    expect(saveOwn).toHaveBeenCalledTimes(1)
    expect(readLocalDraft(ACCOUNT, CHAT)?.snapshot.text).toBe('x')
  })
})

describe('never losing newer text', () => {
  it('adopts the merged text the server answers with, when nothing was typed meanwhile', async () => {
    const saveOwn = vi.fn(async () => ({ draft: draft({ rev: 4, text: 'from phone\nfrom laptop' }), merged: true }))
    const { s, adopted } = make({ saveOwn })
    s.update(snap('from laptop'))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(adopted.at(-1)).toMatchObject({ text: 'from phone\nfrom laptop' })
    expect(s.known).toEqual({ id: 'd1', rev: 4 })
  })

  it('a server copy never replaces text being typed; the save keeps the OLD revision so the server merges', async () => {
    const saveOwn = vi.fn(async (_c: string, input: DraftSaveInput) => ({ draft: draft({ rev: 5, text: input.text }), merged: false }))
    const { s, adopted } = make({ saveOwn })
    s.update(snap('typed here'))
    s.receive([draft({ id: 'd9', rev: 7, text: 'older text from the phone' })])
    expect(adopted).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    const sent = saveOwn.mock.calls[0]![1] as DraftSaveInput
    expect(sent.text).toBe('typed here')
    // Never saw rev 7: no baseRev, so the server treats it as stale and merges instead of overwriting.
    expect(sent).not.toHaveProperty('baseRev')
  })

  it('keeps what was typed after the save and puts it behind the merged text', async () => {
    let release: (v: { draft: MessageDraft; merged: boolean }) => void = () => {}
    const saveOwn = vi.fn(
      () => new Promise<{ draft: MessageDraft; merged: boolean }>((r) => { release = r }),
    )
    const { s, adopted } = make({ saveOwn })
    s.update(snap('abc'))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    s.update(snap('abcdef')) // typed on while the save was on its way
    release({ draft: draft({ rev: 3, text: 'other\nabc' }), merged: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(adopted.at(-1)).toMatchObject({ text: 'other\nabcdef' })
  })

  it('an empty box deletes with the revision it saw; a stale delete adopts the newer text instead of wiping it', async () => {
    const remove = vi.fn().mockRejectedValue(conflict())
    const list = vi.fn(async () => [draft({ rev: 9, text: 'newer text from the laptop' })])
    const { s, adopted } = make({ remove, list })
    s.receive([draft({ rev: 2, text: 'old' })])
    adopted.length = 0
    s.update(snap(''))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(remove).toHaveBeenCalledWith('d1', 2)
    expect(adopted.at(-1)).toMatchObject({ text: 'newer text from the laptop' })
    expect(s.known.rev).toBe(9)
  })

  it('an empty box with no draft on the server sends nothing', async () => {
    const { s, api } = make()
    s.update(snap('x'))
    s.update(snap(''))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(api.saveOwn).not.toHaveBeenCalled()
    expect(api.remove).not.toHaveBeenCalled()
    expect(readLocalDraft(ACCOUNT, CHAT)).toBeNull()
  })
})

describe('reopening a chat whose draft holds a photo or recording', () => {
  it('does not delete or strip the draft before the server copy has been read (reload with a photo-only draft)', async () => {
    // The device copy of a photo-only draft, saved earlier: no text, one kept attachment.
    const first = make()
    first.s.update(snap('', { attachments: [{ id: 'a1' }] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(first.api.saveOwn).toHaveBeenCalledTimes(1)

    // The tab is reloaded: the box starts with no pickers (it has not learned the photo yet) and reports itself.
    const again = make()
    again.s.load()
    again.s.update(snap('', { attachments: [] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS * 3)
    expect(again.api.remove).not.toHaveBeenCalled()
    expect(again.api.saveOwn).not.toHaveBeenCalled()

    // A text + photo draft is saved WITH its photo, not without it.
    const withText = make()
    withText.s.update(snap('caption', { attachments: [{ id: 'a1' }] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    const reopened = make()
    reopened.s.load()
    reopened.s.update(snap('caption!', { attachments: [] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(reopened.api.saveOwn).toHaveBeenLastCalledWith(CHAT, expect.objectContaining({ text: 'caption!', attachments: [{ id: 'a1' }] }))
  })

  it('a server copy that arrives BEFORE the box reports (device copy still waiting to save) still keeps the photo', async () => {
    const held: unknown[] = []
    const first = make()
    first.s.update(snap('typed offline', { attachments: [{ id: 'a1' }] })) // device copy, not saved yet
    const opened = new DraftSession({ accountId: ACCOUNT, conversationId: CHAT, api: first.api, onAdopt: () => undefined, onHeld: (a) => held.push(a) })
    opened.load()
    opened.receive([draft({ rev: 1, text: 'typed offline', attachments: [{ id: 'a1' } as never] })])
    expect(held).toHaveLength(1)
    opened.update(snap('typed offline!', { attachments: [] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS * 2)
    expect(first.api.remove).not.toHaveBeenCalled()
    expect(first.api.saveOwn).toHaveBeenLastCalledWith(CHAT, expect.objectContaining({ attachments: [{ id: 'a1' }] }))
  })

  it('reopened with nothing unsaved: the server copy of the same revision still tells the box about the photo', async () => {
    const first = make()
    first.s.update(snap('', { attachments: [{ id: 'a1' }] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS) // saved: the device copy is clean, rev 1, draft d1
    const adopted: Array<Adopted | null> = []
    const opened = new DraftSession({ accountId: ACCOUNT, conversationId: CHAT, api: first.api, onAdopt: (a) => adopted.push(a) })
    opened.load()
    opened.receive([draft({ rev: 1, text: '', attachments: [{ id: 'a1' } as never] })])
    expect(adopted.at(-1)).toMatchObject({ server: [{ id: 'a1' }] })
    opened.update(snap('', { attachments: [] })) // the box reports before it re-rendered with the photo
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS * 2)
    expect(first.api.remove).not.toHaveBeenCalled()
  })

  it('once the server copy was read, removing the photo really removes it', async () => {
    const first = make()
    first.s.update(snap('', { attachments: [{ id: 'a1' }] }))
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    const again = make()
    again.s.load()
    again.s.receive([draft({ rev: 1, text: '', attachments: [{ id: 'a1' } as never] })])
    again.s.update(snap('', { attachments: [{ id: 'a1' }] })) // the box learned the photo (held)
    again.s.update(snap('', { attachments: [] })) // then the person removed it
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS)
    expect(again.api.remove).toHaveBeenCalledTimes(1)
  })
})

describe('the server copy', () => {
  it('opens into the box when nothing was typed, and ignores a copy it already has', () => {
    const { s, adopted } = make()
    s.receive([draft({ rev: 3, text: 'from the phone' })])
    expect(adopted).toEqual([expect.objectContaining({ text: 'from the phone' })])
    s.receive([draft({ rev: 3, text: 'from the phone' })])
    expect(adopted).toHaveLength(1)
    s.receive([draft({ rev: 4, text: 'phone, again' })])
    expect(adopted.at(-1)).toMatchObject({ text: 'phone, again' })
  })

  it('a draft sent or deleted on another device empties the box here', () => {
    const { s, adopted } = make()
    s.receive([draft()])
    s.receive([])
    expect(adopted.at(-1)).toBeNull()
    expect(readLocalDraft(ACCOUNT, CHAT)).toBeNull()
  })

  it('but never empties a box with unsaved typing', () => {
    const { s, adopted } = make()
    s.receive([draft()])
    s.update(snap('more typing'))
    adopted.length = 0
    s.receive([])
    expect(adopted).toHaveLength(0)
  })

  it("a colleague's draft is not mine and never reaches the box", () => {
    const { s, adopted } = make()
    s.receive([draft({ mine: false, ownerId: 'staff_b', text: 'theirs' })])
    expect(adopted).toHaveLength(0)
  })
})

describe('after a send, and sending the draft itself', () => {
  it('discard removes my draft with its revision and clears the device copy', async () => {
    const { s, api } = make()
    s.receive([draft({ rev: 6 })])
    await s.discard()
    expect(api.remove).toHaveBeenCalledWith('d1', 6)
    expect(readLocalDraft(ACCOUNT, CHAT)).toBeNull()
  })

  it('discard ignores a refusal (already gone, or newer text elsewhere)', async () => {
    const { s } = make({ remove: vi.fn().mockRejectedValue(missing()) })
    s.receive([draft()])
    await expect(s.discard()).resolves.toBeUndefined()
  })

  it('discard right after typing cancels the pending save', async () => {
    const { s, api } = make()
    s.update(snap('sent now'))
    await s.discard()
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS * 3)
    expect(api.saveOwn).not.toHaveBeenCalled()
  })

  it('sendDraft saves what waits, then sends once with the revision', async () => {
    const { s, api } = make()
    s.update(snap('with a photo', { attachments: [{ id: 'a1' }] }))
    const res = await s.sendDraft()
    expect(res.messageId).toBe('m1')
    expect(api.saveOwn).toHaveBeenCalledTimes(1)
    expect(api.send).toHaveBeenCalledWith('d1', 1)
    expect(readLocalDraft(ACCOUNT, CHAT)).toBeNull()
  })

  it('sendDraft does not send when the save could not reach the server', async () => {
    const { s, api } = make({ saveOwn: vi.fn().mockRejectedValue(new NetworkError()) })
    s.update(snap('x', { attachments: [{ id: 'a1' }] }))
    await expect(s.sendDraft()).rejects.toBeInstanceOf(Error)
    expect(api.send).not.toHaveBeenCalled()
  })
})

describe('signing out', () => {
  it('drops every account\u2019s unsent text from the device', () => {
    const { s } = make()
    s.update(snap('private'))
    expect(readLocalDraft(ACCOUNT, CHAT)).not.toBeNull()
    clearLocalDrafts()
    expect(readLocalDraft(ACCOUNT, CHAT)).toBeNull()
  })
})
