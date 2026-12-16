import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { SearchPalette } from './SearchPalette'
import type { SearchResponse } from './types'

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

const empty = (): SearchResponse => ({
  query: '',
  truncated: false,
  groups: { family: [], student: [], teacher: [], staff: [] },
  filters: { departments: [], supervisors: [] },
})

const RESPONSE: SearchResponse = {
  query: 'sara',
  truncated: false,
  groups: {
    family: [
      {
        type: 'family', id: 'f1', title: 'Sara Family', subtitle: '2 children', status: 'active',
        matched: { field: 'phone', value: '…4567' }, path: '/families/f1',
        children: [
          { id: 's1', name: 'Omar', path: '/students/s1' },
          { id: 's2', name: 'Lina', path: '/students/s2' },
        ],
      },
    ],
    student: [
      {
        type: 'student', id: 's9', title: 'Sara Junior', subtitle: null, status: 'trial',
        matched: { field: 'teacher', value: 'Mr Ali' }, path: '/students/s9',
        family: { id: 'f9', name: 'Junior Family', path: '/families/f9' },
      },
    ],
    teacher: [{ type: 'teacher', id: 't1', title: 'Sarah Teacher', subtitle: null, status: 'paused', matched: { field: 'email', value: 'x@y.test' }, path: '/teachers/t1' }],
    staff: [{ type: 'staff', id: 'u1', title: 'Sara Staff', subtitle: 'Supervisor', status: 'ended', matched: null, path: '/staff/u1' }],
  },
  filters: { departments: [{ id: 'd1', name: 'Quran' }], supervisors: [{ id: 'sup1', name: 'Hind' }] },
}

const staff = makeStaff({ id: 'staff_sa', role: 'super_admin' })

