import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders, makeStaff } from '@/test/utils'
import { isGroupConversation } from '@/features/calls-page/model'
import { isGroup } from './chatView'
import type { ChatConversation } from './chatApi'

const start = vi.fn()
vi.mock('@/features/calls/CallProvider', () => ({
  useCall: () => ({ state: { phase: 'idle' }, controller: { start } }),
}))
let canCall = true
vi.mock('@/features/calls/useCallCapability', () => ({
  useCallCapability: () => ({ canCall }),
}))

const { CallButton } = await import('./ThreadCalls')

const KINDS = ['direct', 'student_group', 'class_group', 'family_group', 'trial_group', 'teacher_supervision', 'department_room', 'official'] as const
const conv = (type: string) => ({ id: 'c1', type }) as unknown as ChatConversation

describe('the call label is decided by ONE check on the conversation kind (PD-63)', () => {
  it.each(KINDS)('%s: the thread, the list and the Calls page agree', (type) => {
    expect(isGroupConversation(conv(type))).toBe(isGroup(conv(type)))
    expect(isGroup(conv(type))).toBe(type !== 'direct')
  })

  it('a family group is a GROUP call, not one-to-one; a direct chat is the plain Call', () => {
    const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })
    const family = renderWithProviders(<CallButton conversationId="c1" peerLabel="Family" isGroup={isGroup(conv('family_group'))} />, { staff: ADMIN })
    expect(screen.getByRole('button', { name: 'Group call' })).toBeTruthy()
    family.unmount()
    renderWithProviders(<CallButton conversationId="c2" peerLabel="Parent" isGroup={isGroup(conv('direct'))} />, { staff: ADMIN })
    expect(screen.getByRole('button', { name: 'Call' })).toBeTruthy()
  })

  it('the button is absent, not disabled, when the server says no', () => {
    canCall = false
    renderWithProviders(<CallButton conversationId="c1" peerLabel="X" isGroup />, { staff: makeStaff({ id: 'staff_a', role: 'admin' }) })
    expect(screen.queryByRole('button')).toBeNull()
    canCall = true
  })
})
