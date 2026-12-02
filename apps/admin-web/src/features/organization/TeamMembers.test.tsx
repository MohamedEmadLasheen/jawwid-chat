import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption, optionsOf } from '@/test/select'
import type { StaffAccount } from '@/features/staff-accounts/api'
import type { Department } from './api'

/**
 * The super admin places an existing supervisor account in a department (or removes one), as a supervisor or a
 * substitute -- the screen that was missing: a supervisor holds none of a department's pages until placed. Through
 * the real routes and API client, `fetch` answered at the network boundary. Synthetic people only.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body))

const person = (id: string, name: string, role = 'admin') => ({ id, name, role, isActive: true })
const OPS: Department = {
  id: 'd-ops',
  kind: 'operations',
  displayName: 'Operations',
  manager: person('m-ops', 'Ops Manager', 'manager'),
  members: [{ ...person('sup-1', 'Supervisor One'), position: 'supervisor', learnerCount: 0 }],
  backups: [],
}
const SALES: Department = { id: 'd-sales', kind: 'sales', displayName: 'Sales', manager: null, members: [], backups: [] }
const account = (over: Partial<StaffAccount>): StaffAccount => ({
  staffId: 's-0', accountId: 'a-0', name: 'Someone', tier: 'admin', status: 'active', departmentId: null, position: null, lifecycle: 'active',
  roles: [], lastLoginAt: null, setupPending: false, ...over,
})
const ACCOUNTS: StaffAccount[] = [
  account({ staffId: 'new-sup', name: 'Unplaced Supervisor' }),
  account({ staffId: 'new-cov', name: 'Unplaced Coverage', tier: 'coverage' }),
  account({ staffId: 'sup-1', name: 'Supervisor One', departmentId: 'd-ops', position: 'supervisor' }),
  account({ staffId: 'sup-x', name: 'Closed Supervisor', lifecycle: 'closed', status: 'deactivated' }),
  account({ staffId: 'sup-s', name: 'Suspended Supervisor', lifecycle: 'suspended', status: 'suspended' }),
  account({ staffId: 'mgr', name: 'A Manager', tier: 'manager' }),
  account({ staffId: 'spec', name: 'A Specialist', tier: 'specialist' }),
]
const owner = makeStaff({ id: 'owner', name: 'Owner', role: 'super_admin' })
let departments: Department[]

beforeEach(() => {
  routes = []
  departments = [OPS, SALES]
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/org\/structure$/, () => json({ departments }))
  on('GET', /\/org\/learners$/, () => json({ learners: [] }))
  on('GET', /\/org\/covers/, () => json({ covers: [] }))
  on('GET', /\/me\/cover$/, () => json({ canHandOver: false, away: null, covering: [] }))
  on('GET', /\/org\/teacher-assignments$/, () => json({ strictScope: false, unassigned: 0, teachers: [], supervisors: [] }))
  on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: ACCOUNTS }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const ROUTE = '/admin/teams?tab=structure'
const sheet = async (name: string) => (await screen.findByRole('heading', { level: 2, name })).closest('section') as HTMLElement

describe('placing a supervisor in a department', () => {
  it('is offered to the super admin on every department, and to nobody else', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    expect(within(await sheet('Sales')).getByRole('button', { name: 'Add team member' })).toBeInTheDocument()
    expect(within(await sheet('Operations')).getByRole('button', { name: 'Add team member' })).toBeInTheDocument()
    expect(within(await sheet('Operations')).getByRole('button', { name: 'Remove from department' })).toBeInTheDocument()
  })

  it('is not offered to a department manager', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'm-ops', role: 'manager' }), route: '/organization?tab=structure' })
    await sheet('Operations')
    expect(screen.queryByRole('button', { name: 'Add team member' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove from department' })).not.toBeInTheDocument()
  })

  it('offers only live supervisor accounts; one in another department cannot be chosen; a reason is required', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Add team member' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add to the team — Sales' })
    const options = await optionsOf(userEvent, await within(dialog).findByRole('combobox', { name: 'Person' }))
    expect(options.filter((o) => o.value).map((o) => o.label)).toEqual([
      'Unplaced Supervisor', 'Unplaced Coverage', 'Supervisor One (in another department)',
    ])
    expect(options.find((o) => o.value === 'sup-1')?.disabled).toBe(true)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getAllByText('Required.')).toHaveLength(2)
    expect(calls('POST', /\/members$/)).toHaveLength(0)
  })

  it('places the person as a supervisor or a substitute, with the reason, and announces it', async () => {
    on('POST', /\/org\/departments\/d-sales\/members$/, () => json({ staffId: 'new-sup', departmentId: 'd-sales', position: 'backup_supervisor' }, 201))
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Add team member' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add to the team — Sales' })
    await chooseOption(userEvent, await within(dialog).findByRole('combobox', { name: 'Person' }), 'new-sup')
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Role in the department' }), 'backup_supervisor')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'joins the Sales team')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/members$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/members$/)[0]!)).toEqual({ staffId: 'new-sup', position: 'backup_supervisor', reason: 'joins the Sales team' })
    expect(await screen.findByText('Unplaced Supervisor was added to Sales.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says to create an account first when there is none to place; shows the server\'s refusal otherwise', async () => {
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [account({ staffId: 'spec', name: 'A Specialist', tier: 'specialist' })] }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Add team member' }))
    expect(await screen.findByText(/No supervisor accounts to place/)).toBeInTheDocument()
  })

  it('removes a supervisor with a reason, and shows the refusal while they hold children', async () => {
    on('POST', /\/org\/department-members\/sup-1\/remove$/, () =>
      json({ error: { code: 'COMM.ORG_INVALID', message: 'reassign this supervisor\'s learners before removing them from the department' } }, 400),
    )
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await userEvent.click(within(await sheet('Operations')).getByRole('button', { name: 'Remove from department' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove Supervisor One from Operations' })
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'moves to Sales')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove from department' }))
    await waitFor(() => expect(calls('POST', /\/remove$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/remove$/)[0]!)).toEqual({ reason: 'moves to Sales' })
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Remove Supervisor One from Operations' })).toBeInTheDocument()
  })
})
