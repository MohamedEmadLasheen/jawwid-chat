import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders, makeStaff } from '@/test/utils'
import type { ChatConversation } from './chatApi'

const fakeSocket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))

const { ConversationList } = await import('./ConversationList')

const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })
const row = (id: string, title: string, subject?: { id: string | null; name: string }): ChatConversation => ({
  id, type: 'student_group', familyId: 'f', learnerId: 'l1', title, state: 'open', needsReply: false, lastSeq: '1',
  lastActivityAt: '2026-10-14T08:00:00.000Z', archivedAt: null, unreadCount: 0, ...(subject ? { subject } : {}),
})

// PD-97: a student with several subjects shows the subject on EVERY chat, the primary subject's included.
describe('the subject beside a student chat in the list', () => {
  it('names the primary subject chat, and does not repeat a subject the title already carries', async () => {
    renderWithProviders(
      <ConversationList
        conversations={[
          row('c1', 'Adam · Jawwid', { id: null, name: 'Quran' }),
          row('c2', 'Adam · Arabic · Jawwid', { id: 's1', name: 'Arabic' }),
        ]}
        selectedId={null}
        onSelect={() => {}}
      />,
      { staff: ADMIN },
    )
    const shown = await screen.findAllByTestId('conv-subject')
    expect(shown.map((n) => n.textContent)).toEqual(['Quran'])
  })

  it('shows nothing for a student with one subject', async () => {
    renderWithProviders(<ConversationList conversations={[row('c3', 'Malak · Jawwid')]} selectedId={null} onSelect={() => {}} />, { staff: ADMIN })
    await screen.findByText('Malak · Jawwid')
    expect(screen.queryByTestId('conv-subject')).toBeNull()
  })
})
