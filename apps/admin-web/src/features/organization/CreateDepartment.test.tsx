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
 * A department kind with no record yet (production has Operations only): the
 * super admin sees a card for it on the structure tab and creates it, naming
 * its manager in the same request -- POST /org/departments, the call "Assign
 * manager" already uses. Through the real routes and API client, `fetch`
 * answered at the network boundary. Nobody but the super admin is offered the
 * cards (the API and the database refuse them regardless). Synthetic people only.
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
  account({ staffId: 'm-teach', name: 'Teachers Manager Candidate' }),
  account({ staffId: 'm-ops', name: 'Ops Manager Seated' }),
  account({ staffId: 'm-gone', name: 'Deactivated Manager', status: 'deactivated' }),
  account({ staffId: 'spec-1', name: 'A Specialist', tier: 'specialist' }),
]

const owner = makeStaff({ id: 'owner', name: 'Owner', role: 'super_admin' })
const ROUTE = '/admin/teams?tab=structure'
const NAME = 'المبيعات'

let departments: Department[]
const OPS = () => dept('d-ops', 'operations', 'Operations', person('m-ops', 'Ops Manager Seated'))

beforeEach(() => {
  routes = []
  departments = [OPS()]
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
const CREATE = 'Create department and assign manager'
const POST = /\/org\/departments$/

describe('the cards for departments that have no record yet', () => {
  it('shows the super admin a card for Sales and for Teachers, none for Operations, which exists', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    expect(within(await sheet('Sales')).getByRole('button', { name: CREATE })).toBeInTheDocument()
    expect(within(await sheet('Teachers')).getByRole('button', { name: CREATE })).toBeInTheDocument()
    expect(within(await sheet('Sales')).getByText('This department has no record yet.')).toBeInTheDocument()
    expect(within(await sheet('Operations')).queryByRole('button', { name: CREATE })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: CREATE })).toHaveLength(2)
  })

  it('shows all three when there is no department at all, instead of an empty page', async () => {
    departments = []
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await sheet('Operations')
    expect(screen.getAllByRole('button', { name: CREATE })).toHaveLength(3)
  })

  it('shows none once every kind has a record', async () => {
    departments = [OPS(), dept('d-sales', 'sales', 'Sales', null), dept('d-teach', 'teachers', 'Teachers', null)]
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await sheet('Sales')
    expect(screen.queryByRole('button', { name: CREATE })).not.toBeInTheDocument()
  })

  it('is not offered to a department manager', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'm-ops', role: 'manager' }), route: '/organization?tab=structure' })
    await sheet('Operations')
    expect(screen.queryByRole('button', { name: CREATE })).not.toBeInTheDocument()
    expect(screen.queryByText('This department has no record yet.')).not.toBeInTheDocument()
  })

  it('is not offered to a supervisor, who is not offered the page at all', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }), route: '/organization?tab=structure' })
    expect(await screen.findByText(/not available|don't have permission|forbidden/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: CREATE })).not.toBeInTheDocument()
    expect(calls('GET', /\/org\//)).toHaveLength(0)
  })
})

