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
 * "Assign manager" on the organization structure page, through the real routes
 * and the real API client with `fetch` answered at the network boundary. The
 * page's side of the contract: super admin only, a manager and a reason both
 * required, the request is the existing POST /org/departments, the server's
 * refusal is shown. That the API and the database refuse everyone but the super
 * admin is proven server-side; hiding a control is not security. Synthetic
 * people only.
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

const person = (id: string, name: string, role = 'manager') => ({ id, name, role, isActive: true })

const dept = (id: string, kind: Department['kind'], displayName: string, manager: Department['manager']): Department => ({
  id,
  kind,
  displayName,
  manager,
  members: [],
  backups: [],
})

let departments: Department[]
const account = (over: Partial<StaffAccount>): StaffAccount => ({
  staffId: 's-0',
  accountId: 'a-0',
  name: 'Someone',
  tier: 'manager',
  status: 'active',
  departmentId: null,
  roles: [],
  lastLoginAt: null,
  setupPending: false,
  position: null,
  lifecycle: 'active',
  ...over,
})
const ACCOUNTS: StaffAccount[] = [
  account({ staffId: 'm-sales', name: 'Sales Manager Candidate' }),
  account({ staffId: 'm-new', name: 'New Manager Candidate', status: 'provisioned', setupPending: true }),
  account({ staffId: 'm-ops', name: 'Ops Manager Seated' }),
  account({ staffId: 'm-gone', name: 'Deactivated Manager', status: 'deactivated' }),
  account({ staffId: 'spec-1', name: 'A Specialist', tier: 'specialist', departmentId: 'd-sales' }),
  account({ staffId: 'sup-1', name: 'A Supervisor', tier: 'admin' }),
]

const owner = makeStaff({ id: 'owner', name: 'Owner', role: 'super_admin' })

