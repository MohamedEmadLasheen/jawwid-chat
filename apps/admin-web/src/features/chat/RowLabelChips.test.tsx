import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { renderWithProviders, makeStaff } from '@/test/utils'
import type { ChatConversation, ChatLabel } from './chatApi'

const fakeSocket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))

const { ConversationList } = await import('./ConversationList')
const { RowLabelChips } = await import('./LabelsDialog')

const label = (id: string, name: string, color: string): ChatLabel => ({ id, name, color, ownerId: 'staff_a' }) as ChatLabel
const conv = (labels: ChatLabel[]): ChatConversation => ({
  id: 'c1', type: 'family_group', familyId: 'f', learnerId: null, title: 'Group one', state: 'open', needsReply: false, lastSeq: '1',
  lastActivityAt: '2026-10-14T08:00:00.000Z', archivedAt: null, unreadCount: 0, labels,
})
const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })

describe('a chat row\u2019s labels (like WhatsApp)', () => {
  const four = [label('1', 'Urgent', '1'), label('2', 'Parent', '2'), label('3', 'Tajweed', '4'), label('4', 'Trial', '5'), label('5', 'VIP', '6')]

  it('shows up to three chips, then one "+N" chip for the rest', () => {
    renderWithProviders(<RowLabelChips labels={four} more={(n) => `+${n}`} />, { staff: ADMIN })
    const line = screen.getByTestId('row-labels')
    expect(within(line).getByText('Urgent')).toBeInTheDocument()
    expect(within(line).getByText('Parent')).toBeInTheDocument()
    expect(within(line).getByText('Tajweed')).toBeInTheDocument()
    expect(within(line).queryByText('Trial')).toBeNull()
    expect(screen.getByTestId('row-labels-more')).toHaveTextContent('+2')
  })

  it('shows exactly three without a "+N", and nothing for none', () => {
    const { unmount } = renderWithProviders(<RowLabelChips labels={four.slice(0, 3)} more={(n) => `+${n}`} />, { staff: ADMIN })
    expect(screen.queryByTestId('row-labels-more')).toBeNull()
    unmount()
    renderWithProviders(<RowLabelChips labels={[]} more={(n) => `+${n}`} />, { staff: ADMIN })
    expect(screen.queryByTestId('row-labels')).toBeNull()
  })

  it('sits on the chat row in the list, under the last-message line', async () => {
    renderWithProviders(<ConversationList conversations={[conv(four)]} selectedId={null} onSelect={() => {}} />, { staff: ADMIN, locale: 'ar' })
    const line = await screen.findByTestId('row-labels')
    expect(line.className).toContain('cw-row__chips')
    expect(screen.getByTestId('row-labels-more')).toHaveTextContent('+2')
    // The old dots are gone: a label is no longer a bare colour mark.
    expect(document.querySelector('.cw-row__label')).toBeNull()
  })

  it('the +N chip reads left to right, so an Arabic row does not turn it into N+', () => {
    render(<RowLabelChips labels={[1, 2, 3, 4].map((n) => ({ id: String(n), name: `L${n}`, color: '1' }))} more={(n) => `+${n}`} />)
    expect(screen.getByTestId('row-labels-more')).toHaveAttribute('dir', 'ltr')
  })
})
