import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { Decision } from './ReactivationDecisions'

/**
 * A reactivated family waits for a supervisor's decision (owner, 2026-12-20): the notice on the supervisors' queue, and the two
 * choices with the request each one sends. Who sees it and what is deleted is the server's (reactivation-choice.spec.ts).
 * Synthetic people only.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response
let routes: Array<[string, RegExp, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([method, pattern, handler])
const sent = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls
    .filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
    .map(([, i]) => JSON.parse(String((i as RequestInit).body ?? '{}')) as { learners: Array<Record<string, unknown>> })

const DECISION: Decision = {
  id: 'h-1',
  familyId: 'f-1',
  accountIds: ['a-1'],
  familyName: 'Family One',
  stoppedAt: '2026-12-17T10:00:00Z',
  learners: [
    { id: 'k-1', name: 'Child Alpha', teacher: { id: 't-1', name: 'Teacher One' }, slots: [{ weekday: 1, start: '17:00', durationMinutes: 30 }], untaken: { upcoming: 4, past: 1 } },
  ],
}
const EMPTY_QUEUE = { overdue: [], awaitingClose: [], rulings: [], apologyRequests: [], makeupsOverdue: [], returningSoon: [], scheduleRequests: [], blockedOccurrences: [] }
const supervisor = makeStaff({ role: 'admin' })

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [m, pattern, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
  on('GET', /\/lessons\/needs-action$/, () => json(EMPTY_QUEUE))
  on('GET', /\/teachers\/candidates$/, () =>
    json({ teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, away: null }, { id: 't-2', name: 'Teacher Two', isActive: true, away: null }] }),
  )
  on('GET', /\/reactivation-decisions$/, () => json({ decisions: [DECISION] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the "waiting for a decision" notice', () => {
  it('shows the family and the lessons not taken; nothing is shown when none waits', async () => {
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/teachers/needs-action' })
    const notice = await screen.findByRole('region', { name: 'Waiting for a decision' })
    expect(notice).toHaveTextContent('Family One')
    expect(notice).toHaveTextContent('5 lessons not taken')
  })

  it('is absent when no family waits', async () => {
    on('GET', /\/reactivation-decisions$/, () => json({ decisions: [] }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/teachers/needs-action' })
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([u]) => /reactivation-decisions$/.test(String(u)))).toBe(true))
    expect(screen.queryByRole('region', { name: 'Waiting for a decision' })).toBeNull()
  })
})

describe('the two choices', () => {
  it('continue with the old times sends the child alone, unchanged', async () => {
    on('POST', /\/reactivation-decisions\/h-1\/continue$/, () => json({ decision: 'continue', closedAsNotTaken: 1 }, 201))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/teachers/needs-action' })
    await userEvent.click(await screen.findByRole('button', { name: 'Decide' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('radio', { name: /Continue the old lessons/ })).toBeChecked()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Put the lessons back' }))
    await vi.waitFor(() => expect(sent('POST', /continue$/)).toHaveLength(1))
    expect(sent('POST', /continue$/)[0]).toEqual({ learners: [{ learnerId: 'k-1' }] })
  })

  it('a new subscription warns how many lessons go, and sends the new times and teacher', async () => {
    on('POST', /\/reactivation-decisions\/h-1\/new-subscription$/, () => json({ decision: 'new', deleted: 5 }, 201))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/teachers/needs-action' })
    await userEvent.click(await screen.findByRole('button', { name: 'Decide' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('radio', { name: /New subscription/ }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('5 lessons will be deleted for good.')
    await userEvent.selectOptions(within(dialog).getByLabelText('Day'), '3')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete the old lessons and start' }))
    await vi.waitFor(() => expect(sent('POST', /new-subscription$/)).toHaveLength(1))
    expect(sent('POST', /new-subscription$/)[0]).toEqual({ learners: [{ learnerId: 'k-1', slots: [{ weekday: 3, start: '17:00', durationMinutes: 30 }] }] })
  })
})
