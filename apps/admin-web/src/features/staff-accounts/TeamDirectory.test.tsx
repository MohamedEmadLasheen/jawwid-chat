import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { AppRoutes } from '@/app/AppRoutes'
import type { StaffSummary, StaffWorkload } from '@/features/profile/api'

/**
 * The Team page, with `fetch` answered at the network boundary. It asks the
 * server for nothing new: the viewer's own profile says what they may list,
 * and the page then reads the team or the directory that answer names. Who
 * may read either is proven server-side (apps/api staff-profiles.spec.ts).
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const ZERO: StaffWorkload = {
  assignedFamilies: 0,
  studentsInAssignedFamilies: 0,
  parentContacts: 0,
  teachersOfAssignedStudents: 0,
  openConversations: 0,
  awaitingReply: 0,
  pendingApprovals: 0,
  directReports: 0,
}

function person(over: Partial<StaffSummary> = {}): StaffSummary {
  return {
    staffId: 'admin_a',
    displayName: 'Admin A',
    role: 'admin',
    jobTitle: null,
    avatarUrl: null,
    isActive: true,
    account: { hasLogin: true, status: 'active' },
    lastActivityAt: null,
    profileUpdatedAt: null,
    joinedAt: '2026-01-01T00:00:00.000Z',
    reportingManager: { staffId: 'manager_c', displayName: 'Manager C', role: 'manager' },
    responsibilities: [],
    workload: { ...ZERO, assignedFamilies: 2 },
    completeness: { complete: 5, total: 5, missing: [] },
    access: { relation: 'team', canEditProfessional: true, canManageResponsibilities: true, canManageReportingLine: false },
    ...over,
  }
}

const me = (viewer: { team: boolean; organizationOverview: boolean }) => ({ staffId: 'me', viewer })

/** One of the masthead's key numbers, by its label. */
const figure = (label: string) => screen.getByText(label, { selector: '.figure__label' }).closest('.figure') as HTMLElement

let asked: string[]
function serve(routes: Record<string, unknown>) {
  asked = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://x').pathname.replace(/^.*\/staff-profiles/, '/staff-profiles')
      if (path.startsWith('/staff-profiles')) asked.push(path)
      return path in routes ? json(routes[path]) : json({ error: { code: 'unrouted', message: path } }, 404)
    }),
  )
}

beforeEach(() => {
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the Team page, now the by-manager view of Staff accounts (/team redirects there)', () => {
  it('lists a manager\'s own team, each person linking to their profile', async () => {
    serve({
      '/staff-profiles/me': me({ team: true, organizationOverview: false }),
      '/staff-profiles/team': {
        manager: { staffId: 'manager_c', displayName: 'Manager C', role: 'manager', jobTitle: null, avatarUrl: null },
        members: [person(), person({ staffId: 'admin_x', displayName: 'Admin X' })],
        totals: { ...ZERO, assignedFamilies: 4 },
        distinctTeachers: 3,
        generatedAt: '2026-10-13T10:00:00.000Z',
      },
    })
    renderWithProviders(<AppRoutes />, { route: '/team', staff: makeStaff({ id: 'manager_c', name: 'Manager C', role: 'manager' }) })

    expect(await screen.findByRole('heading', { level: 1, name: 'Staff accounts' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Admin A' })).toHaveAttribute('href', '/profile/admin_a')
    expect(screen.getByRole('link', { name: 'Admin X' })).toHaveAttribute('href', '/profile/admin_x')
    // The team's sums are the masthead's figures; the distinct teachers are the note under the students.
    expect(within(figure('Families')).getByText('4')).toBeInTheDocument()
    expect(within(figure('Students')).getByText('Teachers: 3')).toBeInTheDocument()
    expect(screen.getByText('2 people')).toBeInTheDocument()
    // One row a person: what they carry, and one way in.
    const row = screen.getByRole('link', { name: 'Admin A' }).closest('tr')!
    expect(within(row).getByText('2')).toBeInTheDocument()
    expect(within(row).getByText('You can edit')).toBeInTheDocument()
    // The whole directory is the super admin's: a manager's page never asks for it.
    expect(asked).not.toContain('/staff-profiles/organization')
  })

  it('lists the whole directory for whoever the server says sees the organization', async () => {
    serve({
      '/staff-profiles/me': me({ team: false, organizationOverview: true }),
      '/staff-profiles/organization': { directory: [person(), person({ staffId: 'manager_c', displayName: 'Manager C', role: 'manager', reportingManager: null })], directoryTruncated: true },
    })
    renderWithProviders(<AppRoutes />, { route: '/team', staff: makeStaff({ id: 'owner', name: 'Owner', role: 'super_admin' }) })

    expect(await screen.findByRole('link', { name: 'Manager C' })).toHaveAttribute('href', '/profile/manager_c')
    expect(screen.getByRole('link', { name: 'Admin A' })).toBeInTheDocument()
    expect(screen.getByText('Showing the first 500 staff accounts.')).toBeInTheDocument()
    expect(asked).not.toContain('/staff-profiles/team')
    // The directory is set out under each reporting manager; whoever has no manager comes last.
    const groups = screen.getAllByRole('rowgroup').slice(1)
    expect(groups).toHaveLength(2)
    expect(within(groups[0]!).getByRole('rowheader')).toHaveTextContent('Reports toManager C1')
    expect(within(groups[0]!).getByRole('link', { name: 'Admin A' })).toBeInTheDocument()
    expect(within(groups[1]!).getByRole('rowheader')).toHaveTextContent('No manager1')
    expect(within(groups[1]!).getByRole('link', { name: 'Manager C' })).toBeInTheDocument()
    expect(within(figure('Staff accounts')).getByText('2')).toBeInTheDocument()
    expect(within(figure('No manager')).getByText('1')).toBeInTheDocument()
  })

  it('says plainly when the viewer may list nobody, and asks for no list', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: false }) })
    renderWithProviders(<AppRoutes />, { route: '/team', staff: makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' }) })

    expect(await screen.findByText(/The team list opens for managers and the super admin/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin A' })).not.toBeInTheDocument()
    expect(asked).toEqual(['/staff-profiles/me'])
  })
})

const owner = makeStaff({ id: 'owner', name: 'Owner', role: 'super_admin' })
const directory = [
  person({ staffId: 'owner', displayName: 'Owner', role: 'super_admin', reportingManager: null }),
  person({ staffId: 'admin_a', displayName: 'Admin A', completeness: { complete: 3, total: 5, missing: ['photo', 'about'] } }),
  person({ staffId: 'manager_c', displayName: 'Manager C', role: 'manager', reportingManager: { staffId: 'owner', displayName: 'Owner', role: 'super_admin' } }),
  person({ staffId: 'admin_z', displayName: 'Admin Z', reportingManager: null }),
]

describe('the by-manager view inside Staff accounts', () => {
  it('names what a profile is missing, in words, and filters to the incomplete', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: true }), '/staff-profiles/organization': { directory, directoryTruncated: false } })
    renderWithProviders(<AppRoutes />, { route: '/accounts/staff?view=team&status=incomplete', staff: owner })
    expect(await screen.findByRole('link', { name: 'Admin A' })).toBeInTheDocument()
    expect(screen.getByText('Photo, About me')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Manager C' })).not.toBeInTheDocument()
    // The four counts are the masthead's, whatever the filter.
    expect(within(figure('Staff accounts')).getByText('4')).toBeInTheDocument()
    expect(within(figure('Teams')).getByText('2')).toBeInTheDocument()
    expect(within(figure('No manager')).getByText('1')).toBeInTheDocument()
    expect(within(figure('Incomplete profiles')).getByText('1')).toBeInTheDocument()
  })

  it('opens on the unplaced when the address says so: the ones nobody reports to, never the organization lead', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: true }), '/staff-profiles/organization': { directory, directoryTruncated: false } })
    renderWithProviders(<AppRoutes />, { route: '/accounts/staff?view=team&manager=none', staff: owner })
    expect(await screen.findByRole('link', { name: 'Admin Z' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Owner' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Admin A' })).not.toBeInTheDocument()
  })

  it('offers the two views side by side to someone who may open both, and the accounts view stays the default', async () => {
    serve({
      '/staff-profiles/me': me({ team: false, organizationOverview: true }),
      '/staff-profiles/organization': { directory, directoryTruncated: false },
      '/staff-accounts': { accounts: [] },
    })
    renderWithProviders(<AppRoutes />, { route: '/accounts/staff', staff: owner })
    const views = await screen.findByRole('navigation', { name: 'View' })
    expect(within(views).getByRole('link', { name: 'Accounts' })).toHaveAttribute('aria-current', 'page')
    expect(within(views).getByRole('link', { name: 'By reporting manager' })).toHaveAttribute('href', '/accounts/staff?view=team')
  })
})

