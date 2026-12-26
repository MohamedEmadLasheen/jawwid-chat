import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chatCopy } from './copy'
import { stickerCopy } from './stickerCopy'
import { resetWebpEncoder } from './stickerWebp'
import { previewText } from './chatView'
import type { ChatConversation, ChatMessage } from './chatApi'
import type { StickerHome, StickerItem } from './stickerApi'

/** PD-90 in the staff thread: the button, the panel, right-click, the sticker message, and making one. */
const socket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket }),
}))
const { ChatPage } = await import('./ChatPage')

const ADMIN = makeStaff({ id: 'staff_a', role: 'manager' })
const S = stickerCopy.ar
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

const item = (id: string, over: Partial<StickerItem> = {}): StickerItem => ({
  id, kind: 'library', group: null, version: null, text: `نص ${id}`, thumbUrl: `https://img.test/${id}.webp`, url: `https://img.test/${id}-full.webp`,
  width: 512, height: 512, favourite: false, ...over,
})
const home = (over: Partial<StickerHome> = {}): StickerHome => ({
  enabled: true, favourites: [], mostUsed: [], mine: [], sections: [{ id: 's1', slug: 'a', nameAr: 'مرح', count: 2 }, { id: 's2', slug: 'b', nameAr: 'شكرا', count: 1 }], shapes: [], ...over,
})

const stickerMessage = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1', conversationId: 'c1', seq: '1', authorKind: 'contact', authorId: 'p1', authorDisplayName: 'Parent P', type: 'image',
  body: 'شكرا لكم', visibility: 'customer', moderation: 'published', clientMessageId: null, deletedForAll: false,
  createdAt: '2026-12-24T08:00:00.000Z', sticker: true,
  attachments: [{ id: 'a1', kind: 'image', mimeType: 'image/webp', byteSize: 5000, url: 'https://img.test/sent.webp', thumbnailUrl: null } as ChatMessage['attachments'][number]],
  ...over,
})

interface Call { method: string; path: string; body: unknown; headers?: unknown }
function setup(opts: { home?: StickerHome; messages?: ChatMessage[]; library?: Record<string, StickerItem[]> } = {}) {
  const c: ChatConversation = {
    id: 'c1', type: 'family_group', familyId: 'f1', learnerId: null, title: 'Group c1', state: 'open', needsReply: false,
    lastSeq: '1', lastActivityAt: '2026-12-24T08:00:00.000Z', archivedAt: null, unreadCount: 0, viewerMayWrite: true,
  }
  const calls: Call[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = init?.method ?? 'GET'
    const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body, headers: init?.headers })
    if (path === '/me') return json(ADMIN)
    if (path === '/conversations') return json({ conversations: [c] })
    if (path === '/presence') return json({ presence: [] })
    if (path === '/conversations/c1') return json(c)
    if (path === '/conversations/c1/messages' && method === 'GET') return json({ messages: opts.messages ?? [], nextBefore: null })
    if (path === '/stickers/home') return json(opts.home ?? home())
    const lib = /^\/stickers\/library\/(.+)$/.exec(path)
    if (lib) return json({ id: lib[1], nameAr: 'x', stickers: opts.library?.[lib[1]!] ?? [] })
    if (path === '/conversations/c1/messages' && method === 'POST') return json({ ...stickerMessage({ id: 'new' }), clientMessageId: body.clientMessageId }, 201)
    if (path === '/conversations/c1/messages/attachments/authorize') return json({ objectKey: 'k/1', uploadUrl: 'https://store.test/put', method: 'PUT', headers: {}, expiresAt: 'x' })
    if (path === '/stickers/save') return json({ ok: true })
    if (path.startsWith('/stickers/')) return json({ ok: true })
    if (url.host === 'store.test') return new Response(null, { status: 200 })
    return json({ items: [], messages: [], pins: [], conversations: [] })
  }))
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetWebpEncoder() // what was learnt about the (stubbed) canvas must not leak into the next test
})

function renderChat() {
  return renderWithProviders(
    <Routes>
      <Route path="/chat/:conversationId" element={<ChatPage />} />
    </Routes>,
    { route: '/chat/c1', staff: ADMIN, locale: 'ar' },
  )
}

const button = () => screen.findByRole('button', { name: S.button })