describe('creating a department and naming its manager', () => {
  const open = async (heading = 'Sales') => {
    await userEvent.click(within(await sheet(heading)).getByRole('button', { name: CREATE }))
    return screen.findByRole('dialog', { name: `New department — ${heading}` })
  }

  it('lists only live Manager-tier accounts, one who runs another department disabled, and starts with the Arabic name', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open()
    expect(within(dialog).getByLabelText('Department name')).toHaveValue(NAME)
    const options = await optionsOf(userEvent, await within(dialog).findByRole('combobox', { name: 'Manager' }))
    const labels = options.filter((o) => o.value).map((o) => o.label)
    expect(labels).toEqual(['Sales Manager Candidate', 'Teachers Manager Candidate', 'Ops Manager Seated (runs another department)'])
    expect(options.find((o) => o.value === 'm-ops')?.disabled).toBe(true)
    expect(labels.join()).not.toMatch(/Specialist|Deactivated/)
  })

  it('needs a name, a manager and a reason, and sends nothing without a manager', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open()
    await userEvent.clear(within(dialog).getByLabelText('Department name'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getAllByText('Required.')).toHaveLength(3)
    expect(calls('POST', POST)).toHaveLength(0)

    await userEvent.type(within(dialog).getByLabelText('Department name'), NAME)
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'New Sales department')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(calls('POST', POST)).toHaveLength(0) // no manager chosen: never sent
    expect(within(dialog).getByText('Required.')).toBeInTheDocument()
  })

  it('creates the department with the chosen manager, then offers "Change manager" on its new sheet', async () => {
    on('POST', POST, (_u, init) => {
      const b = JSON.parse(String(init.body))
      departments = [...departments, dept('d-sales', 'sales', b.displayName, person(b.managerId, 'Sales Manager Candidate'))]
      return json({ id: 'd-sales', managerId: b.managerId }, 201)
    })
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open()
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-sales')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'New Sales department')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(calls('POST', POST)).toHaveLength(1))
    // The existing upsert, with the kind, the default Arabic name, the manager and the reason: nothing else.
    expect(bodyOf(calls('POST', POST)[0]!)).toEqual({ kind: 'sales', displayName: NAME, managerId: 'm-sales', reason: 'New Sales department' })
    expect(await screen.findByText('Sales department created, with Sales Manager Candidate as its manager.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // The structure was read again: the card is gone, the department's own sheet shows the manager and the usual control.
    const sales = await sheet('Sales')
    expect(await within(sales).findByRole('link', { name: 'Sales Manager Candidate' })).toBeInTheDocument()
    expect(within(sales).getByRole('button', { name: 'Change manager' })).toBeInTheDocument()
    expect(within(sales).queryByRole('button', { name: CREATE })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: CREATE })).toHaveLength(1) // Teachers still has none
  })

  it('sends the name the owner edited', async () => {
    on('POST', POST, () => json({ id: 'd-teach', managerId: 'm-teach' }, 201))
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open('Teachers')
    expect(within(dialog).getByLabelText('Department name')).toHaveValue('المعلمون')
    await userEvent.clear(within(dialog).getByLabelText('Department name'))
    await userEvent.type(within(dialog).getByLabelText('Department name'), 'قسم المعلمين')
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-teach')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'Teachers department')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', POST)).toHaveLength(1))
    expect(bodyOf(calls('POST', POST)[0]!)).toEqual({ kind: 'teachers', displayName: 'قسم المعلمين', managerId: 'm-teach', reason: 'Teachers department' })
  })

  it('shows the server\'s refusal as it is, keeps the dialog open, and announces no success', async () => {
    on('POST', POST, () => json({ error: { code: 'COMM.FORBIDDEN', message: 'only the super admin may change departments' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open()
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-sales')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'Because')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'New department — Sales' })).toBeInTheDocument()
    expect(screen.queryByText(/department created/)).not.toBeInTheDocument()
  })

  it('tells the owner to create a Manager account first when there is none to choose', async () => {
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [account({ staffId: 'spec-1', name: 'A Specialist', tier: 'specialist' })] }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    const dialog = await open()
    expect(await within(dialog).findByText(/No manager accounts to choose from/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
  })
})

describe('a department of the super admin\'s own (kind general): any name, any number', () => {
  it('"New department" creates one by its own name with a manager, by kind general and no code change; shown by that name', async () => {
    departments = [OPS(), dept('d-sales', 'sales', 'Sales', null), dept('d-teach', 'teachers', 'Teachers', null)]
    on('POST', POST, (_u, init) => {
      const b = JSON.parse(String(init.body))
      departments = [...departments, dept('d-quran', 'general', b.displayName, person(b.managerId, 'Sales Manager Candidate'))]
      return json({ id: 'd-quran', managerId: b.managerId }, 201)
    })
    renderWithProviders(<AppRoutes />, { staff: owner, route: ROUTE })
    await sheet('Sales')
    await userEvent.click(await screen.findByRole('button', { name: 'New department' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Department name')).toHaveValue('')
    await userEvent.type(within(dialog).getByLabelText('Department name'), 'Quran Memorisation')
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'Manager' }), 'm-sales')
    await userEvent.type(within(dialog).getByLabelText('Reason (required)'), 'A new department')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', POST)).toHaveLength(1))
    expect(bodyOf(calls('POST', POST)[0]!)).toEqual({ kind: 'general', displayName: 'Quran Memorisation', managerId: 'm-sales', reason: 'A new department' })
    expect(await screen.findByText('Quran Memorisation department created, with Sales Manager Candidate as its manager.')).toBeInTheDocument()
    expect(await sheet('Quran Memorisation')).toBeInTheDocument()
  })

  it('is not offered to a department manager', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'm-ops', role: 'manager' }), route: '/organization?tab=structure' })
    await sheet('Operations')
    expect(screen.queryByRole('button', { name: 'New department' })).not.toBeInTheDocument()
  })
})