describe('Users, folded into Accounts', () => {
  const users = { users: [{ id: 'u-1', principalKind: 'contact', displayName: 'Family Contact', isActive: true, hasLogin: true, accountStatus: 'active', staffRole: null, lastLoginAt: null, createdAt: '2026-01-01T00:00:00Z', familyId: 'f-1' }], truncated: false }

  it('lists them as the Directory tab with the same details sheet, and /admin/users lands there keeping its filter', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: true }) })
    const base = fetch as unknown as ReturnType<typeof vi.fn>
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (String(input).endsWith('/admin/users') ? json(users) : base(input, init))))
    renderWithProviders(<AppRoutes />, { route: '/admin/users?kind=contact', staff: owner })
    expect(await screen.findByRole('button', { name: 'Family Contact' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Account pages' })).getByRole('link', { name: 'Directory' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { level: 1, name: 'Directory' })).toBeInTheDocument()
  })

  it('is not a tab, and not a page, for anyone but the super admin', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: false }) })
    renderWithProviders(<AppRoutes />, { route: '/accounts', staff: makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' }) })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('link', { name: 'Directory' })).not.toBeInTheDocument()
  })
})

describe('the Organization page: the unplaced banner', () => {
  it('counts the staff nobody reports to and links to that list, for the super admin only', async () => {
    serve({ '/staff-profiles/me': me({ team: false, organizationOverview: true }), '/staff-profiles/organization': { directory, directoryTruncated: false } })
    renderWithProviders(<AppRoutes />, { route: '/admin/teams', staff: owner })
    const banner = (await screen.findByText(/have no reporting manager yet/)).closest('p')!
    expect(banner).toHaveTextContent('Unplaced')
    expect(banner).toHaveTextContent('1 staff have no reporting manager yet.')
    expect(within(banner).getByRole('link', { name: 'Show them' })).toHaveAttribute('href', '/accounts/staff?view=team&manager=none')
  })

  it('says nothing, and asks for no directory, to a manager', async () => {
    serve({ '/staff-profiles/me': me({ team: true, organizationOverview: false }) })
    renderWithProviders(<AppRoutes />, { route: '/organization', staff: makeStaff({ id: 'manager_c', name: 'Manager C', role: 'manager' }) })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/no reporting manager yet/)).not.toBeInTheDocument()
    expect(asked).not.toContain('/staff-profiles/organization')
  })
})
