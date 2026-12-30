import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithProviders, makeStaff } from '@/test/utils'
import type { ChatConversation } from './chatApi'
import { draftPreview, listDraftOf, type MessageDraft } from './draftsApi'
import { writeLocalDraft } from './draftStore'
import { chatCopy } from './copy'

const fakeSocket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))

const send = vi.fn()
const remove = vi.fn()
const saveItem = vi.fn()
const list = vi.fn()
const saveOwn = vi.fn()
vi.mock('./draftsApi', async (orig) => ({
  ...(await orig<typeof import('./draftsApi')>()),
  draftsApi: {
    list: (...a: unknown[]) => list(...a),
    send: (...a: unknown[]) => send(...a),
    remove: (...a: unknown[]) => remove(...a),
    saveItem: (...a: unknown[]) => saveItem(...a),
    saveOwn: (...a: unknown[]) => saveOwn(...a),
  },
}))

const { DraftStrip } = await import('./DraftStrip')
const { ConversationList } = await import('./ConversationList')
const { ChatComposer } = await import('./ChatComposer')

const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })
const draft = (over: Partial<MessageDraft> = {}): MessageDraft => ({
  id: 'd1', conversationId: 'c1', ownerId: 'staff_b', ownerName: 'Sara', mine: false, rev: 3, text: 'Please remind the parent about Monday', attachments: [],
  replyToMessageId: null, visibility: 'customer', mentions: null, updatedAt: '2026-12-01T10:00:00.000Z', updatedById: 'staff_b', ...over,
})
const voiceAtt = { id: 'a1', kind: 'voice', mimeType: 'audio/webm', byteSize: 10, durationMs: 4000, originalName: null, width: null, height: null, url: 'https://x/a.webm', thumbnailUrl: null }
const photoAtt = { ...voiceAtt, id: 'a2', kind: 'image', mimeType: 'image/png', url: 'https://x/p.png', thumbnailUrl: 'https://x/t.png' }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  list.mockResolvedValue([])
  send.mockResolvedValue({ ok: true, messageId: 'm9' })
  remove.mockResolvedValue({ ok: true })
  saveItem.mockImplementation(async (_id: string, input: { text: string }) => ({ draft: draft({ text: input.text, rev: 4 }), merged: false }))
})

describe('the preview line', () => {
  const words = { photo: '📷 صورة', voice: '🎤 تسجيل صوتي', video: 'v', file: 'f' }
  it('is the first words, or a photo / recording mark', () => {
    expect(draftPreview({ text: '  hello\n  there ', attachments: [] }, words)).toBe('hello there')
    expect(draftPreview({ text: 'x'.repeat(100), attachments: [] }, words, 10)).toBe('xxxxxxxxxx…')
    expect(draftPreview({ text: '', attachments: [photoAtt] }, words)).toBe('📷 صورة')
    expect(draftPreview({ text: '', attachments: [voiceAtt] }, words)).toBe('🎤 تسجيل صوتي')
  })
  it('lists mine before a colleague\u2019s, else the newest colleague\u2019s', () => {
    const mine = draft({ id: 'm', mine: true, ownerName: 'Me' })
    const old = draft({ id: 'o', updatedAt: '2026-12-01T09:00:00.000Z' })
    const fresh = draft({ id: 'n', updatedAt: '2026-12-01T11:00:00.000Z' })
    expect(listDraftOf([old, mine, fresh])).toEqual({ draft: mine, mine: true })
    expect(listDraftOf([old, fresh])).toEqual({ draft: fresh, mine: false })
    expect(listDraftOf([])).toBeNull()
  })
})

