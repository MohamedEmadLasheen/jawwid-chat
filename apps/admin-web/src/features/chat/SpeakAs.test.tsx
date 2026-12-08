import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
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
    await userEvent.type(box, 'first{Enter}')
    expect(sent[0]?.speakAs).toBeUndefined()
    await userEvent.click(screen.getByRole('button', { name: 'As Supervisor One' }))
    await userEvent.type(box, 'second{Enter}')
    expect(sent[1]?.speakAs).toBe('supervisor')
    await userEvent.type(box, 'third{Enter}')
    expect(sent[2]?.speakAs).toBeUndefined() // back to my own name
  })

  it('offers no choice to someone without the permission', () => {
    setup(null)
    expect(screen.queryByRole('button', { name: /^As / })).toBeNull()
  })
})
