import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ChatConversation } from './chatApi'
import { ConversationAvatar, conversationPhoto, observedPair } from './chatView'

const member = (actorId: string, name: string, avatarUrl: string | null) => ({
  actorId,
  actorKind: 'staff',
  memberRole: 'admin',
  isSilent: false,
  displayName: name,
  avatarUrl,
})
const direct = (members: ReturnType<typeof member>[]) => ({ id: 'd1', type: 'direct', title: null, members }) as unknown as ChatConversation

describe('private chat pictures', () => {
  const dina = member('dina', 'Dina', '/media/avatars/staff.dina')
  const parent = member('parent', 'Parent', '/media/avatars/contact.parent')
  const me = member('me', 'Me', '/media/avatars/staff.me')

  it('a member sees only the other person, never a pair', () => {
    const c = direct([me, dina])
    expect(observedPair(c, 'me')).toBeNull()
    expect(conversationPhoto(c, 'me')).toBe('/media/avatars/staff.dina')
    const { container } = render(<ConversationAvatar c={c} name="Dina" selfId="me" />)
    expect(container.querySelector('.pair-avatar')).toBeNull()
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })

  it('an overseer sees both people, each by their own picture', () => {
    const c = direct([dina, parent])
    expect(observedPair(c, 'admin')).toHaveLength(2)
    const { container } = render(<ConversationAvatar c={c} name="Dina — Parent" selfId="admin" />)
    const srcs = Array.from(container.querySelectorAll('.pair-avatar img')).map((i) => i.getAttribute('src'))
    expect(srcs).toEqual(['/media/avatars/staff.dina', '/media/avatars/contact.parent'])
  })

  it('a person with no picture falls back to initials inside the pair', () => {
    const c = direct([dina, member('p2', 'Zeina', null)])
    const { container } = render(<ConversationAvatar c={c} name="x" selfId="admin" />)
    expect(container.querySelectorAll('.pair-avatar img')).toHaveLength(1)
    expect(container.querySelector('.pair-avatar')?.textContent).toBe('Z')
  })

  it('groups never draw a pair', () => {
    const c = { ...direct([dina, parent]), type: 'family_group' } as ChatConversation
    expect(observedPair(c, 'admin')).toBeNull()
  })
})
