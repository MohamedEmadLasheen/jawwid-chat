import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TypingBubble } from './TypingBubble'

let locale = 'en'
vi.mock('@/core/i18n/I18nProvider', () => ({ useI18n: () => ({ locale }) }))

const omar = { actorId: 'a1', name: 'Omar', activity: 'typing' as const }
const huda = { actorId: 'a2', name: 'Huda', activity: 'recording' as const }

describe('TypingBubble', () => {
  it('renders nothing when nobody is live', () => {
    locale = 'en'
    const { container } = render(<ol><TypingBubble typers={[]} showName /></ol>)
    expect(container.querySelector('li')).toBeNull()
  })

  it('typing: three dots, with the name above in a group and no sentence', () => {
    locale = 'en'
    render(<ol><TypingBubble typers={[omar]} showName /></ol>)
    const bubble = screen.getByTestId('live-bubble')
    expect(bubble).toHaveAttribute('data-activity', 'typing')
    expect(bubble.querySelectorAll('.cw-live__dots i')).toHaveLength(3)
    expect(screen.getByText('Omar')).toBeInTheDocument()
    expect(screen.queryByText(/typing…/)).not.toBeInTheDocument()
  })

  it('a one-to-one chat shows no name', () => {
    locale = 'en'
    render(<ol><TypingBubble typers={[omar]} showName={false} /></ol>)
    expect(screen.queryByText('Omar')).not.toBeInTheDocument()
  })

  it('recording outranks typing and shows the mic with the Arabic words', () => {
    locale = 'ar'
    render(<ol><TypingBubble typers={[omar, huda]} showName /></ol>)
    const bubble = screen.getByTestId('live-bubble')
    expect(bubble).toHaveAttribute('data-activity', 'recording')
    expect(screen.getByText('بيسجّل...')).toBeInTheDocument()
    expect(screen.getByText('Huda')).toBeInTheDocument()
    expect(screen.queryByText('Omar')).not.toBeInTheDocument()
    expect(bubble.querySelector('.cw-live__dots')).toBeNull()
  })
})