describe('the chat list', () => {
  const conv: ChatConversation = {
    id: 'c1', type: 'family_group', familyId: 'f', learnerId: null, title: 'Group one', state: 'open', needsReply: false, lastSeq: '1',
    lastActivityAt: '2026-10-14T08:00:00.000Z', archivedAt: null, unreadCount: 0,
  }
  const renderList = (drafts: MessageDraft[], locale: 'ar' | 'en' = 'en') =>
    renderWithProviders(
      <ConversationList conversations={[conv]} selectedId={null} onSelect={() => {}} draftsByChat={new Map([['c1', drafts]])} />,
      { staff: ADMIN, locale },
    )

  it('says "Draft:" and the first words for my own draft, and does not count it as unread', async () => {
    renderList([draft({ mine: true, ownerName: 'Admin A', text: 'Dear parent, about tomorrow' })])
    const mark = await screen.findByTestId('row-draft')
    expect(mark).toHaveTextContent('Draft:')
    expect(screen.getByText('Dear parent, about tomorrow')).toBeInTheDocument()
    expect(screen.queryByLabelText(/unread/i)).toBeNull()
  })

  it('names the writer for a colleague\u2019s draft, in Arabic too', async () => {
    renderList([draft({ ownerName: 'سارة', text: '', attachments: [voiceAtt] })], 'ar')
    const mark = await screen.findByTestId('row-draft')
    expect(mark).toHaveTextContent('مسودة من سارة:')
    expect(screen.getByText('🎤 تسجيل صوتي')).toBeInTheDocument()
  })

  describe('order (a chat holding a draft rises, like WhatsApp)', () => {
    const mk = (id: string, title: string, last: string, extra: Partial<ChatConversation> = {}): ChatConversation => ({ ...conv, id, title, lastActivityAt: last, ...extra })
    const chats = [
      mk('n1', 'Newest', '2026-12-10T10:00:00.000Z'),
      mk('o1', 'Older with draft', '2026-12-01T10:00:00.000Z'),
      mk('o2', 'Oldest with newer draft', '2026-11-01T10:00:00.000Z'),
      mk('p1', 'Pinned old', '2026-10-01T10:00:00.000Z', { viewerState: { pinned: true } as ChatConversation['viewerState'] }),
    ]
    const titles = () => screen.getAllByText(/^(Newest|Older with draft|Oldest with newer draft|Pinned old)$/).map((e) => e.textContent)
    const render = (m: Map<string, MessageDraft[]>) =>
      renderWithProviders(<ConversationList conversations={chats} selectedId={null} onSelect={() => {}} draftsByChat={m} />, { staff: ADMIN })
    it('puts pinned first, then draft chats (newest draft first), then the rest by newest message', async () => {
      render(new Map([
        ['o1', [draft({ conversationId: 'o1', mine: true, updatedAt: '2026-12-20T10:00:00.000Z' })]],
        ['o2', [draft({ conversationId: 'o2', mine: true, updatedAt: '2026-12-25T10:00:00.000Z' })]],
      ]))
      await screen.findByText('Newest')
      expect(titles()).toEqual(['Pinned old', 'Oldest with newer draft', 'Older with draft', 'Newest'])
    })
    it('returns to the normal order once there is no draft', async () => {
      render(new Map())
      await screen.findByText('Newest')
      expect(titles()).toEqual(['Pinned old', 'Newest', 'Older with draft', 'Oldest with newer draft'])
    })
  })

  it('shows the ordinary last-message line when there is no draft', async () => {
    renderList([])
    await screen.findByText('Group one')
    expect(screen.queryByTestId('row-draft')).toBeNull()
  })
})

describe('the colleagues\u2019 strip', () => {
  it('shows nothing without colleague drafts', () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[]} />, { staff: ADMIN })
    expect(screen.queryByTestId('draft-strip')).toBeNull()
  })

  it('lists each draft with its writer and the three buttons', () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft(), draft({ id: 'd2', ownerName: 'Omar', text: 'Second' })]} />, { staff: ADMIN, locale: 'ar' })
    const rows = screen.getAllByTestId('draft-row')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByText(/مسودة من Sara/)).toBeInTheDocument()
    expect(within(rows[1]!).getByText(/مسودة من Omar/)).toBeInTheDocument()
    for (const name of ['إرسال', 'تعديل', 'حذف']) expect(within(rows[0]!).getByRole('button', { name })).toBeInTheDocument()
  })

  it('sends it once, with the revision it shows', async () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft()]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith('d1', 3))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('shows the server\u2019s reason when a send is refused', async () => {
    const { ApiError } = await import('@/core/api/errors')
    send.mockRejectedValue(new ApiError({ status: 409, code: 'COMM.DRAFT_STALE', messageEn: 'The draft changed; read it again', messageAr: 'x' }))
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft()]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The draft changed; read it again')
  })

  it('asks before deleting, then removes it for everyone with its revision', async () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft()]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(remove).not.toHaveBeenCalled()
    expect(screen.getByText('Delete Sara’s draft for everyone?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    await waitFor(() => expect(remove).toHaveBeenCalledWith('d1', 3))
  })

  it('cancelling the question deletes nothing', () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft()]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(remove).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
  })

  it('edits the colleague\u2019s SAME draft through the item route, naming the revision it started from', async () => {
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft({ attachments: [photoAtt] })]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const box = screen.getByRole('textbox', { name: /Edit Sara/ })
    expect(box).toHaveValue('Please remind the parent about Monday')
    fireEvent.change(box, { target: { value: 'Please remind the parent about Tuesday' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveItem).toHaveBeenCalledTimes(1))
    expect(saveItem).toHaveBeenCalledWith('d1', expect.objectContaining({ text: 'Please remind the parent about Tuesday', baseRev: 3, attachments: [{ id: 'a2' }], mentions: [] }))
  })

  it('when somebody changed it at the same moment, shows both texts joined and does not close', async () => {
    saveItem.mockResolvedValueOnce({ draft: draft({ rev: 8, text: 'Monday\nTuesday' }), merged: true })
    renderWithProviders(<DraftStrip conversationId="c1" drafts={[draft()]} />, { staff: ADMIN })
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox', { name: /Edit Sara/ }), { target: { value: 'Tuesday' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('status')).toHaveTextContent(chatCopy.en.draftMerged)
    expect(screen.getByRole('textbox', { name: /Edit Sara/ })).toHaveValue('Monday\nTuesday')
    // The next save is made from the merged revision.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveItem).toHaveBeenCalledTimes(2))
    expect(saveItem.mock.calls[1]![1]).toMatchObject({ baseRev: 8 })
  })
})