describe('the sticker button', () => {
  it('is not there at all when the server says stickers are off for this account', async () => {
    const calls = setup({ home: home({ enabled: false }) })
    renderChat()
    await screen.findByLabelText(chatCopy.ar.attach)
    await waitFor(() => expect(calls.some((x) => x.path === '/stickers/home')).toBe(true))
    expect(screen.queryByRole('button', { name: S.button })).not.toBeInTheDocument()
  })

  it('shows beside the message box when on', async () => {
    setup()
    renderChat()
    expect(await button()).toBeInTheDocument()
  })

  it('is drawn as a sticker, not as the smiley the emoji button already uses', async () => {
    setup()
    renderChat()
    const sticker = (await button()).querySelector('svg')!
    const emoji = document.querySelector('.cw-composer__emoji svg')!
    expect(sticker.getAttribute('class')).toContain('lucide-sticker')
    expect(emoji.getAttribute('class')).toContain('lucide-smile')
  })

  it('opens its panel inside the message bar, so it hangs from the whole bar and cannot leave a phone screen', async () => {
    setup()
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    expect(panel.closest('.cw-composer__bar')).not.toBeNull()
  })
})

describe('the panel', () => {
  it('opens on own stickers in the order Favourites, Most used, My stickers, then library tabs', async () => {
    setup({ home: home({ favourites: [item('f1', { favourite: true })], mostUsed: [item('u1')], mine: [item('m1', { kind: 'user' })] }) })
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    await within(panel).findByRole('region', { name: S.favourites })
    const headings = within(panel).getAllByRole('heading').map((h) => h.textContent)
    expect(headings).toEqual([S.favourites, S.mostUsed, S.myStickers])
    const tabs = within(panel).getAllByRole('tab').map((t) => t.textContent)
    expect(tabs).toEqual([S.mineTab, 'مرح', 'شكرا'])
    expect(within(panel).getAllByRole('tab')[0]).toHaveAttribute('aria-selected', 'true')
  })

  it('a new account (nothing of its own) opens on the first library section, read lazily', async () => {
    const calls = setup({ library: { s1: [item('l1'), item('l2')] } })
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    await waitFor(() => expect(within(panel).getAllByRole('tab')[1]).toHaveAttribute('aria-selected', 'true'))
    await within(panel).findAllByRole('button', { name: /نص l/ })
    expect(calls.filter((x) => x.path.startsWith('/stickers/library/')).map((x) => x.path)).toEqual(['/stickers/library/s1'])
    // The second tab is read only when opened.
    fireEvent.click(within(panel).getByRole('tab', { name: 'شكرا' }))
    await waitFor(() => expect(calls.some((x) => x.path === '/stickers/library/s2')).toBe(true))
  })

  it('draws small previews lazily, and the boy and girl versions side by side', async () => {
    setup({ library: { s1: [item('a', { group: '18', version: 'boy' }), item('a-f', { group: '18', version: 'girl' }), item('b')] } })
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    const first = await within(panel).findByRole('button', { name: 'نص a' })
    expect(first.querySelector('img')).toHaveAttribute('loading', 'lazy')
    expect(first.querySelector('img')).toHaveAttribute('src', 'https://img.test/a.webp')
    expect(first.parentElement).toBe(within(panel).getByRole('button', { name: 'نص a-f' }).parentElement)
    expect(within(panel).getByRole('button', { name: 'نص b' }).parentElement).not.toBe(first.parentElement)
  })

  it('a right click offers "أضف للمفضلة", and the same gesture removes', async () => {
    const calls = setup({ library: { s1: [item('l1')] } })
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    fireEvent.contextMenu(await within(panel).findByRole('button', { name: 'نص l1' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'أضف للمفضلة' }))
    await waitFor(() => expect(calls.some((x) => x.method === 'POST' && x.path === '/stickers/l1/favourite')).toBe(true))
  })

  it('a favourite offers "إزالة من المفضلة" and nothing else; My stickers also offer removal', async () => {
    const calls = setup({ home: home({ favourites: [item('f1', { favourite: true })], mine: [item('m1', { kind: 'user' })] }) })
    renderChat()
    fireEvent.click(await button())
    const panel = await screen.findByRole('dialog', { name: S.panel })
    fireEvent.contextMenu(await within(panel).findByRole('button', { name: 'نص f1' }))
    expect(screen.getByRole('menuitem', { name: 'إزالة من المفضلة' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: S.removeMine })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'إزالة من المفضلة' }))
    await waitFor(() => expect(calls.some((x) => x.method === 'DELETE' && x.path === '/stickers/f1/favourite')).toBe(true))
    fireEvent.contextMenu(within(panel).getByRole('button', { name: 'نص m1' }))
    fireEvent.click(screen.getByRole('menuitem', { name: S.removeMine }))
    await waitFor(() => expect(calls.some((x) => x.method === 'DELETE' && x.path === '/stickers/m1')).toBe(true))
  })

  it('one click sends the sticker by id, as a picture message with a client id', async () => {
    const calls = setup({ library: { s1: [item('l1')] } })
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await within(await screen.findByRole('dialog', { name: S.panel })).findByRole('button', { name: 'نص l1' }))
    await waitFor(() => expect(calls.some((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')).toBe(true))
    const sent = calls.find((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')!.body as Record<string, unknown>
    expect(sent).toMatchObject({ type: 'image', sticker: { id: 'l1' }, visibility: 'customer' })
    expect(typeof sent.clientMessageId).toBe('string')
    expect(sent.attachments).toBeUndefined()
    expect(screen.queryByRole('dialog', { name: S.panel })).not.toBeInTheDocument()
  })
})

describe('a sticker in the thread', () => {
  it('is drawn without a bubble frame and without its words as a caption', async () => {
    setup({ messages: [stickerMessage()] })
    renderChat()
    const img = await screen.findByTestId('sticker-image')
    expect(img).toHaveAttribute('src', 'https://img.test/sent.webp')
    expect(img.closest('.bubble')).toHaveClass('bubble--sticker')
    expect(screen.queryByText('شكرا لكم')).not.toBeInTheDocument()
  })

  it('"حفظ الستيكر" from the message menu and from a right click on the picture', async () => {
    const calls = setup({ messages: [stickerMessage()] })
    renderChat()
    const img = await screen.findByTestId('sticker-image')
    fireEvent.contextMenu(img)
    fireEvent.click(await screen.findByRole('menuitem', { name: S.save }))
    await waitFor(() => expect(calls.find((x) => x.path === '/stickers/save')?.body).toEqual({ messageId: 'm1' }))
    fireEvent.click(screen.getAllByRole('button', { name: chatCopy.ar.messageActions })[0]!)
    expect(await screen.findByRole('menuitem', { name: S.save })).toBeInTheDocument()
  })

  it('a held sticker shows the existing held notice', async () => {
    setup({ messages: [stickerMessage({ moderation: 'pending', shield: { state: 'held', notice: 'n', holdId: 'h1', spans: [{ kind: 'phone', start: 0, end: 3 }] } })] })
    renderChat()
    expect(await screen.findByTestId('shield-panel')).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: S.save })).not.toBeInTheDocument()
  })

  it('a quoted sticker and the chat-list row both say "ستيكر"', async () => {
    setup({ messages: [stickerMessage(), { ...stickerMessage({ id: 'm2', seq: '2', type: 'text', sticker: false, body: 'تمام', attachments: [], replyToMessageId: 'm1' }) }] })
    renderChat()
    const quote = (await screen.findByText('تمام')).closest('.bubble')!.querySelector('.cw-quote__text')
    expect(quote).toHaveTextContent('ستيكر')
    expect(previewText({ seq: '1', type: 'image', text: 'شكرا لكم', systemKind: null, authorKind: 'contact', authorId: 'p1', deleted: false, createdAt: 'x', sticker: true }, undefined, chatCopy.ar)).toBe('ستيكر')
  })
})

