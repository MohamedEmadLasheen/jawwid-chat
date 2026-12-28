import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { DisciplineRecords } from './DisciplineRecords'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const manager = makeStaff({ id: 's-1', name: 'Manager', role: 'manager' })

const late = {
  id: 'v-1', kind: 'late', teacher: { id: 't-1', name: 'Teacher One' },
  lesson: { id: 'l-1', startsAt: '2026-12-25T20:00:00Z', learnerName: 'Child Alpha', note: null },
  occurredAt: '2026-12-25T20:00:00Z', month: '2026-12', lateMinutes: 20, note: null, recordedBy: { id: 's-1', name: 'Manager' },
  step: 1, suggestedDecision: null, decision: 'deduction_1', decisionNote: 'test', decidedBy: { id: 's-1', name: 'Manager' }, decidedAt: '2026-12-27T21:00:00Z', suspension: null,
}

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the teacher file lists the teacher\'s lateness, absences and decisions', () => {
  it('shows a recorded lateness and its deduction, asking for this teacher only', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) => json({ violations: [late] }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<DisciplineRecords teacherId="t-1" />, { staff: manager })
    expect(await screen.findByText('First deduction')).toBeInTheDocument()
    expect(screen.getByText('Lateness, absences and deductions')).toBeInTheDocument()
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/discipline\/violations\?.*teacherId=t-1/)
  })

  it('says so when nothing is recorded, and stays out of the way when the reader has no right to it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ violations: [] })))
    const { unmount } = renderWithProviders(<DisciplineRecords teacherId="t-1" />, { staff: manager })
    expect(await screen.findByText('No lateness, absence or deduction recorded.')).toBeInTheDocument()
    unmount()
    const denied = vi.fn(async () => json({ error: { code: 'COMM.DISCIPLINE_DENIED', message: 'no' } }, 403))
    vi.stubGlobal('fetch', denied)
    renderWithProviders(<DisciplineRecords teacherId="t-1" />, { staff: manager })
    await waitFor(() => expect(denied).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('Lateness, absences and deductions')).not.toBeInTheDocument())
    expect(screen.queryByText('Lateness, absences and deductions')).not.toBeInTheDocument()
  })
})
