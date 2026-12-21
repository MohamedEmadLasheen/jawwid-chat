import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Avatar, AVATAR_RETRIES } from './Avatar'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const failOnce = (container: HTMLElement) => fireEvent.error(container.querySelector('img')!)

describe('a picture that fails to load', () => {
  it('is asked for again, with a throw-away parameter, before the letters appear', () => {
    const { container } = render(<Avatar name="Dina Fathy" src="/media/avatars/staff.1.ctx?v=o&s=sig" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/avatars/staff.1.ctx?v=o&s=sig')

    failOnce(container)
    expect(container.querySelector('img')).not.toBeNull() // still waiting to retry, not letters yet
    act(() => void vi.advanceTimersByTime(700))
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/avatars/staff.1.ctx?v=o&s=sig&r=1')

    failOnce(container)
    act(() => void vi.advanceTimersByTime(1300))
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/avatars/staff.1.ctx?v=o&s=sig&r=2')

    failOnce(container) // the last retry failed too: letters
    expect(AVATAR_RETRIES).toBe(2)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('DF')
  })

  it('a retry that works keeps the picture', () => {
    const { container } = render(<Avatar name="Dina" src="/p.png" />)
    failOnce(container)
    act(() => void vi.advanceTimersByTime(700))
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/p.png?r=1')
    act(() => void vi.advanceTimersByTime(60_000))
    expect(container.querySelector('img')).not.toBeNull()
  })

  it('a different picture starts fresh', () => {
    const { container, rerender } = render(<Avatar name="Dina" src="/a.png" />)
    failOnce(container)
    act(() => void vi.advanceTimersByTime(700))
    rerender(<Avatar name="Dina" src="/b.png" />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/b.png')
  })
})
