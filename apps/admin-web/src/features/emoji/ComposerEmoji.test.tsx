import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ChatComposer } from '../chat/ChatComposer'

const data = readFileSync(resolve(__dirname, '../../../public/emoji/emoji-data.json'), 'utf8')
const json = (b: string) => new Response(b, { status: 200, headers: { 'Content-Type': 'application/json' } })

describe('the emoji button in the message box (private chats and groups share this box)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('emoji-data') ? json(data) : json(JSON.stringify({ quickReplies: [], candidates: [] })))))
  })
  afterEach(() => vi.unstubAllGlobals())

  function open(props: Partial<Parameters<typeof ChatComposer>[0]> = {}) {
    const onSend = vi.fn()
    renderWithProviders(<ChatComposer onSend={onSend} reply={null} onCancelReply={() => undefined} conversationId="c-1" {...props} />, {
      staff: makeStaff({ id: 's-1', role: 'admin' }),
    })
    return { onSend, box: screen.getByRole('combobox') as HTMLTextAreaElement }
  }

  it('has the button, and the picker is not fetched until it is pressed', () => {
    open()
    expect(screen.getByRole('button', { name: 'Emoji' })).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalledWith('/emoji/emoji-data.json')
  })

  it('inserts at the caret, keeps the picker open, and sends complex emoji whole', async () => {
    const { onSend, box } = open()
    fireEvent.change(box, { target: { value: 'سلام ' } })
    box.setSelectionRange(5, 5)
    fireEvent.click(screen.getByRole('button', { name: 'Emoji' }))
    const panel = await screen.findByRole('dialog')
    await within(panel).findByRole('heading', { name: 'Flags' })

    fireEvent.click(within(panel).getByText('🇪🇬'))
    fireEvent.click(within(panel).getByText('🧑‍🩰'))
    fireEvent.click(within(panel).getByText('🫪'))
    expect(box.value).toBe('سلام 🇪🇬🧑‍🩰🫪')
    expect(screen.getByRole('dialog')).toBeInTheDocument() // still open

    // a pick in the middle of the text goes where the caret is
    box.setSelectionRange(0, 0)
    fireEvent.click(within(panel).getByText('😀'))
    expect(box.value).toBe('😀سلام 🇪🇬🧑‍🩰🫪')

    // pressing in the message box (to move the caret) does not close the picker
    fireEvent.pointerDown(box)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ body: '😀سلام 🇪🇬🧑‍🩰🫪' }))
  })

  it('is there while editing a message too, and Esc closes only the picker', async () => {
    open({ editing: { messageId: 'm1', body: 'old' } })
    fireEvent.click(screen.getByRole('button', { name: 'Emoji' }))
    await screen.findByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
