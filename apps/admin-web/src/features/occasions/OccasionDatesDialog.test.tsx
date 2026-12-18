import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { OccasionDatesDialog } from './OccasionDatesDialog'

/**
 * The edit form for the two optional dates of a staff member, teacher or parent (owner 2026-12-17: the Occasions page is
 * gone; the dates live on the person). `fetch` is answered at the network boundary.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let fetchMock: ReturnType<typeof vi.fn>
let person: Record<string, unknown>
const patches = () => fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'PATCH')

beforeEach(() => {
  tokenStore.set({ accessToken: 'tok', refreshToken: 'ref' } as never)
  person = { kind: 'teacher', id: 't-1', name: 'Teacher One', joinedOn: null, birth: null }
  fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') return json({ ...person, ...JSON.parse(String(init.body)) })
    return json(person)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const staff = makeStaff({ role: 'manager' })

describe('Birth and joining dates (edit form)', () => {
  it('fills in a person who has none: sends only the dates that were entered', async () => {
    const onClose = vi.fn()
    renderWithProviders(<OccasionDatesDialog kind="teacher" id="t-1" name="Teacher One" onClose={onClose} />, { staff })
    const birth = await screen.findByLabelText('Date of birth')
    fireEvent.change(birth, { target: { value: '1990-02-28' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(String(patches()[0]![0])).toMatch(/\/occasions\/people\/teacher\/t-1$/)
    expect(JSON.parse(String((patches()[0]![1] as RequestInit).body))).toEqual({ birthDate: '1990-02-28' })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('shows what is stored, and clearing a date sends null', async () => {
    person = { ...person, joinedOn: '2024-09-01', birth: { month: 2, day: 28, year: 1990, source: 'profile' } }
    renderWithProviders(<OccasionDatesDialog kind="teacher" id="t-1" name="Teacher One" onClose={() => {}} />, { staff })
    expect(await screen.findByLabelText('Date of birth')).toHaveValue('1990-02-28')
    expect(screen.getByLabelText('Joining date')).toHaveValue('2024-09-01')
    fireEvent.change(screen.getByLabelText('Joining date'), { target: { value: '' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(JSON.parse(String((patches()[0]![1] as RequestInit).body))).toEqual({ joinedOn: null })
  })

  it('refuses a day in the future before anything is sent, and says only the day and month are stored when no year was kept', async () => {
    person = { ...person, birth: { month: 3, day: 4, year: null, source: 'profile' } }
    renderWithProviders(<OccasionDatesDialog kind="teacher" id="t-1" name="Teacher One" onClose={() => {}} />, { staff })
    expect(await screen.findByText(/Only the day and month are stored/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Joining date'), { target: { value: '2999-01-01' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Choose a day that is not in the future.')).toBeInTheDocument()
    expect(patches()).toHaveLength(0)
  })

  it('is in Arabic with the owner’s two labels', async () => {
    renderWithProviders(<OccasionDatesDialog kind="staff" id="s-1" name="Staff One" onClose={() => {}} />, { staff, locale: 'ar' })
    expect(await screen.findByLabelText('تاريخ الميلاد')).toBeInTheDocument()
    expect(screen.getByLabelText('تاريخ الانضمام')).toBeInTheDocument()
  })
})
