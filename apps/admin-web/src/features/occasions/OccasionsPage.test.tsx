import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import { formatBirthday, formatJoined } from './copy'

/** The Occasions page against a mocked API: the list, the filter, what a save sends, and the read-only student. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })
const admin = makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' })

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any, url: URL) => unknown
function server(routes: Record<string, Handler | object>) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    const path = url.pathname.replace(/^.*\/api\/v1/, '')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    if (key in routes) {
      const r = routes[key]!
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      const out = typeof r === 'function' ? (r as Handler)(body, url) : r
      if (out && typeof out === 'object' && '__status' in out) {
        const o = out as { __status: number; body: unknown }
        return jsonResponse(o.body, o.__status)
      }
      return jsonResponse(out)
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: `no route ${key}` } }, 404)
  })
}

const person = (over: Record<string, unknown> = {}) => ({
  kind: 'staff', id: 's1', name: 'Sara Staff', familyId: null, isActive: true,
  joinedOn: '2025-03-04', joinedSource: 'admin',
  birth: { month: 6, day: 21, year: 1990, source: 'profile' },
  optedOut: false, familyOptedOut: false,
  ...over,
})

const STAFF = person()
const PARENT = person({ kind: 'contact', id: 'c1', name: 'Pat Parent', familyId: 'f1', birth: null, joinedOn: null, joinedSource: null })
const KID = person({
  kind: 'learner', id: 'l1', name: 'Kid Learner', familyId: 'f1',
  birth: { month: 2, day: 9, year: 2016, source: 'enrolment' }, familyOptedOut: true,
})
const ALL = [STAFF, PARENT, KID]

const listRoute: Handler = (_b, url) => {
  const kind = url.searchParams.get('kind')
  const people = ALL.filter((p) => !kind || p.kind === kind)
  return { people, nextOffset: null }
}

function render(locale: 'en' | 'ar' = 'en', staff = superAdmin) {
  return renderWithProviders(<AppRoutes />, { staff, route: '/occasions', locale })
}

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const calls = (fetchMock: ReturnType<typeof server>, method: string, path: string) =>
  fetchMock.mock.calls.filter(([u, i]) => (i?.method ?? 'GET') === method && String(u).includes(path))

describe('Occasions page', () => {
  it('lists people with birthday (year for staff only), joining day and the greetings status', async () => {
    vi.stubGlobal('fetch', server({ 'GET /occasions/people': listRoute }))
    render()
    expect(await screen.findByText('Sara Staff')).toBeInTheDocument()
    const staffRow = screen.getByText('Sara Staff').closest('tr')!
    expect(within(staffRow).getByText('21 Jun 1990')).toBeInTheDocument()
    expect(within(staffRow).getByText('4 Mar 2025')).toBeInTheDocument()
    const kidRow = screen.getByText('Kid Learner').closest('tr')!
    expect(within(kidRow).getByText('9 Feb')).toBeInTheDocument()
    expect(within(kidRow).getByText('Greetings off: the family')).toBeInTheDocument()
  })

  it('asks the server for one kind when the picker changes', async () => {
    const f = server({ 'GET /occasions/people': listRoute })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await screen.findByText('Sara Staff')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Who' }), 'learner')
    await waitFor(() => expect(screen.queryByText('Sara Staff')).not.toBeInTheDocument())
    expect(screen.getByText('Kid Learner')).toBeInTheDocument()
    expect(calls(f, 'GET', '/occasions/people').some(([u]) => String(u).includes('kind=learner'))).toBe(true)
  })

  it('loads more with nextOffset', async () => {
    const f = server({
      'GET /occasions/people': (_b: unknown, url: URL) =>
        url.searchParams.get('offset') === '0' ? { people: [STAFF], nextOffset: 1 } : { people: [PARENT], nextOffset: null },
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await screen.findByText('Sara Staff')
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Pat Parent')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('sends only the changed fields', async () => {
    const f = server({
      'GET /occasions/people': listRoute,
      'PATCH /occasions/people/staff/s1': (b: unknown) => ({ ...STAFF, ...(b as object) }),
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit Sara Staff' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('switch', { name: 'Do not greet this person' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/occasions/people/staff/s1')).toHaveLength(1))
    expect(JSON.parse(String(calls(f, 'PATCH', '/occasions/people/staff/s1')[0]![1]!.body))).toEqual({ optedOut: true })
    expect(calls(f, 'PATCH', '/occasions/families')).toHaveLength(0)
  })

  it('changes the birthday as a month and a day together', async () => {
    const f = server({
      'GET /occasions/people': listRoute,
      'PATCH /occasions/people/staff/s1': (b: unknown) => ({ ...STAFF, ...(b as object) }),
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit Sara Staff' }))
    const dialog = await screen.findByRole('dialog')
    const day = within(dialog).getByLabelText('Day')
    await user.clear(day)
    await user.type(day, '22')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/occasions/people/staff/s1')).toHaveLength(1))
    expect(JSON.parse(String(calls(f, 'PATCH', '/occasions/people/staff/s1')[0]![1]!.body))).toEqual({ birthMonth: 6, birthDay: 22 })
  })

  it('refuses a month without a day before asking the server', async () => {
    const f = server({ 'GET /occasions/people': listRoute })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit Pat Parent' }))
    const dialog = await screen.findByRole('dialog')
    await chooseOption(user, within(dialog).getByRole('combobox', { name: 'Month' }), '3')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Choose both the month and the day, or neither.')).toBeInTheDocument()
    expect(calls(f, 'PATCH', '/occasions')).toHaveLength(0)
  })

  it('shows an enrolment birth date read only, and the family switch calls the family endpoint', async () => {
    const f = server({
      'GET /occasions/people': listRoute,
      'PATCH /occasions/families/f1': (b: unknown) => ({ familyId: 'f1', optedOut: (b as { optedOut: boolean }).optedOut }),
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit Kid Learner' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('note')).toHaveTextContent('lives in the student')
    expect(within(dialog).queryByLabelText('Day')).not.toBeInTheDocument()
    const family = within(dialog).getByRole('switch', { name: 'Do not greet this family' })
    expect(family).toBeChecked()
    await user.click(family)
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/occasions/families/f1')).toHaveLength(1))
    expect(JSON.parse(String(calls(f, 'PATCH', '/occasions/families/f1')[0]![1]!.body))).toEqual({ optedOut: false })
    expect(calls(f, 'PATCH', '/occasions/people')).toHaveLength(0)
  })

  it('locks the birth fields and shows the message when the server answers 409', async () => {
    const f = server({
      'GET /occasions/people': listRoute,
      'PATCH /occasions/people/contact/c1': {
        __status: 409,
        body: { error: { code: 'COMM.OCCASION_BIRTH_IN_ENROLMENT', message: 'Birth date lives in the student details.', message_ar: 'تاريخ الميلاد في بيانات الطالب.' } },
      },
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit Pat Parent' }))
    const dialog = await screen.findByRole('dialog')
    await chooseOption(user, within(dialog).getByRole('combobox', { name: 'Month' }), '3')
    await user.type(within(dialog).getByLabelText('Day'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Day')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('note')).toBeInTheDocument()
  })

  it('shows the forbidden state when the server refuses', async () => {
    vi.stubGlobal('fetch', server({
      'GET /occasions/people': { __status: 403, body: { error: { code: 'COMM.OCCASION_FORBIDDEN', message: 'no' } } },
    }))
    render()
    expect(await screen.findByText('Only the super admin and managers may open this page.')).toBeInTheDocument()
  })

  it('reads in Arabic, right to left, with Arabic numerals', async () => {
    vi.stubGlobal('fetch', server({ 'GET /occasions/people': listRoute }))
    render('ar')
    expect(await screen.findByRole('heading', { name: 'المناسبات' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    const row = (await screen.findByText('Sara Staff')).closest('tr')!
    expect(within(row).getByText('٢١ يونيو ١٩٩٠')).toBeInTheDocument()
    expect(within(row).getByText('موظف')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'التهنئة متوقفة فقط' })).toBeInTheDocument()
  })
})

describe('Occasions navigation', () => {
  const labels = (role: Parameters<typeof destinationsFor>[0]) =>
    destinationsFor(role).flatMap((d) => entriesOf(d)).map((e) => e.path)

  it('is listed for the super admin and managers only', () => {
    expect(labels('super_admin')).toContain('/occasions')
    expect(labels('manager')).toContain('/occasions')
    for (const role of ['admin', 'coverage', 'finance', 'technical', 'academic'] as const) {
      expect(labels(role), role).not.toContain('/occasions')
    }
  })

  it('does not open for an admin: the page answers forbidden without asking', async () => {
    const f = server({ 'GET /occasions/people': listRoute })
    vi.stubGlobal('fetch', f)
    render('en', admin)
    await waitFor(() => expect(screen.queryByText('Sara Staff')).not.toBeInTheDocument())
    expect(calls(f, 'GET', '/occasions/people')).toHaveLength(0)
  })

  it('opens for a manager', async () => {
    vi.stubGlobal('fetch', server({ 'GET /occasions/people': listRoute }))
    render('en', manager)
    expect(await screen.findByText('Sara Staff')).toBeInTheDocument()
  })
})

describe('Occasions formatting', () => {
  it('formats a birthday and a joining day in both languages', () => {
    expect(formatBirthday({ month: 6, day: 21, year: null }, 'ar', true)).toBe('٢١ يونيو')
    expect(formatBirthday({ month: 6, day: 21, year: null }, 'en', true)).toBe('21 Jun')
    expect(formatBirthday({ month: 6, day: 21, year: 1990 }, 'en', false)).toBe('21 Jun')
    expect(formatJoined('2026-01-05', 'en')).toBe('5 Jan 2026')
  })
})