describe('the message box', () => {
  const renderBox = (props: Partial<React.ComponentProps<typeof ChatComposer>> = {}) =>
    renderWithProviders(
      <ChatComposer onSend={vi.fn()} reply={null} onCancelReply={vi.fn()} conversationId="c1" {...props} />,
      { staff: ADMIN },
    )

  it('puts back what was typed on this device and not sent', async () => {
    writeLocalDraft('staff_a', 'c1', {
      snapshot: { text: 'unfinished thought', replyToMessageId: null, visibility: 'customer', mentions: [], attachments: [] },
      baseRev: 0, draftId: null, dirty: true, savedAt: 1,
    })
    renderBox()
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('unfinished thought'))
  })

  it('puts back my draft from the server (another device), with its reply', async () => {
    list.mockResolvedValue([draft({ mine: true, ownerId: 'staff_a', text: 'from my phone', replyToMessageId: 'm5' })])
    const onRestoreReply = vi.fn()
    renderBox({ onRestoreReply })
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('from my phone'))
    expect(onRestoreReply).toHaveBeenCalledWith('m5')
  })

  it('shows my saved recording and photo, and removing one saves the draft without it', async () => {
    list.mockResolvedValue([draft({ mine: true, ownerId: 'staff_a', text: '', attachments: [voiceAtt, photoAtt] })])
    saveOwn.mockImplementation(async () => ({ draft: draft({ mine: true, ownerId: 'staff_a', text: '', attachments: [photoAtt], rev: 4 }), merged: false }))
    renderBox()
    const held = await screen.findByLabelText(chatCopy.en.draftKept)
    expect(within(held).getAllByRole('listitem')).toHaveLength(2)
    fireEvent.click(within(within(held).getAllByRole('listitem')[0]!).getByRole('button', { name: 'Remove attachment' }))
    await waitFor(() => expect(saveOwn).toHaveBeenCalledTimes(1), { timeout: 4000 })
    expect(saveOwn).toHaveBeenCalledWith('c1', expect.objectContaining({ attachments: [{ id: 'a2' }], baseRev: 3 }))
  })

  it('sends a draft that holds a recording through the draft itself, once', async () => {
    list.mockResolvedValue([draft({ mine: true, ownerId: 'staff_a', text: '', attachments: [voiceAtt] })])
    saveOwn.mockImplementation(async () => ({ draft: draft({ mine: true, ownerId: 'staff_a', text: '', attachments: [voiceAtt] }), merged: false }))
    const onSend = vi.fn()
    const onDraftSent = vi.fn()
    renderBox({ onSend, onDraftSent })
    await screen.findByLabelText(chatCopy.en.draftKept)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(send).toHaveBeenCalledWith('d1', 3))
    expect(onSend).not.toHaveBeenCalled()
    await waitFor(() => expect(onDraftSent).toHaveBeenCalled())
  })

  it('removes my draft when a message is sent from the box', async () => {
    list.mockResolvedValue([draft({ mine: true, ownerId: 'staff_a', text: 'to send' })])
    const onSend = vi.fn()
    renderBox({ onSend })
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('to send'))
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(remove).toHaveBeenCalledWith('d1', 3))
    expect(saveOwn).not.toHaveBeenCalled()
  })
})
