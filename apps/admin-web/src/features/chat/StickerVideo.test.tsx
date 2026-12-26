import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { stickerCopy } from './stickerCopy'
import type { ChatConversation, ChatMessage } from './chatApi'
import { StickerClipPlayer, resetStickerSound } from './StickerClipPlayer'
import {
  CLIP_MAX_MS,
  clampStart,
  clipAttachment,
  needsTrim,
  normalizeVideoFile,
  pickRecorderMime,
  stickerSendAttachments,
  videoStickerSend,
  windowEnd,
  type StickerClip,
} from './stickerVideo'

const socket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket }),
}))
const { ChatPage } = await import('./ChatPage')

const ADMIN = makeStaff({ id: 'staff_a', role: 'manager' })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

const clip: StickerClip = { objectKey: 'k/clip', mimeType: 'video/mp4', byteSize: 900_000, durationMs: 6000, width: 480, height: 480, hasAudio: true }

describe('the 6 second window', () => {
  it('needs a trim only for a clip longer than 6 s', () => {
    expect(needsTrim(CLIP_MAX_MS)).toBe(false)
    expect(needsTrim(4000)).toBe(false)
    expect(needsTrim(6001)).toBe(true)
  })
  it('keeps the start inside the video, and at 0 when the clip already fits', () => {
    expect(clampStart(-500, 20_000)).toBe(0)
    expect(clampStart(3000, 20_000)).toBe(3000)
    expect(clampStart(19_000, 20_000)).toBe(14_000)
    expect(clampStart(2000, 5000)).toBe(0)
    expect(clampStart(Number.NaN, 20_000)).toBe(0)
  })
  it('ends 6 s after the start, never past the video', () => {
    expect(windowEnd(3000, 20_000)).toBe(9000)
    expect(windowEnd(99_000, 20_000)).toBe(20_000)
    expect(windowEnd(0, 4000)).toBe(4000)
  })
})

describe('what is recorded and uploaded', () => {
  it('prefers MP4, then WebM, by what the browser supports', () => {
    expect(pickRecorderMime((m) => m.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1')
    expect(pickRecorderMime((m) => m === 'video/webm')).toBe('video/webm')
    expect(pickRecorderMime(() => false)).toBeUndefined()
    expect(pickRecorderMime(undefined)).toBeUndefined()
  })
  it('makes the content type plain (no codecs, a name-based guess for an empty one) and refuses a non-video', () => {
    expect(normalizeVideoFile(new File(['x'], 'a.webm', { type: 'video/webm;codecs=vp9,opus' }))?.type).toBe('video/webm')
    expect(normalizeVideoFile(new File(['x'], 'IMG_1.MOV', { type: '' }))?.type).toBe('video/quicktime')
    expect(normalizeVideoFile(new File(['x'], 'a.gif', { type: 'image/gif' }))).toBeNull()
  })
  it('the send carries the poster, the clip (after it) and the words', () => {
    const poster = new File(['p'], 'sticker.webp', { type: 'image/webp' })
    const s = videoStickerSend({ poster, body: '  أهلا  ', clip, visibility: 'customer' })
    expect(s).toMatchObject({ body: 'أهلا', files: [poster], sticker: { create: true }, clip, visibility: 'customer' })
    const posterPart = { kind: 'image' as const, objectKey: 'k/p', mimeType: 'image/webp', byteSize: 5000 }
    const parts = stickerSendAttachments([posterPart], clip)!
    expect(parts).toHaveLength(2)
    expect(parts[0]).toEqual(posterPart)
    expect(parts[1]).toEqual(clipAttachment(clip))
    expect(parts[1]).toMatchObject({ kind: 'video', objectKey: 'k/clip', mimeType: 'video/mp4', durationMs: 6000, width: 480, height: 480 })
    expect(stickerSendAttachments([posterPart], undefined)).toEqual([posterPart])
  })
})

describe('the clip player', () => {
  beforeEach(() => {
    resetStickerSound()
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
    HTMLMediaElement.prototype.pause = vi.fn()
  })
  afterEach(() => vi.unstubAllGlobals())
  const ui = (hasAudio: boolean, testId = 'a') => (
    <StickerClipPlayer video={{ url: `https://v.test/${testId}.mp4`, hasAudio }} poster={`https://v.test/${testId}.webp`} alt="x" testId={testId} />
  )

  it('is a muted, looping, autoplaying, inline video with the still poster', () => {
    renderWithProviders(ui(false), { locale: 'ar' })
    const v = screen.getByTestId('a') as HTMLVideoElement
    expect(v.muted).toBe(true)
    expect(v.loop).toBe(true)
    expect(v).toHaveAttribute('autoplay')
    expect(v).toHaveAttribute('playsinline')
    expect(v).toHaveAttribute('poster', 'https://v.test/a.webp')
    expect(v).toHaveAttribute('preload', 'metadata')
    expect(v.controls).toBe(false)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
  })

  it('shows no sound icon when the clip has no sound', () => {
    renderWithProviders(ui(false), { locale: 'ar' })
    expect(screen.queryByTestId('sticker-video-sound')).not.toBeInTheDocument()
  })

  it('one tap turns the sound on, a second tap mutes again', () => {
    renderWithProviders(ui(true), { locale: 'ar' })
    const v = screen.getByTestId('a') as HTMLVideoElement
    const btn = screen.getByRole('button', { name: stickerCopy.ar.playSound })
    fireEvent.click(btn)
    expect(v.muted).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: stickerCopy.ar.muteSound }))
    expect(v.muted).toBe(true)
    expect(screen.getByRole('button', { name: stickerCopy.ar.playSound })).toBeInTheDocument()
  })

  it('only one clip has sound at a time', () => {
    renderWithProviders(<>{ui(true, 'a')}{ui(true, 'b')}</>, { locale: 'en' })
    const [a, b] = [screen.getByTestId('a') as HTMLVideoElement, screen.getByTestId('b') as HTMLVideoElement]
    const [btnA, btnB] = screen.getAllByTestId('sticker-video-sound')
    fireEvent.click(btnA!)
    expect(a.muted).toBe(false)
    fireEvent.click(btnB!)
    expect(b.muted).toBe(false)
    expect(a.muted).toBe(true)
  })

  it('falls back to the still poster when the clip cannot load, and never throws when play() is refused', async () => {
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError'))
    renderWithProviders(ui(true), { locale: 'ar' })
    fireEvent.error(screen.getByTestId('a'))
    const img = await screen.findByTestId('a-poster')
    expect(img).toHaveAttribute('src', 'https://v.test/a.webp')
    expect(screen.queryByTestId('sticker-video-sound')).not.toBeInTheDocument()
  })

  it('stays a poster with reduced motion until tapped', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    renderWithProviders(ui(false), { locale: "ar" })
    const v = screen.getByTestId('a') as HTMLVideoElement
    expect(v).not.toHaveAttribute('autoplay')
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    fireEvent.click(v)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
  })
})