/** What jsdom cannot do: draw and encode. A stub canvas stands in; real drawing and WebP encoding are a real-browser check. */
function stubCanvas(blobBytes: number) {
  const ctx = new Proxy({ measureText: (t: string) => ({ width: t.length * 10 }), createLinearGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
    get: (t, k) => (k in t ? t[k as string] : () => undefined),
    set: () => true,
  })
  const sizes: number[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback, type?: string) {
    sizes.push(blobBytes)
    cb(new Blob([new Uint8Array(blobBytes)], { type: type ?? 'image/png' }))
  } as never)
  return sizes
}

describe('create your own', () => {
  it('words only: preselected shape and font, then upload like a photo and send with sticker.create', async () => {
    stubCanvas(4000)
    const calls = setup()
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    fireEvent.click(await screen.findByRole('button', { name: S.wordsOnly }))
    // Shape and font are already chosen; nothing is forced.
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(2)
    const dialog = screen.getByRole('dialog', { name: S.makeTitle })
    const send = within(dialog).getByRole('button', { name: S.send })
    expect(send).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: S.typeWords }), { target: { value: 'جَوِّد' } })
    expect(send).toBeEnabled()
    fireEvent.click(send)
    await waitFor(() => expect(calls.some((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')).toBe(true))
    expect(calls.find((x) => x.path.endsWith('/attachments/authorize'))?.body).toMatchObject({ kind: 'image', mimeType: 'image/webp', byteSize: 4000 })
    const sent = calls.find((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')!.body as Record<string, any>
    expect(sent).toMatchObject({ type: 'image', body: 'جَوِّد', sticker: { create: true } })
    expect(sent.attachments).toHaveLength(1)
    expect(sent.attachments[0]).toMatchObject({ kind: 'image', mimeType: 'image/webp', byteSize: 4000, objectKey: 'k/1' })
  })

  it('too big a picture steps the ladder down; when nothing fits it says so and sends nothing', async () => {
    const sizes = stubCanvas(300 * 1024)
    const calls = setup()
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    fireEvent.click(await screen.findByRole('button', { name: S.wordsOnly }))
    fireEvent.change(screen.getByRole('textbox', { name: S.typeWords }), { target: { value: 'مرحبا' } })
    fireEvent.click(within(screen.getByRole('dialog', { name: S.makeTitle })).getByRole('button', { name: S.send }))
    expect(await screen.findByText(S.tooBig)).toBeInTheDocument()
    expect(sizes.length).toBeGreaterThan(5)
    expect(calls.some((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')).toBe(false)
  })

  it('a browser that answers PNG (Safari) and cannot load the encoder says so; it is never called "too big"', async () => {
    resetWebpEncoder()
    const calls = setup()
    stubCanvas(2000)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob([new Uint8Array(2000)], { type: 'image/png' }))
    } as never)
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    fireEvent.click(await screen.findByRole('button', { name: S.wordsOnly }))
    fireEvent.change(screen.getByRole('textbox', { name: S.typeWords }), { target: { value: 'مرحبا' } })
    fireEvent.click(within(screen.getByRole('dialog', { name: S.makeTitle })).getByRole('button', { name: S.send }))
    expect(await screen.findByText(S.encoderLoad)).toBeInTheDocument()
    expect(screen.queryByText(S.tooBig)).toBeNull()
    expect(calls.some((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')).toBe(false)
  })

  it('shows each shape as a small picture with its name', async () => {
    setup()
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    fireEvent.click(await screen.findByRole('button', { name: S.wordsOnly }))
    const shapes = screen.getAllByRole('radio').filter((r) => r.classList.contains('stk-shape'))
    expect(shapes.length).toBeGreaterThan(0)
    for (const shape of shapes) {
      expect(shape.querySelector('img, canvas')).not.toBeNull()
      expect(shape.querySelector('.stk-shape__name')?.textContent?.trim()).not.toBe('')
    }
  })

  it('offers exactly two big choices first', async () => {
    setup()
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    const dialog = await screen.findByRole('dialog', { name: S.makeTitle })
    expect(within(dialog).getByRole('button', { name: S.fromPhoto })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: S.wordsOnly })).toBeInTheDocument()
  })

  it('from a photo: a wrong file type is refused kindly; a picture is optional-text, no background removal, and sends', async () => {
    stubCanvas(5000)
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 300, height: 200, close() {} })))
    const calls = setup()
    renderChat()
    fireEvent.click(await button())
    fireEvent.click(await screen.findByRole('button', { name: S.create }))
    fireEvent.click(await screen.findByRole('button', { name: S.fromPhoto }))
    const dialog = screen.getByRole('dialog', { name: S.makeTitle })
    const input = within(dialog).getByTestId('sticker-photo-input')
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } })
    expect(await within(dialog).findByText(S.notImage)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: S.send })).toBeDisabled()
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    const send = await within(dialog).findByRole('button', { name: S.send })
    await waitFor(() => expect(send).toBeEnabled())
    fireEvent.click(send)
    await waitFor(() => expect(calls.some((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')).toBe(true))
    const sent = calls.find((x) => x.method === 'POST' && x.path === '/conversations/c1/messages')!.body as Record<string, any>
    expect(sent.sticker).toEqual({ create: true })
    expect(sent.body).toBeUndefined()
    expect(sent.attachments[0]).toMatchObject({ mimeType: 'image/webp' })
  })
})