function mockSearch(body: SearchResponse | (() => Response)) {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    const path = String(url).replace(/^.*\/api\/v1/, '').split('?')[0]!
    if (path === '/search') {
      if (typeof body === 'function') return body()
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const searchCalls = (m: ReturnType<typeof mockSearch>) =>
  m.mock.calls.map((c) => new URL(String(c[0]), 'http://x')).filter((u) => u.pathname.endsWith('/search'))

function mount(locale: 'en' | 'ar' = 'en', onClose = vi.fn()) {
  renderWithProviders(
    <>
      <SearchPalette onClose={onClose} />
      <Where />
    </>,
    { staff, locale },
  )
  return onClose
}

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('SearchPalette: people from the server', () => {
  it('does not ask the server for fewer than two characters', async () => {
    const fetchMock = mockSearch(RESPONSE)
    mount()
    await userEvent.type(screen.getByRole('combobox'), 's')
    await new Promise((r) => setTimeout(r, 400))
    expect(searchCalls(fetchMock)).toHaveLength(0)
  })

  it('groups by type with badge, status chip and the matched field line', async () => {
    mockSearch(RESPONSE)
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    const families = await screen.findByRole('group', { name: 'Families' })
    expect(within(families).getAllByText('Family').length).toBeGreaterThan(0)
    expect(within(families).getByText('Active')).toBeInTheDocument()
    expect(within(families).getByText((_, el) => el?.classList.contains('palette__matched') === true && el.textContent === 'phone: …4567')).toBeInTheDocument()
    expect(within(families).getByText('2 children')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Students' })).getByText('Trial')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Students' })).getByText('teacher: Mr Ali')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Teachers' })).getByText((_, el) => el?.classList.contains('palette__matched') === true && el.textContent === 'email: x@y.test')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Teachers' })).getByText('Paused')).toBeInTheDocument()
    const staffGroup = screen.getByRole('group', { name: 'Staff' })
    expect(within(staffGroup).getByText('Ended')).toBeInTheDocument()
    expect(within(staffGroup).queryByText(/name:/)).toBeNull()
  })

  it('opens a row on Enter and on click, and the child and family links open their own page', async () => {
    mockSearch(RESPONSE)
    const onClose = mount()
    const input = screen.getByRole('combobox')
    await userEvent.type(input, 'sara')
    await screen.findByRole('option', { name: /Sara Family/ })
    await userEvent.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/families/f1')
    expect(onClose).toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Lina' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/students/s2')
    await userEvent.click(screen.getByRole('button', { name: 'Junior Family' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/families/f9')
    await userEvent.click((await screen.findByRole('option', { name: /Teacher/ })))
    expect(screen.getByTestId('where')).toHaveTextContent('/teachers/t1')
  })

  it('moves with the arrow keys across groups', async () => {
    mockSearch(RESPONSE)
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    await screen.findByRole('option', { name: /Sara Junior/ })
    await userEvent.keyboard('{ArrowDown}')
    const options = screen.getAllByRole('option')
    expect(options[1]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Enter}')
    expect(screen.getByTestId('where')).toHaveTextContent('/students/s9')
  })

  it('sends the filters in the query string', async () => {
    const fetchMock = mockSearch(RESPONSE)
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    await screen.findByRole('option', { name: /Sara Family/ })
    await userEvent.click(screen.getByRole('button', { name: 'Students' }))
    await userEvent.click(screen.getByRole('button', { name: 'Teachers' }))
    await userEvent.click(screen.getByRole('button', { name: 'Paused' }))
    await waitFor(() => {
      const last = searchCalls(fetchMock).at(-1)!
      expect(last.searchParams.get('types')).toBe('student,teacher')
      expect(last.searchParams.get('status')).toBe('paused')
      expect(last.searchParams.get('q')).toBe('sara')
    })
    const dept = screen.getByRole('combobox', { name: 'Department' })
    await userEvent.click(dept)
    await userEvent.click(await screen.findByRole('option', { name: 'Quran' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Supervisor' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Hind' }))
    await waitFor(() => {
      const last = searchCalls(fetchMock).at(-1)!
      expect(last.searchParams.get('department')).toBe('d1')
      expect(last.searchParams.get('supervisor')).toBe('sup1')
    })
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => {
      const last = searchCalls(fetchMock).at(-1)!
      expect(last.searchParams.get('types')).toBeNull()
      expect(last.searchParams.get('status')).toBeNull()
      expect(last.searchParams.get('department')).toBeNull()
    })
  })

  it('hides the department and supervisor selects when the server offers none', async () => {
    mockSearch({ ...RESPONSE, filters: { departments: [], supervisors: [] } })
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    await screen.findByRole('option', { name: /Sara Family/ })
    expect(screen.queryByRole('combobox', { name: 'Department' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Supervisor' })).toBeNull()
  })

  it('says so when nothing matches', async () => {
    mockSearch({ ...empty(), query: 'zzzz' })
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'zzzz')
    expect(await screen.findByText(/No match for “zzzz”/)).toBeInTheDocument()
  })

  it('shows the narrow-the-search note when the server truncated', async () => {
    mockSearch({ ...RESPONSE, truncated: true })
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    expect(await screen.findByText(/More matches exist/)).toBeInTheDocument()
  })

  it('shows a loading spinner while the request is in flight', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/search')) {
        await gate
        return new Response(JSON.stringify(RESPONSE), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    expect(await screen.findByRole('status', { name: 'Searching…' })).toBeInTheDocument()
    release()
    await screen.findByRole('option', { name: /Sara Family/ })
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Searching…' })).toBeNull())
  })

  it('shows an error with a retry when the server fails', async () => {
    const fetchMock = mockSearch(() => new Response(JSON.stringify({ error: { code: 'BOOM', message: 'x' } }), { status: 500, headers: { 'Content-Type': 'application/json' } }))
    mount()
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    expect(await screen.findByRole('alert')).toHaveTextContent('Search is unavailable')
    const before = searchCalls(fetchMock).length
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(searchCalls(fetchMock).length).toBeGreaterThan(before))
  })

  it('works in Arabic: Arabic group names, status and matched field', async () => {
    mockSearch(RESPONSE)
    mount('ar')
    await userEvent.type(screen.getByRole('combobox'), 'sara')
    const families = await screen.findByRole('group', { name: 'العائلات' })
    expect(within(families).getByText('نشط')).toBeInTheDocument()
    expect(within(families).getByText((_, el) => el?.classList.contains('palette__matched') === true && el.textContent === 'هاتف: …4567')).toBeInTheDocument()
    expect(screen.getByText('الأبناء')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lina' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'الحالة' })).toBeInTheDocument()
  })
})
