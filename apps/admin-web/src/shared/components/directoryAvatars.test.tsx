import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Avatar } from './Avatar'
import { resetDirectoryAvatars } from './directoryAvatars'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'

afterEach(() => {
  resetDirectoryAvatars()
  vi.unstubAllGlobals()
})

describe('generated pictures on list screens', () => {
  it('asks once for everyone on screen, then shows the picture; letters while waiting and when there is none', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ urls: { [`staff:${A}`]: '/media/avatars/staff.a?x=1', [`teacher:${B}`]: null } }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(
      <>
        <Avatar name="Dina" kind="staff" id={A} />
        <Avatar name="Zeina" kind="teacher" id={B} />
        <Avatar name="Dina again" kind="staff" id={A} />
      </>,
    )
    expect(container.querySelectorAll('img')).toHaveLength(0)
    expect(screen.getAllByText('D').length).toBeGreaterThan(0)
    await waitFor(() => expect(container.querySelectorAll('img')).toHaveLength(2))
    const calls = fetchMock.mock.calls.filter(([u]) => /avatars\/resolve/.test(String(u)))
    expect(calls).toHaveLength(1)
    expect(container.textContent).toContain('Z')
  })

  it('an explicit picture is used and nothing is asked', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<Avatar name="Dina" src="/p.png" kind="staff" id={A} />)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/p.png')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a failed lookup leaves the letters', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })))
    const { container } = render(<Avatar name="Dina" kind="staff" id={A} />)
    await new Promise((r) => setTimeout(r, 80))
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('D')
  })
})