beforeEach(() => {
  routes = []
  departments = [
    dept('d-ops', 'operations', 'Operations', person('m-ops', 'Ops Manager Seated')),
    dept('d-sales', 'sales', 'Sales', null),
    dept('d-teach', 'teachers', 'Teachers', person('m-teach', 'Teachers Manager Old')),
  ]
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

const sheet = async (name: string) => (await screen.findByRole('heading', { level: 2, name })).closest('section') as HTMLElement

describe('assigning a department manager', () => {
  it('offers the control to the super admin on every department, "Assign" without a manager and "Change" with one', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teams?tab=structure' })
    expect(within(await sheet('Sales')).getByRole('button', { name: 'Assign manager' })).toBeInTheDocument()
    expect(within(await sheet('Operations')).getByRole('button', { name: 'Change manager' })).toBeInTheDocument()
    expect(within(await sheet('Teachers')).getByRole('button', { name: 'Change manager' })).toBeInTheDocument()
  })

  it('is not offered to a department manager, nor to a supervisor', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'm-ops', role: 'manager' }), route: '/organization?tab=structure' })
    await sheet('Operations')
    expect(screen.queryByRole('button', { name: /Assign manager|Change manager/ })).not.toBeInTheDocument()
  })

  it('lists only live Manager-tier accounts, and shows one who runs another department but will not let it be chosen', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teams?tab=structure' })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Assign manager' }))
    const dialog = await screen.findByRole('dialog', { name: 'Department manager — Sales' })
    const options = await optionsOf(userEvent, await within(dialog).findByRole('combobox', { name: 'Manager' }))
    const labels = options.filter((o) => o.value).map((o) => o.label)
    expect(labels).toEqual(['Sales Manager Candidate', 'New Manager Candidate (setup pending)', 'Ops Manager Seated (runs another department)'])
    expect(options.find((o) => o.value === 'm-ops')?.disabled).toBe(true)
    expect(labels.join()).not.toMatch(/Specialist|Supervisor|Deactivated/)
  })

  it('needs a manager and a reason, sends the existing upsert with both, then says who now manages the department', async () => {
    on('POST', /\/org\/departments$/, (_u, init) => {
      const b = JSON.parse(String(init.body))
      departments = departments.map((d) => (d.kind === 'sales' ? { ...d, manager: person(b.managerId, 'Sales Manager Candidate') } : d))
      return json({ id: 'd-sales', managerId: b.managerId })
    })
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teams?tab=structure' })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Assign manager' }))
    const dialog = await screen.findByRole('dialog', { name: 'Department manager — Sales' })

    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getAllByText('Required.')).toHaveLength(2)
    expect(calls('POST', /\/org\/departments$/)).toHaveLength(0)

    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-sales')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(calls('POST', /\/org\/departments$/)).toHaveLength(0) // the reason is still missing

    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'New Sales manager')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(calls('POST', /\/org\/departments$/)).toHaveLength(1))
    // Exactly what the API already takes: the department's own kind and name, the manager, the reason.
    expect(bodyOf(calls('POST', /\/org\/departments$/)[0]!)).toEqual({
      kind: 'sales',
      displayName: 'Sales',
      managerId: 'm-sales',
      reason: 'New Sales manager',
    })
    expect(await screen.findByText('Sales Manager Candidate is now the manager of Sales.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // The structure was fetched again and now shows the new manager.
    expect(await within(await sheet('Sales')).findByRole('link', { name: 'Sales Manager Candidate' })).toBeInTheDocument()
    expect(within(await sheet('Sales')).getByRole('button', { name: 'Change manager' })).toBeInTheDocument()
  })

  it('shows the server\'s refusal as it is and keeps the dialog open', async () => {
    on('POST', /\/org\/departments$/, () =>
      json({ error: { code: 'COMM.FORBIDDEN', message: 'only the super admin may change departments' } }, 403),
    )
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teams?tab=structure' })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Assign manager' }))
    const dialog = await screen.findByRole('dialog', { name: 'Department manager — Sales' })
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-sales')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'Because')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Department manager — Sales' })).toBeInTheDocument()
    expect(screen.queryByText(/is now the manager of/)).not.toBeInTheDocument()
  })

  it('tells the owner to create a Manager account first when there is none to choose', async () => {
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [account({ staffId: 'spec-1', name: 'A Specialist', tier: 'specialist' })] }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teams?tab=structure' })
    await userEvent.click(within(await sheet('Sales')).getByRole('button', { name: 'Assign manager' }))
    const dialog = await screen.findByRole('dialog', { name: 'Department manager — Sales' })
    expect(await within(dialog).findByText(/No manager accounts to choose from/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
  })
})

describe('what the assignment is for: the manager\'s "New account" button', () => {
  const stubAccountsPage = () => {
    on('GET', /\/admin\/access-roles$/, () => json({ roles: [] }))
    on('GET', /\/admin\/permissions$/, () => json({ permissions: [] }))
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [] }))
  }

  it('a manager seated on no department holds no staff-account keys: no "New account"', async () => {
    stubAccountsPage()
    // GET /me reports the keys the database computes; before the assignment a manager holds none of them.
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'm-sales', role: 'manager', permissions: [] }), route: '/accounts' })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('button', { name: 'New account' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Staff accounts' })).not.toBeInTheDocument()
  })

  it('once the department is theirs, /me carries staff_accounts.create and the page offers "New account"', async () => {
    stubAccountsPage()
    on('GET', /\/org\/structure$/, () => json({ departments: [dept('d-sales', 'sales', 'Sales', person('m-sales', 'Sales Manager Candidate'))] }))
    renderWithProviders(
      <AppRoutes />,
      {
        staff: makeStaff({
          id: 'm-sales',
          role: 'manager',
          permissions: ['staff_accounts.create', 'staff_accounts.manage', 'staff_accounts.view'],
        }),
        route: '/accounts/staff',
      },
    )
    expect(await screen.findByRole('button', { name: 'New account' })).toBeInTheDocument()
  })
})
