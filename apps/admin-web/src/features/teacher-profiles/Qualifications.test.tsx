import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { TeacherFile } from '@/features/teacher-files/api'
import type { TeacherRecordsAccess } from '@/features/teacher-records/api'
import { useLocation } from 'react-router-dom'

/**
 * Credential review lives in two places now, and has no menu entry of its own: a Qualifications tab in the teacher's
 * file (that teacher's credentials only) and a "Needs review" filter on the Teachers list. The old address lands on
 * the filtered list. Who may see them is the server's answer (GET /lessons/access, then each read and each decision).
 * Synthetic people only.
 */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])

const owner = makeStaff({ id: 'o-1', name: 'QA Owner', role: 'super_admin' })
const manager = makeStaff({ id: 'm-1', name: 'QA Manager', role: 'manager' })
const RECORDS: TeacherRecordsAccess = {
  basis: 'super_admin',
  attendance: { view: true, record: true, decide: true },
  grants: { view: true, record: true },
  leaveBalance: true,
  amounts: false,
  opensFile: true,
}
const cert = { id: 'c-1', title: 'Ijazah in Tajweed', issuingOrganization: 'Al-Azhar', issuedOn: '2019-06-01T00:00:00Z', state: 'pending', reviewNote: null, mimeType: 'application/pdf', byteSize: 10 }
const profile = (teacherId: string, teacherName: string) => ({ profileId: `p-${teacherId}`, teacherId, teacherName, pendingCertificates: 1, certificates: [cert] })
const teacherFile = {
  access: { canEditPersonal: false, canWriteSupervision: true, canViewFinance: false },
  teacher: { id: 't-1', name: 'Teacher One', isActive: true, leftAt: null },
  personal: { fullName: 'Teacher One', phone: null, email: null, joinedOn: '2025-09-01', updatedAt: '2026-10-18T09:00:00Z', updatedBy: null },
  assignedStudents: [],
  supervision: { complaints: [], monthlyComments: [], daysOff: [] },
  employment: { teachingMarket: 'Gulf', studentCount: 0 },
  history: { bonuses: [], deductions: [] },
} as unknown as TeacherFile

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/teacher-records\/access$/, () => json(RECORDS))
  on('GET', /\/teacher-followup\/access$/, () => json({ enabled: false, canViewAll: false }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
  on('GET', /\/teacher-files$/, () => json({ access: { canEditPersonal: false, canWriteSupervision: true }, teachers: [
    { id: 't-1', name: 'Teacher One', isActive: true, studentCount: 0, openComplaints: 0 },
    { id: 't-2', name: 'Teacher Two', isActive: true, studentCount: 0, openComplaints: 0 },
  ] }))
  on('GET', /\/teacher-files\/t-1$/, () => json(teacherFile))
  on('GET', /\/teacher-profiles\/review$/, () => json({ profiles: [profile('t-2', 'Teacher Two')] }))
  on('GET', /\/teacher-profiles\/review\/teacher\/t-1$/, () => json({ profiles: [profile('t-1', 'Teacher One')] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe("the teacher file's Qualifications tab", () => {
  it("shows that teacher's credentials and nobody else's, read from the per-teacher route", async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/teachers/files/t-1?tab=qualifications' })
    expect(await screen.findByText('Ijazah in Tajweed')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => /\/teacher-profiles\/review\/teacher\/t-1$/.test(String(u)))).toBe(true)
    // The queue of everyone is not read for the file.
    expect(fetchMock.mock.calls.some(([u]) => /\/teacher-profiles\/review$/.test(String(u)))).toBe(false)
    expect(screen.getByRole('button', { name: 'Qualifications', pressed: true })).toBeInTheDocument()
  })

  it('is not offered to a role the server does not call a reviewer', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/teachers/files/t-1' })
    await screen.findByRole('button', { name: 'Overview' })
    expect(screen.queryByRole('button', { name: 'Qualifications' })).not.toBeInTheDocument()
  })
})

describe('the Teachers list: Needs review', () => {
  it('lists only the teachers with a credential waiting, with their count', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/teachers/files' })
    expect(await screen.findByText('Teacher One')).toBeInTheDocument()
    const filter = await screen.findByRole('button', { name: /Needs review/ })
    expect(filter).toHaveTextContent('1')
    filter.click()
    await waitFor(() => expect(screen.queryByText('Teacher One')).not.toBeInTheDocument())
    expect(screen.getByText('Teacher Two')).toBeInTheDocument()
  })

  it('is hidden when the server refuses the queue', async () => {
    on('GET', /\/teacher-profiles\/review$/, () => json({ error: { code: 'COMM.FORBIDDEN', message: 'no' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/teachers/files' })
    await screen.findByText('Teacher One')
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => /\/teacher-profiles\/review$/.test(String(u)))).toBe(true))
    expect(screen.queryByRole('button', { name: /Needs review/ })).not.toBeInTheDocument()
  })
})

describe('the old address', () => {
  it('lands on the Teachers list filtered to Needs review, for an operator and for the super admin', async () => {
    const op = renderWithProviders(<><AppRoutes /><Where /></>, { staff: manager, route: '/teacher-profiles' })
    await waitFor(() => expect(op.getByTestId('where').textContent).toBe('/teachers/files?show=review'))
    expect(await screen.findByText('Teacher Two')).toBeInTheDocument()
    expect(within(document.body).queryByText('Teacher One')).not.toBeInTheDocument()
    op.unmount()
    const sa = renderWithProviders(<><AppRoutes /><Where /></>, { staff: owner, route: '/teacher-profiles' })
    await waitFor(() => expect(sa.getByTestId('where').textContent).toBe('/admin/teachers?show=review'))
  })
})