describe('in the chat', () => {
  const conv: ChatConversation = {
    id: 'c1', type: 'family_group', familyId: 'f1', learnerId: null, title: 'Group c1', state: 'open', needsReply: false,
    lastSeq: '1', lastActivityAt: '2026-12-24T08:00:00.000Z', archivedAt: null, unreadCount: 0, viewerMayWrite: true,
  }
  const videoMessage: ChatMessage = {
    id: 'm1', conversationId: 'c1', seq: '1', authorKind: 'contact', authorId: 'p1', authorDisplayName: 'Parent P', type: 'image', body: 'شكرا',
    visibility: 'customer', moderation: 'published', clientMessageId: null, deletedForAll: false, createdAt: '2026-12-24T08:00:00.000Z', sticker: true,
    attachments: [{ id: 'a1', kind: 'image', mimeType: 'image/webp', byteSize: 5000, url: 'https://img.test/poster.webp', thumbnailUrl: null }],
    stickerVideo: { id: 'v1', kind: 'video', mimeType: 'video/mp4', byteSize: 900000, url: 'https://img.test/clip.mp4', durationMs: 6000, hasAudio: true },
  }
  function setup(messages: ChatMessage[]) {
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
    HTMLMediaElement.prototype.pause = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
      if (path === '/me') return json(ADMIN)
      if (path === '/conversations') return json({ conversations: [conv] })
      if (path === '/conversations/c1') return json(conv)
      if (path === '/conversations/c1/messages') return json({ messages, nextBefore: null })
      if (path === '/me/supervisor-tabs') return json({ tabs: [] })
      if (path === '/stickers/home') return json({ enabled: true, favourites: [], mostUsed: [], mine: [], sections: [], shapes: [] })
      return json({ items: [], messages: [], pins: [], conversations: [], presence: [] })
    }))
  }
  afterEach(() => vi.unstubAllGlobals())
  const renderChat = () =>
    renderWithProviders(<Routes><Route path="/chat/:conversationId" element={<ChatPage />} /></Routes>, { route: '/chat/c1', staff: ADMIN, locale: 'ar' })

  it('a video sticker plays muted and looping with the poster, with no caption, and a sound icon', async () => {
    setup([videoMessage])
    renderChat()
    const v = (await screen.findByTestId('sticker-video')) as HTMLVideoElement
    expect(v).toHaveAttribute('src', 'https://img.test/clip.mp4')
    expect(v).toHaveAttribute('poster', 'https://img.test/poster.webp')
    expect(v.muted).toBe(true)
    expect(v.loop).toBe(true)
    expect(v.closest('.bubble')).toHaveClass('bubble--sticker')
    expect(screen.queryByText('شكرا')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: stickerCopy.ar.playSound })).toBeInTheDocument()
  })

  it('an older server (no clip field) still shows the still sticker', async () => {
    setup([{ ...videoMessage, stickerVideo: undefined }])
    renderChat()
    expect(await screen.findByTestId('sticker-image')).toHaveAttribute('src', 'https://img.test/poster.webp')
    expect(screen.queryByTestId('sticker-video')).not.toBeInTheDocument()
  })

  it.each([
    ['ar', stickerCopy.ar],
    ['en', stickerCopy.en],
  ] as const)('the create chooser has three choices (%s)', async (locale, S) => {
    setup([])
    renderWithProviders(<Routes><Route path="/chat/:conversationId" element={<ChatPage />} /></Routes>, { route: '/chat/c1', staff: ADMIN, locale })
    fireEvent.click(await screen.findByRole('button', { name: S.button }))
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(S.create) }))
    expect(await screen.findByRole('button', { name: S.fromPhoto })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: S.wordsOnly })).toBeInTheDocument()
    const video = screen.getByRole('button', { name: S.fromVideo })
    expect(video).toBeInTheDocument()
    fireEvent.click(video)
    await waitFor(() => expect(screen.getByTestId('sticker-video-record')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: S.recordNow })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: S.pickVideo })).toBeInTheDocument()
  })
})
