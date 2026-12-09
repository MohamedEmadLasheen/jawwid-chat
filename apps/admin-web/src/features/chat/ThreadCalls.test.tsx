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
let callType: 'direct' | 'group' | undefined
vi.mock('@/features/calls/useCallCapability', async (orig) => ({
  ...(await orig<typeof import('@/features/calls/useCallCapability')>()),
  useCallCapability: () => ({ canCall, callType }),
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

  describe("the server's callType decides the wording (PD-63); the conversation's kind is only the fallback", () => {
    const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })
    const label = (type: string) => {
      const r = renderWithProviders(<CallButton conversationId="c1" peerLabel="X" isGroup={isGroup(conv(type))} />, { staff: ADMIN })
      const name = screen.getByRole('button').getAttribute('aria-label')
      r.unmount()
      return name
    }
    it('a direct chat that stays direct: "Call"', () => {
      callType = 'direct'
      expect(label('direct')).toBe('Call')
    })
    it('a direct chat that becomes a group call (it seats a third person): "Group call"', () => {
      callType = 'group'
      expect(label('direct')).toBe('Group call')
    })
    it('a group conversation: "Group call"', () => {
      callType = 'group'
      expect(label('family_group')).toBe('Group call')
    })
    it('an older server that sends no callType: the kind decides', () => {
      callType = undefined
      expect(label('direct')).toBe('Call')
      expect(label('student_group')).toBe('Group call')
    })
    it('pressing it starts the call the label says', () => {
      callType = 'group'
      start.mockClear()
      renderWithProviders(<CallButton conversationId="c1" peerLabel="X" isGroup={false} />, { staff: ADMIN })
      screen.getByRole('button').click()
      expect(start).toHaveBeenCalledWith(expect.objectContaining({ isGroup: true }))
    })
  })
})
