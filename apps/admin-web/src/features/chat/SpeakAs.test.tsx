import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ChatComposer, type ComposerSend } from './ChatComposer'

/** PD-61 part 1: the composer's per-message choice of whose name the family sees. Synthetic people only. */
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })))
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const setup = (speakAsName: string | null) => {
  const sent: ComposerSend[] = []
  renderWithProviders(
    <ChatComposer conversationId="c1" reply={null} onCancelReply={() => undefined} onSend={(m) => sent.push(m)} speakAsName={speakAsName} />,
    { staff: makeStaff({ id: 'm1', name: 'Manager One', role: 'manager' }) },
  )
  return sent
}

describe('speak as the responsible supervisor', () => {
  it('defaults to my own name, and choosing the supervisor applies to ONE message only', async () => {
    const sent = setup('Supervisor One')
    const box = screen.getByRole('combobox', { name: 'Message' })
    await userEvent.type(box, 'first{Control>}{Enter}{/Control}')
    expect(sent[0]?.speakAs).toBeUndefined()
    await userEvent.click(screen.getByRole('button', { name: 'As Supervisor One' }))
    await userEvent.type(box, 'second{Control>}{Enter}{/Control}')
    expect(sent[1]?.speakAs).toBe('supervisor')
    await userEvent.type(box, 'third{Control>}{Enter}{/Control}')
    expect(sent[2]?.speakAs).toBeUndefined() // back to my own name
  })

  it('offers no choice to someone without the permission', () => {
    setup(null)
    expect(screen.queryByRole('button', { name: /^As / })).toBeNull()
  })
})

describe('composer Enter key', () => {
  it('Enter adds a new line and sends nothing; Ctrl+Enter and Cmd+Enter send; IME composing never sends', async () => {
    const sent = setup('Supervisor One')
    const box = screen.getByRole('combobox', { name: 'Message' })
    await userEvent.type(box, 'one{Enter}two')
    expect(sent).toHaveLength(0)
    expect((box as HTMLTextAreaElement).value).toBe('one\ntwo')
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, isComposing: true })
    expect(sent).toHaveLength(0)
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body).toBe('one\ntwo')
  })
})

describe('composer Enter key by device', () => {
  const device = (kind: 'desktop' | 'touch') =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: kind === 'desktop' ? query.includes('pointer: fine') : query.includes('pointer: coarse'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))

  it('desktop: Enter sends, Shift+Enter is a new line, IME composing never sends', async () => {
    device('desktop')
    const sent = setup(null)
    const box = screen.getByRole('combobox', { name: 'Message' }) as HTMLTextAreaElement
    await userEvent.type(box, 'one{Shift>}{Enter}{/Shift}two')
    expect(sent).toHaveLength(0)
    expect(box.value).toBe('one\ntwo')
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    expect(sent).toHaveLength(0)
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body).toBe('one\ntwo')
  })

  it('desktop shows the Enter hint on the box and the Send button; touch shows none', () => {
    device('desktop')
    setup(null)
    expect(screen.getByRole('combobox', { name: 'Message' })).toHaveAttribute('placeholder', expect.stringContaining('Enter to send, Shift+Enter for a new line'))
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('title', 'Send (Enter)')
  })

  it('touch: the return key is a new line and never sends', async () => {
    device('touch')
    const sent = setup(null)
    const box = screen.getByRole('combobox', { name: 'Message' }) as HTMLTextAreaElement
    await userEvent.type(box, 'one{Enter}two')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(sent).toHaveLength(0)
    expect(box.value).toBe('one\ntwo')
    expect(box.getAttribute('placeholder') ?? '').not.toMatch(/Enter/)
    expect(screen.getByRole('button', { name: 'Send' })).toHaveAttribute('title', 'Send')
  })
})
