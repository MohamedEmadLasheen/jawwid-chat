import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { renderWithProviders } from '@/test/utils'
import { GroupTimesDialog } from './GroupTimesDialog'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
const subject = (id: string, isPrimary: boolean, course: string, times: Array<{ weekday: number; time: string }>) => ({
  id, isPrimary, course: { id: `c-${id}`, name: course }, teacher: { id: 't', name: 'T' }, supervisor: null, conversationId: 'cv-1',
  package: null, extrasLeft: 0, times, durationMinutes: 30,
})

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && /\/conversations\/cv-1\/learners$/.test(url)) {
      return json({ learners: [{ id: 'k-1', name: 'Child One', course: { id: 'c-p', name: 'Quran' }, schedule: [{ weekday: 1, start: '16:00', durationMinutes: 30, timezone: 'UTC' }] }] })
    }
    if (method === 'GET' && /\/learners\/k-1\/subjects$/.test(url)) {
      return json([subject('p', true, 'Quran', [{ weekday: 1, time: '16:00' }]), subject('s-2', false, 'Arabic', [{ weekday: 3, time: '17:00' }])])
    }
    if (method === 'POST' && /\/schedule-batch$/.test(url)) return json({ changed: 1 }, 201)
    return json({ error: { code: 'unrouted', message: url } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('GroupTimesDialog', () => {
  it('lists each subject of the child; saving with nothing ticked sends nothing', async () => {
    const user = userEvent.setup()
    renderWithProviders(<GroupTimesDialog conversationId="cv-1" name="Group" onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/Arabic/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /save|حفظ/i }))
    expect(fetchMock.mock.calls.some(([u]) => /schedule-batch/.test(String(u)))).toBe(false)
  })

  it('ticking one subject sends one batch item for that subject only', async () => {
    const user = userEvent.setup()
    const onDone = vi.fn()
    renderWithProviders(<GroupTimesDialog conversationId="cv-1" name="Group" onClose={() => {}} onDone={onDone} />)
    await screen.findByText(/Arabic/)
    const boxes = await screen.findAllByRole('checkbox')
    await user.click(boxes[1]!)
    await user.click(screen.getByRole('button', { name: /save|حفظ/i }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    const call = fetchMock.mock.calls.find(([u]) => /schedule-batch/.test(String(u)))!
    const body = JSON.parse(String((call[1] as RequestInit).body))
    expect(body.items).toHaveLength(1)
    expect(body.items[0]).toMatchObject({ learnerId: 'k-1', subjectId: 's-2', slots: [{ weekday: 3, start: '17:00', durationMinutes: 30 }] })
  })
})
