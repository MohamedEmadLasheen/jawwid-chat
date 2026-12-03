import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { MyCoverBanner } from './CoverBanner'
import type { Department } from './api'
import type { BookPreview, HandoverView } from './handoverApi'

/**
 * A supervisor's whole book handed to one or two colleagues, and taken back: the manager's screen on the Organization
 * page, the supervisor's own button and banners on the home page. `fetch` answered at the network boundary; what the
 * server moves and refuses is proven in manager-runs-department-e2e.spec.ts. Synthetic people only.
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
  members: [
    { ...person('sup-1', 'Supervisor One'), position: 'supervisor', learnerCount: 4 },
    { ...person('sub-1', 'Substitute One', 'coverage'), position: 'backup_supervisor', learnerCount: 0 },
    { ...person('sub-2', 'Substitute Two', 'coverage'), position: 'backup_supervisor', learnerCount: 0 },
  ],
  backups: [],
}
const book = (over: Partial<BookPreview> = {}): BookPreview => ({
  mode: 'manager',
  supervisor: { id: 'sup-1', name: 'Supervisor One' },
  targets: [
    { id: 'sub-1', name: 'Substitute One', position: 'backup_supervisor', coveringNow: 0 },
    { id: 'sub-2', name: 'Substitute Two', position: 'backup_supervisor', coveringNow: 1 },
  ],
  children: [
    { id: 'c1', name: 'Child A', familyId: 'f1', familyName: 'Family One', unit: 1 },
    { id: 'c2', name: 'Child B', familyId: 'f1', familyName: 'Family One', unit: 1 },
    { id: 'c3', name: 'Child C', familyId: 'f2', familyName: 'Family Two', unit: 2 },
    { id: 'c4', name: 'Child D', familyId: 'f3', familyName: 'Family Three', unit: 3 },
  ],
  counts: { children: 4, families: 3, openTasks: 2 },
  openHandovers: [],
  maxTargets: 2,
  ...over,
})
const handover = (over: Partial<HandoverView> = {}): HandoverView => ({
  id: 'h-1',
  fromStaffId: 'sup-1',
  fromName: 'Supervisor One',
  kind: 'temporary',
  status: 'active',
  startedBy: 'Ops Manager',
  startedAt: '2026-12-02T08:00:00.000Z',
  returnOn: '2026-12-20',
  endedAt: null,
  reason: 'leave',
  children: 4,
  tasks: 0,
  to: [{ toStaffId: 'sub-1', toName: 'Substitute One', children: 4 }],
  ...over,
})
const manager = makeStaff({ id: 'm-ops', name: 'Ops Manager', role: 'manager' })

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
  on('GET', /\/org\/structure$/, () => json({ departments: [OPS] }))
  on('GET', /\/org\/learners$/, () => json({ learners: [] }))
  on('GET', /\/org\/covers/, () => json({ covers: [] }))
  on('GET', /\/me\/cover$/, () => json({ canHandOver: false, away: null, covering: [] }))
  on('GET', /\/org\/handovers\?active=true$/, () => json({ handovers: [] }))
  on('GET', /\/org\/handovers\/book/, () => json(book()))
  on('GET', /\/org\/teacher-assignments$/, () => json({ strictScope: false, unassigned: 0, teachers: [], supervisors: [] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const ROUTE = '/organization?tab=structure'
const opsSheet = async () => (await screen.findByRole('heading', { level: 2, name: 'Operations' })).closest('section') as HTMLElement

async function openBookDialog() {
  const sheet = await opsSheet()
  await userEvent.click(within(sheet).getByRole('button', { name: 'More actions: Supervisor One' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Hand over the whole book' }))
  return screen.findByRole('dialog', { name: "Hand over Supervisor One's children" })
}

describe('handing over a whole book (the manager)', () => {
  it('is offered for a supervisor who has children, not for one with none', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: ROUTE })
    const sheet = await opsSheet()
    await userEvent.click(within(sheet).getByRole('button', { name: 'More actions: Supervisor One' }))
    expect(await screen.findByRole('menuitem', { name: 'Hand over the whole book' })).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'More actions: Substitute One' })).not.toBeInTheDocument()
  })

  it('sends the whole book to one colleague, with the reason, the return date and the tasks', async () => {
    on('POST', /\/org\/handovers$/, () => json({ handover: handover(), moved: 4, tasksMoved: 2 }, 201))
    renderWithProviders(<AppRoutes />, { staff: manager, route: ROUTE })
    const dialog = await openBookDialog()
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Substitute One/ }))
    await userEvent.type(within(dialog).getByLabelText('Due back on (optional)'), '2026-12-20')
    await userEvent.selectOptions(within(dialog).getByLabelText('Open tasks (2) go to'), 'sub-1')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'annual leave')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    expect(await within(dialog).findByTestId('book-handover-summary')).toHaveTextContent('4 children from 3 families move from Supervisor One to Substitute One.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls('POST', /\/org\/handovers$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/org\/handovers$/)[0]!)).toEqual({
      fromStaffId: 'sup-1', kind: 'temporary', returnOn: '2026-12-20', reason: 'annual leave', parts: [{ toStaffId: 'sub-1' }], tasksTo: 'sub-1',
    })
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Handed over: 4 children. 2 tasks moved with them.')
  })

  it('splits between two colleagues: evenly, or the families the manager picks (a group stays whole)', async () => {
    on('POST', /\/org\/handovers$/, () => json({ handover: handover(), moved: 4, tasksMoved: 0 }, 201))
    renderWithProviders(<AppRoutes />, { staff: manager, route: ROUTE })
    const dialog = await openBookDialog()
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Substitute One/ }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Substitute Two/ }))
    await userEvent.click(within(dialog).getByRole('radio', { name: /I choose the families for Substitute One/ }))
    // Choosing Child A chooses Child B too: they share a group.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Family One — Child A/ }))
    expect(within(dialog).getByRole('checkbox', { name: /Family One — Child B/ })).toBeChecked()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'shift cover')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    expect(await within(dialog).findByText('Substitute One: 2')).toBeInTheDocument()
    expect(within(dialog).getByText('Substitute Two: 2')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls('POST', /\/org\/handovers$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/org\/handovers$/)[0]!)).toMatchObject({
      parts: [{ toStaffId: 'sub-1', learnerIds: expect.arrayContaining(['c1', 'c2']) }, { toStaffId: 'sub-2' }],
    })
  })

  it('allows at most two colleagues and says why a reason is needed; shows the server\'s refusal', async () => {
    on('GET', /\/org\/handovers\/book/, () =>
      json(book({ targets: [...book().targets, { id: 'sup-9', name: 'Supervisor Nine', position: 'supervisor', coveringNow: 0 }] })),
    )
    on('POST', /\/org\/handovers$/, () => json({ error: { code: 'COMM.ORG_STRUCTURE_INVALID', message: 'a book is handed to a live supervisor or substitute of the same department' } }, 409))
    renderWithProviders(<AppRoutes />, { staff: manager, route: ROUTE })
    const dialog = await openBookDialog()
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Substitute One/ }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Substitute Two/ }))
    expect(within(dialog).getByRole('checkbox', { name: /Supervisor Nine/ })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    expect(within(dialog).getByText('Say why.')).toBeInTheDocument()
    expect(calls('POST', /\/org\/handovers$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'x')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
  })
})

describe('the handovers in force, and taking one back', () => {
  it('lists them with the colleague, the child count and the return date, and takes one back with a reason', async () => {
    on('GET', /\/org\/handovers\?active=true$/, () => json({ handovers: [handover()] }))
    on('POST', /\/org\/handovers\/h-1\/take-back$/, () => json({ handoverId: 'h-1', returned: 3, stayedElsewhere: 1, tasksReturned: 0 }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: ROUTE })
    const sheet = await opsSheet()
    expect(await within(sheet).findByText(/Supervisor One → Substitute One \(4\)/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Take back' }))
    const dialog = await screen.findByRole('dialog', { name: "Take Supervisor One's children back" })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take back' }))
    expect(within(dialog).getByText('Say why.')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'back from leave')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Take back' }))
    await waitFor(() => expect(calls('POST', /take-back$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /take-back$/)[0]!)).toEqual({ reason: 'back from leave' })
    expect(await within(dialog).findByRole('status')).toHaveTextContent('3 children are back. 1 had moved on and stay where they are.')
  })

  it('is not offered to a supervisor or anyone else on the Organization page', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }), route: ROUTE })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByText('Handovers in force')).not.toBeInTheDocument()
    expect(calls('GET', /\/org\/handovers\?active=true$/)).toHaveLength(0)
  })
})

describe("a supervisor's own handover, and covering for someone", () => {
  it('a supervisor hands over their own children, and a substitute sees whose book they cover', async () => {
    on('GET', /\/me\/cover$/, () => json({ canHandOver: true, away: null, covering: [] }))
    on('GET', /\/org\/handovers\/mine$/, () => json({ handedOver: [], covering: [] }))
    on('GET', /\/org\/handovers\/book/, () => json(book({ mode: 'self' })))
    renderWithProviders(<MyCoverBanner />, { staff: makeStaff({ id: 'sup-1', name: 'Supervisor One', role: 'admin' }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Hand over my children' }))
    const dialog = await screen.findByRole('dialog', { name: "Hand over Supervisor One's children" })
    // A supervisor does not move tasks: that is the manager's.
    expect(within(dialog).queryByLabelText(/Open tasks/)).not.toBeInTheDocument()
  })

  it('shows "You are covering" for a substitute and "Your children are with" for the supervisor, who can take them back', async () => {
    on('GET', /\/org\/handovers\/mine$/, () =>
      json({ handedOver: [handover()], covering: [] }),
    )
    renderWithProviders(<MyCoverBanner />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    expect(await screen.findByText('Your children are with Substitute One (4)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take back' })).toBeInTheDocument()
  })

  it('a substitute sees whose children they cover and until when', async () => {
    on('GET', /\/org\/handovers\/mine$/, () =>
      json({ handedOver: [], covering: [handover({ fromStaffId: 'sup-1' })] }),
    )
    renderWithProviders(<MyCoverBanner />, { staff: makeStaff({ id: 'sub-1', role: 'coverage' }) })
    expect(await screen.findByText(/You are covering Supervisor One: 4 children/)).toBeInTheDocument()
  })
})
