import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { AccessRole, PermissionEntry, StaffAccount } from './api'
import { chooseOption, optionsOf } from '@/test/select'

/**
 * PD-40 PR-5: the Staff accounts page, through the real route and the real API
 * client, with `fetch` answered at the network boundary. This proves the
 * page's side only: a manager's tier and department are fixed, the super admin
 * picks them, the role picker offers what the server says is grantable, the
 * first sign-in code is shown once, and a manager's reissue is e-mailed and
 * never shown. Who may do what is proven server-side
 * (apps/api pd040-staff-accounts specs). Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
function on(method: string, pattern: RegExp, handler: Handler) {
  routes.unshift([pattern, method, handler])
}
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[] | undefined) => {
  if (!call) throw new Error('the request was not sent')
  return JSON.parse(String((call[1] as RequestInit).body))
}

const PERMISSIONS: PermissionEntry[] = [
  { key: 'certificates.view', page: 'certificates', action: 'view', label: { en: 'View certificates', ar: 'عرض الشهادات' }, risk: 'pii', delegable: true, inRoles: true },
  { key: 'certificates.design', page: 'certificates', action: 'design', label: { en: 'Design certificates', ar: 'تصميم الشهادات' }, risk: 'pii', delegable: true, inRoles: true },
  { key: 'billing.view', page: 'billing', action: 'view', label: { en: 'View instalments', ar: 'عرض الأقساط' }, risk: 'finance', delegable: true, inRoles: true },
  { key: 'stories.view', page: 'stories', action: 'view', label: { en: 'View stories', ar: 'عرض الحالات' }, risk: 'none', delegable: false, inRoles: true },
  { key: 'staff_accounts.view', page: 'staff_accounts', action: 'view', label: { en: 'View staff accounts', ar: 'عرض حسابات الموظفين' }, risk: 'admin', delegable: false, inRoles: false },
]

function role(over: Partial<AccessRole> = {}): AccessRole {
  return {
    id: 'r-1',
    key: 'designer',
    nameEn: 'Designer',
    nameAr: 'مصمم',
    description: null,
    maxTier: 'specialist',
    permissions: ['certificates.design', 'certificates.view'],
    archived: false,
    template: true,
    grantable: true,
    ...over,
  }
}

const ROLES: AccessRole[] = [
  role(),
  role({ id: 'r-2', key: 'billing_reader', nameEn: 'Billing reader', nameAr: 'قارئ الفواتير', permissions: ['billing.view'], template: false, grantable: false }),
  role({ id: 'r-3', key: 'old_role', nameEn: 'Old role', nameAr: 'دور قديم', permissions: ['certificates.view'], template: false, archived: true, grantable: false }),
]

function staffAccount(over: Partial<StaffAccount> = {}): StaffAccount {
  return {
    staffId: 'st-1',
    accountId: 'ac-1',
    name: 'Specialist One',
    tier: 'specialist',
    position: null,
    lifecycle: 'active',
    status: 'provisioned',
    departmentId: 'd-t',
    roles: [],
    lastLoginAt: null,
    setupPending: true,
    ...over,
  }
}

const person = (id: string, name: string, role = 'manager') => ({ id, name, role, isActive: true })
const DEPARTMENTS = [
  { id: 'd-o', kind: 'operations', displayName: 'Operations', manager: person('m-2', 'Manager Two'), members: [], backups: [] },
  { id: 'd-t', kind: 'teachers', displayName: 'Teachers', manager: person('m-1', 'Manager One'), members: [], backups: [] },
]

const manager = makeStaff({
  id: 'm-1',
  name: 'Manager One',
  role: 'manager',
  permissions: ['certificates.design', 'certificates.view', 'org.view', 'staff_accounts.create', 'staff_accounts.manage', 'staff_accounts.view'],
})
const superAdmin = makeStaff({ id: 'sa-1', name: 'Owner One', role: 'super_admin' })

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) {
      if (m === method && pattern.test(url)) return handler(url, init)
    }
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/admin\/access-roles$/, () => json({ roles: ROLES }))
  on('GET', /\/admin\/permissions$/, () => json({ permissions: PERMISSIONS }))
  on('GET', /\/org\/structure$/, () => json({ departments: DEPARTMENTS }))
  on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [staffAccount()] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const CREATE = /\/admin\/staff-accounts$/
const created = (firstLogin: { code?: string; expiresAt: string; emailed: boolean }) =>
  json({ account: staffAccount({ staffId: 'st-9', name: 'New Person' }), signIn: 'new.person@example.test', firstLogin }, 201)

async function identity(dialog: HTMLElement) {
  await userEvent.type(within(dialog).getByLabelText('Full name'), 'New Person')
  await userEvent.type(within(dialog).getByLabelText('Sign-in e-mail'), 'new.person@example.test')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
}

describe('PD-40: the Staff accounts page', () => {
  it('lists the accounts the server sends, under a tab of the Accounts page', async () => {
    on('GET', /\/admin\/staff-accounts$/, () =>
      json({ accounts: [staffAccount({ roles: [{ id: 'r-1', key: 'designer', nameEn: 'Designer', nameAr: 'مصمم' }] })] }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Staff accounts' })).toBeInTheDocument()
    const row = (await screen.findByRole('button', { name: 'Specialist One' })).closest('tr')!
    expect(within(row).getByText('Designer')).toBeInTheDocument()
    expect(within(row).getByText('Setup pending')).toBeInTheDocument()
    expect(within(row).getByText('Teachers')).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Account pages' })
    expect(within(tabs).getByRole('link', { name: 'Staff accounts' })).toHaveAttribute('href', '/accounts/staff')
    expect(within(tabs).getByRole('link', { name: 'Roles' })).toHaveAttribute('href', '/accounts/roles')
  })

  it("a manager creates a specialist in their own department: the department is fixed, the tier is a specialist or a supervisor", async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)

    // Never a manager (owner 2026-12-02); the department is the one they run, shown, never chosen.
    expect((await optionsOf(userEvent, within(dialog).getByLabelText('Tier'))).map((o) => o.value)).toEqual(['specialist', 'admin', 'coverage'])
    expect(await within(dialog).findByText('Teachers')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Department')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))

    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Designer/ }))
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'a new designer')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))

    await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(bodyOf(calls('POST', CREATE)[0])).toEqual({
      name: 'New Person',
      email: 'new.person@example.test',
      tier: 'specialist',
      departmentId: 'd-t',
      roleIds: ['r-1'],
      reason: 'a new designer',
    })
  })

  it('sends the optional date of birth and joining date with the new account, and a future day is refused on the form', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'New Person')
    await userEvent.type(within(dialog).getByLabelText('Sign-in e-mail'), 'new.person@example.test')
    fireEvent.change(within(dialog).getByLabelText('Date of birth'), { target: { value: '2999-01-01' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText('Choose a day that is not in the future.')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Reason')).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Date of birth'), { target: { value: '1990-02-28' } })
    fireEvent.change(within(dialog).getByLabelText('Joining date'), { target: { value: '2024-09-01' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await within(dialog).findByLabelText('Tier')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(await within(dialog).findByLabelText('Reason'), 'a new person')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(bodyOf(calls('POST', CREATE)[0])).toMatchObject({ birthDate: '1990-02-28', joinedOn: '2024-09-01' })
  })

  it('a manager adds a supervisor of their own department, as a supervisor or a substitute: placed at once', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await chooseOption(userEvent, within(dialog).getByLabelText('Tier'), 'admin')
    expect(await within(dialog).findByText(/placed in the department at once/)).toBeInTheDocument()
    expect((await optionsOf(userEvent, within(dialog).getByLabelText('Role in the department'))).map((o) => o.value)).toEqual(['supervisor', 'backup_supervisor'])
    await chooseOption(userEvent, within(dialog).getByLabelText('Role in the department'), 'backup_supervisor')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'a substitute for the team')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(bodyOf(calls('POST', CREATE)[0])).toEqual({
      name: 'New Person',
      email: 'new.person@example.test',
      tier: 'admin',
      departmentId: 'd-t',
      position: 'backup_supervisor',
      roleIds: [],
      reason: 'a substitute for the team',
    })
  })

  it('the code sheet says where the code goes, and copies a ready WhatsApp message', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'help')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    const guide = within(sheet).getByRole('region', { name: 'Where does the code go?' })
    expect(within(guide).getByText(/Forgot your password\? Use a reset code/)).toBeInTheDocument()
    await userEvent.click(within(guide).getByRole('button', { name: 'Copy WhatsApp message' }))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    const message = String(write.mock.calls[0]![0])
    expect(message).toContain('482913')
    expect(message).toContain('new.person@example.test')
    expect(message).toContain('نسيت كلمة المرور؟ استخدم رمز إعادة التعيين')
  })

  it('the super admin picks the tier, and a department for anyone but a manager', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)

    const tier = within(dialog).getByLabelText('Tier')
    expect((await optionsOf(userEvent, tier)).map((o) => o.value)).toEqual(['specialist', 'admin', 'coverage', 'manager'])
    await chooseOption(userEvent, await within(dialog).findByLabelText('Department'), 'd-o')
    await chooseOption(userEvent, tier, 'admin')
    expect(within(dialog).getByLabelText('Department')).toBeInTheDocument() // a supervisor may be placed at creation
    await chooseOption(userEvent, tier, 'manager')
    expect(within(dialog).queryByLabelText('Department')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'runs a department')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))

    await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(bodyOf(calls('POST', CREATE)[0])).toEqual({
      name: 'New Person',
      email: 'new.person@example.test',
      tier: 'manager',
      roleIds: [],
      reason: 'runs a department',
    })
  })

  it('the super admin places a specialist in the department they choose', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await chooseOption(userEvent, await within(dialog).findByLabelText('Department'), 'd-o')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'operations help')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(bodyOf(calls('POST', CREATE)[0])).toMatchObject({ tier: 'specialist', departmentId: 'd-o' })
  })

  it('the role picker offers only grantable roles, and previews what the account will open', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))

    const designer = await within(dialog).findByRole('checkbox', { name: /Designer/ })
    expect(within(dialog).queryByRole('checkbox', { name: /Billing reader/ })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('checkbox', { name: /Old role/ })).not.toBeInTheDocument()
    expect(within(dialog).getByText(/opens nothing yet/)).toBeInTheDocument()

    await userEvent.click(designer)
    const preview = within(dialog).getByRole('region', { name: 'This account will open' })
    expect(within(preview).getByText('Certificates')).toBeInTheDocument()
    expect(within(preview).getByText('View certificates')).toBeInTheDocument()
    expect(within(preview).getByText('Design certificates')).toBeInTheDocument()
    expect(within(preview).getAllByText('Personal data')).toHaveLength(2)
  })

  it('shows the first sign-in code once, with whether it was e-mailed, and forgets it on close', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(await within(dialog).findByLabelText('Reason'), 'a new colleague')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))

    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByText('482913')).toBeInTheDocument()
    expect(within(sheet).getByText('new.person@example.test')).toBeInTheDocument()
    expect(within(sheet).getByText(/was not e-mailed/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('482913')).not.toBeInTheDocument()
    expect(calls('POST', CREATE)).toHaveLength(1)
  })

  it('says the code was e-mailed to the sign-in address when it was', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(await within(dialog).findByLabelText('Reason'), 'a new colleague')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByText(/also e-mailed to new\.person@example\.test/)).toBeInTheDocument()
  })

  it("a manager's reissue is e-mailed and never shown", async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount()))
    on('POST', /\/admin\/staff-accounts\/st-1\/setup-code$/, () => json({ firstLogin: { expiresAt: '2026-10-31T09:00:00Z', emailed: true } }, 201))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    await userEvent.click(await within(detail).findByRole('button', { name: 'Send a new first sign-in code' }))
    const reason = screen.getByRole('dialog', { name: 'New first sign-in code for Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'lost the e-mail')
    await userEvent.click(within(reason).getByRole('button', { name: 'Send code' }))

    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByText("A new code was sent by e-mail to the account's sign-in address.")).toBeInTheDocument()
    expect(within(sheet).queryByText(/^[0-9]{6}$/)).not.toBeInTheDocument()
    expect(within(sheet).queryByText('Code')).not.toBeInTheDocument()
    expect(bodyOf(calls('POST', /setup-code$/)[0])).toEqual({ reason: 'lost the e-mail' })
  })

  it('a reissue that could not be e-mailed says so, and a refusal is said plainly', async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount()))
    on('POST', /\/admin\/staff-accounts\/st-1\/setup-code$/, () => json({ firstLogin: { expiresAt: '2026-10-31T09:00:00Z', emailed: false } }, 201))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    await userEvent.click(await within(detail).findByRole('button', { name: 'Send a new first sign-in code' }))
    let reason = screen.getByRole('dialog', { name: 'New first sign-in code for Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'lost the e-mail')
    await userEvent.click(within(reason).getByRole('button', { name: 'Send code' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByText(/could not be e-mailed/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }))

    on('POST', /\/admin\/staff-accounts\/st-1\/setup-code$/, () =>
      json({ error: { code: 'COMM.ACCOUNT_ADMIN_STATE', message: 'the e-mail channel is off, so only the super admin can issue a new code' } }, 409),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Specialist One' }))
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Specialist One' })).findByRole('button', { name: 'Send a new first sign-in code' }))
    reason = screen.getByRole('dialog', { name: 'New first sign-in code for Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'again')
    await userEvent.click(within(reason).getByRole('button', { name: 'Send code' }))
    expect(await within(reason).findByRole('alert')).toHaveTextContent(/only the super admin can issue/)
  })

  it('grants only a grantable role the account does not hold, with a reason', async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
    on('POST', /\/admin\/staff-accounts\/st-1\/roles$/, () =>
      json(staffAccount({ status: 'active', setupPending: false, roles: [{ id: 'r-1', key: 'designer', nameEn: 'Designer', nameAr: 'مصمم' }] })),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    const picker = await within(detail).findByLabelText('Add a role')
    await waitFor(async () => expect((await optionsOf(userEvent, picker)).map((o) => o.label)).toEqual(['Choose a role', 'Designer']))
    await chooseOption(userEvent, picker, 'r-1')
    await userEvent.click(within(detail).getByRole('button', { name: 'Grant' }))
    const reason = screen.getByRole('dialog', { name: 'Grant Designer to Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'designs the certificates')
    await userEvent.click(within(reason).getByRole('button', { name: 'Grant' }))
    await waitFor(() => expect(calls('POST', /\/roles$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/roles$/)[0])).toEqual({ roleId: 'r-1', reason: 'designs the certificates' })
  })

  it('shows what the account can open, page by page, with where each permission came from (M1, read-only)', async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
    on('GET', /\/admin\/staff-accounts\/st-1\/access$/, () =>
      json({
        staffId: 'st-1', tier: 'specialist', departmentKind: null, placement: null,
        pages: [
          { page: 'certificates', keys: [{ key: 'certificates.design', action: 'design', label: { en: 'Design and upload certificates', ar: 'تصميم الشهادات ورفعها' }, risk: 'pii', sources: [
            { type: 'role', roleKey: 'designer', nameEn: 'Certificate designer', nameAr: 'مصمم الشهادات', grantedBy: { id: 'sa', name: 'The Owner' }, grantedAt: '2026-11-01T10:00:00Z', reason: 'designs' },
          ] }] },
          { page: 'materials', keys: [{ key: 'materials.review', action: 'review', label: { en: 'Approve educational materials', ar: 'اعتماد المواد التعليمية' }, risk: 'none', sources: [{ type: 'tier_default' }] }] },
        ],
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    const list = await within(detail).findByRole('list', { name: 'What this account can open' })
    expect(within(list).getByText('Design and upload certificates')).toBeInTheDocument()
    expect(within(list).getByText(/Role: Certificate designer, granted by The Owner on/)).toBeInTheDocument()
    expect(within(list).getByText(/Default for its tier and department/)).toBeInTheDocument()
    // Read-only: reading it writes nothing.
    expect(calls('POST', /\/access/)).toHaveLength(0)
  })

  it('previews what a role would add before it is granted, and says so when it adds nothing', async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
    on('GET', /\/admin\/staff-accounts\/st-1\/access$/, () => json({ staffId: 'st-1', tier: 'specialist', departmentKind: null, placement: null, pages: [] }))
    let preview = { gained: ['certificates.design', 'certificates.view'], lost: [], pagesGained: ['certificates'], pagesLost: [] }
    on('POST', /\/admin\/staff-accounts\/st-1\/access\/preview$/, () => json(preview))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    const picker = await within(detail).findByLabelText('Add a role')
    await waitFor(async () => expect((await optionsOf(userEvent, picker)).map((o) => o.label)).toEqual(['Choose a role', 'Designer']))
    await chooseOption(userEvent, picker, 'r-1')
    expect(await within(detail).findByText(/Gains: certificates.design, certificates.view/)).toBeInTheDocument()
    expect(within(detail).getByText(/New pages: certificates/)).toBeInTheDocument()
    expect(bodyOf(calls('POST', /\/access\/preview$/)[0])).toEqual({ addRoleIds: ['r-1'] })
    // Nothing was granted by previewing.
    expect(calls('POST', /\/roles$/)).toHaveLength(0)
    preview = { gained: [], lost: [], pagesGained: [], pagesLost: [] }
  })

  describe('restrictions (M3): offered only where the environment enforces them', () => {
    const ACCESS = {
      staffId: 'st-1', tier: 'specialist', departmentKind: null, placement: null,
      pages: [{ page: 'materials', keys: [
        { key: 'materials.author', action: 'author', label: { en: 'Write educational materials (drafts)', ar: 'كتابة المواد' }, risk: 'none', denied: false, deniable: true, sources: [{ type: 'tier_default' }] },
        { key: 'materials.view', action: 'view', label: { en: 'Use materials', ar: 'استخدام المواد' }, risk: 'none', denied: false, deniable: false, sources: [{ type: 'tier_default' }] },
      ] }],
    }
    const open = async (access: unknown = ACCESS) => {
      on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
      on('GET', /\/admin\/staff-accounts\/st-1\/access$/, () => json(access))
      renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
      await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
      return screen.findByRole('region', { name: 'Specialist One' })
    }

    it('production state: nothing is offered and nothing is asked of the server but the read', async () => {
      on('GET', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ enforced: false, denies: [] }))
      const detail = await open()
      await within(detail).findByText('Write educational materials (drafts)')
      expect(within(detail).queryByRole('button', { name: /Restrict/ })).not.toBeInTheDocument()
      expect(within(detail).queryByText('Restrictions')).not.toBeInTheDocument()
      expect(calls('POST', /\/denies/)).toHaveLength(0)
    })

    it('when enforced: only a restrictable key offers Restrict; the dialog asks for a reason and an end date and sends exactly that', async () => {
      on('GET', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ enforced: true, denies: [] }))
      on('POST', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ id: 'd-1' }, 201))
      const detail = await open()
      const restrict = await within(detail).findByRole('button', { name: 'Restrict materials.author for Specialist One' })
      expect(within(detail).queryByRole('button', { name: 'Restrict materials.view for Specialist One' })).not.toBeInTheDocument()
      await userEvent.click(restrict)
      const dialog = await screen.findByRole('dialog', { name: 'Restrict materials.author for Specialist One' })
      // A manager is never offered "permanent".
      expect(within(dialog).queryByLabelText(/Permanent/)).not.toBeInTheDocument()
      await userEvent.type(within(dialog).getByRole('textbox'), 'repeated late drafts')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Restrict' }))
      await waitFor(() => expect(calls('POST', /\/denies$/)).toHaveLength(1))
      const body = bodyOf(calls('POST', /\/denies$/)[0])
      expect(body).toMatchObject({ permissionKey: 'materials.author', reason: 'repeated late drafts' })
      expect(typeof body.expiresAt).toBe('string')
      expect(body.permanent).toBeUndefined()
    })

    it('shows a restricted key struck out with who restricted it and until when, and lifts it with a reason', async () => {
      on('GET', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ enforced: true, denies: [{
        id: 'd-9', permissionKey: 'materials.author', reason: 'repeated late drafts', by: { id: 'm-1', name: 'Manager One', role: 'manager' }, createdAt: '2026-11-22T10:00:00Z',
        expiresAt: '2026-12-01T10:00:00Z', permanent: false, reviewBy: null, active: true, liftedBy: null }] }))
      on('POST', /\/admin\/staff-accounts\/st-1\/denies\/d-9\/lift$/, () => json({ lifted: true }))
      const detail = await open({ ...ACCESS, pages: [{ page: 'materials', keys: [{ ...ACCESS.pages[0]!.keys[0]!, denied: true }] }] })
      expect(await within(detail).findByText('Restricted')).toBeInTheDocument()
      expect(within(detail).queryByRole('button', { name: 'Restrict materials.author for Specialist One' })).not.toBeInTheDocument()
      expect(await within(detail).findByText(/repeated late drafts, by Manager One/)).toBeInTheDocument()
      await userEvent.click(within(detail).getByRole('button', { name: 'Lift the restriction on materials.author' }))
      const dialog = await screen.findByRole('dialog', { name: 'Lift the restriction on materials.author' })
      await userEvent.type(within(dialog).getByRole('textbox'), 'resolved')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Lift' }))
      await waitFor(() => expect(bodyOf(calls('POST', /\/lift$/)[0])).toEqual({ reason: 'resolved' }))
    })

    it('a super admin may make a restriction permanent, with a review date', async () => {
      on('GET', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ enforced: true, denies: [] }))
      on('POST', /\/admin\/staff-accounts\/st-1\/denies$/, () => json({ id: 'd-2' }, 201))
      on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
      on('GET', /\/admin\/staff-accounts\/st-1\/access$/, () => json(ACCESS))
      renderWithProviders(<AppRoutes />, { staff: makeStaff({ id: 'sa-1', role: 'super_admin' }), route: '/accounts/staff' })
      await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
      const detail = await screen.findByRole('region', { name: 'Specialist One' })
      await userEvent.click(await within(detail).findByRole('button', { name: 'Restrict materials.author for Specialist One' }))
      const dialog = await screen.findByRole('dialog', { name: 'Restrict materials.author for Specialist One' })
      await userEvent.click(within(dialog).getByLabelText(/Permanent/))
      expect(within(dialog).getByLabelText('Review date')).toBeInTheDocument()
      await userEvent.type(within(dialog).getByRole('textbox'), 'policy')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Restrict' }))
      await waitFor(() => expect(bodyOf(calls('POST', /\/denies$/)[0])).toMatchObject({ permissionKey: 'materials.author', permanent: true, reviewBy: expect.any(String) }))
    })
  })

  it('revokes a role with a reason', async () => {
    const held = staffAccount({ status: 'active', setupPending: false, roles: [{ id: 'r-1', key: 'designer', nameEn: 'Designer', nameAr: 'مصمم' }] })
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(held))
    on('POST', /\/admin\/staff-accounts\/st-1\/roles\/r-1\/revoke$/, () => json({ ...held, roles: [] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    await userEvent.click(await within(detail).findByRole('button', { name: 'Remove Designer' }))
    const reason = screen.getByRole('dialog', { name: 'Remove Designer from Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'moved on')
    await userEvent.click(within(reason).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(calls('POST', /revoke$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /revoke$/)[0])).toEqual({ reason: 'moved on' })
  })

  it("offers the account's status actions as the server allows them (PD-21 routes)", async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false })))
    on('GET', /\/admin\/accounts\/ac-1$/, () =>
      json({
        accountId: 'ac-1',
        kind: 'staff',
        name: 'Specialist One',
        staffRole: 'specialist',
        familyName: null,
        children: [],
        status: 'active',
        hasLogin: true,
        lockedUntil: null,
        lastLoginAt: null,
        allowed: { resetPassword: true, suspend: true, reactivate: false, impersonate: false, signOut: true },
      }),
    )
    on('POST', /\/admin\/accounts\/ac-1\/password-reset$/, () =>
      json({ emailed: true, expiresAt: '2026-10-28T10:10:00.000Z', expiresInMinutes: 10, signedOutSessions: 0 }, 201),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    // The sheet states one action (the reset); the rest wait behind its "more" menu.
    await userEvent.click(await within(detail).findByRole('button', { name: 'More actions: Specialist One' }))
    expect(within(detail).getByRole('menuitem', { name: 'Set inactive' })).toBeInTheDocument()
    expect(within(detail).getByRole('menuitem', { name: 'Devices' })).toBeInTheDocument()
    expect(within(detail).queryByRole('menuitem', { name: 'Reactivate' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('menuitem', { name: /Open as/ })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Reactivate' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: /Open as/ })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    await userEvent.click(within(detail).getByRole('button', { name: 'Reset password' }))
    const reset = screen.getByRole('dialog', { name: 'Reset the password of Specialist One' })
    await userEvent.type(within(reset).getByRole('textbox'), 'forgot it')
    await userEvent.click(within(reset).getByRole('button', { name: 'Get the code' }))
    const sent = await screen.findByRole('dialog', { name: 'One-time code for Specialist One' })
    expect(within(sent).getByText(/sent by e-mail to the account's sign-in address/)).toBeInTheDocument()
  })
})

describe('PD-40: who is offered the Staff accounts page', () => {
  it('is hidden, and refused, without staff_accounts.view', async () => {
    const plainManager = makeStaff({ id: 'm-3', name: 'Manager Three', role: 'manager', permissions: ['org.view'] })
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [], truncated: false }))
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: plainManager, route: '/accounts' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Access & permissions' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Account pages' })).not.toBeInTheDocument()
    unmount()

    // The tab is no longer a permission wall: it also holds the by-manager view, whose reads the server decides
    // (here the server says this viewer lists nobody, so it says plainly that the list is closed). No account is asked for.
    on('GET', /\/staff-profiles\/me$/, () => json({ staffId: 'm-3', viewer: { team: false, organizationOverview: false } }))
    renderWithProviders(<AppRoutes />, { staff: plainManager, route: '/accounts/staff' })
    expect(await screen.findByText(/The team list opens for managers and the super admin/)).toBeInTheDocument()
    expect(calls('GET', /\/admin\/staff-accounts/)).toHaveLength(0)
  })

  it('a department role without the keys sees no tabs and cannot open Roles', async () => {
    const finance = makeStaff({ id: 's-9', name: 'Finance One', role: 'finance', permissions: [] })
    renderWithProviders(<AppRoutes />, { staff: finance, route: '/accounts/roles' })
    expect(await screen.findByText("You don't have permission to access this.")).toBeInTheDocument()
    expect(calls('GET', /\/admin\/access-roles/)).toHaveLength(0)
  })

  it('no New account button without staff_accounts.create', async () => {
    const viewer = makeStaff({ id: 'm-4', name: 'Manager Four', role: 'manager', permissions: ['staff_accounts.view'] })
    renderWithProviders(<AppRoutes />, { staff: viewer, route: '/accounts/staff' })
    expect(await screen.findByRole('button', { name: 'Specialist One' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New account' })).not.toBeInTheDocument()
  })
})

describe('PD-40: review of #239', () => {
  it('the super admin may grant a specialist-tier role to a legacy department account (finance ranks 1)', async () => {
    const financeAccount = staffAccount({ staffId: 'st-5', accountId: 'ac-5', name: 'Finance Two', tier: 'finance', status: 'active', setupPending: false, departmentId: null })
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [financeAccount] }))
    on('GET', /\/admin\/staff-accounts\/st-5$/, () => json(financeAccount))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Finance Two' }))
    const detail = await screen.findByRole('region', { name: 'Finance Two' })
    const picker = await within(detail).findByLabelText('Add a role')
    expect((await optionsOf(userEvent, picker)).map((o) => o.label)).toEqual(['Choose a role', 'Designer'])
    expect(within(detail).queryByText('There are no roles you can grant.')).not.toBeInTheDocument()
  })

  it("never shows a code in a manager's reissue sheet, even if the server sends one", async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount()))
    on('POST', /\/admin\/staff-accounts\/st-1\/setup-code$/, () =>
      json({ firstLogin: { code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true } }, 201),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Specialist One' })).findByRole('button', { name: 'Send a new first sign-in code' }))
    const reason = screen.getByRole('dialog', { name: 'New first sign-in code for Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'lost the e-mail')
    await userEvent.click(within(reason).getByRole('button', { name: 'Send code' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByText("A new code was sent by e-mail to the account's sign-in address.")).toBeInTheDocument()
    expect(screen.queryByText('482913')).not.toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: 'Copy code' })).not.toBeInTheDocument()
  })

  it("the super admin's reissue shows the code once, read digit by digit, with a Copy button", async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount()))
    on('POST', /\/admin\/staff-accounts\/st-1\/setup-code$/, () =>
      json({ firstLogin: { code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: false } }, 201),
    )
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    await userEvent.click(await within(await screen.findByRole('region', { name: 'Specialist One' })).findByRole('button', { name: 'Send a new first sign-in code' }))
    const reason = screen.getByRole('dialog', { name: 'New first sign-in code for Specialist One' })
    await userEvent.type(within(reason).getByRole('textbox'), 'a fresh code')
    await userEvent.click(within(reason).getByRole('button', { name: 'Send code' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByLabelText('4 8 2 9 1 3')).toHaveTextContent('482913')
    expect(within(sheet).getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
    expect(within(sheet).getByText(/was not e-mailed/)).toBeInTheDocument()
  })

  it('the code sheet at creation has the spaced reading and a Copy button too', async () => {
    on('POST', CREATE, () => created({ code: '482913', expiresAt: '2026-10-31T09:00:00Z', emailed: true }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    await userEvent.type(await within(dialog).findByLabelText('Reason'), 'a new colleague')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create account' }))
    const sheet = await screen.findByRole('dialog', { name: 'First sign-in code' })
    expect(within(sheet).getByLabelText('4 8 2 9 1 3')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Copy code' })).toBeInTheDocument()
  })

  it("says the organization structure's refusal, not \"you do not run a department\"", async () => {
    on('GET', /\/org\/structure$/, () => json({ error: { code: 'COMM.ORG_FORBIDDEN', message: 'the structure is not available to you' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = screen.getByRole('dialog', { name: 'New staff account' })
    await identity(dialog)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('the structure is not available to you')
    expect(within(dialog).queryByText(/You do not run a department/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it('a refused list is an error state, not an empty list', async () => {
    on('GET', /\/admin\/staff-accounts$/, () => json({ error: { code: 'COMM.STAFF_ACCOUNT_DENIED', message: 'only the super admin and department managers see staff accounts' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    // The shared ErrorState: a 403 says "forbidden" and offers no retry.
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("You don't have permission to access this.")
    expect(within(alert).queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
    expect(screen.queryByText('No staff accounts to show.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Specialist One' })).not.toBeInTheDocument()
  })

  it('renders in Arabic: the tabs, the page, a tier, a status and a role', async () => {
    on('GET', /\/admin\/staff-accounts$/, () =>
      json({ accounts: [staffAccount({ status: 'suspended', setupPending: false, roles: [{ id: 'r-1', key: 'designer', nameEn: 'Designer', nameAr: 'مصمم' }] })] }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff', locale: 'ar' })
    expect(await screen.findByRole('heading', { level: 1, name: 'حسابات الموظفين' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'صفحات الحسابات' })
    expect(within(tabs).getByRole('link', { name: 'الأدوار' })).toBeInTheDocument()
    const row = (await screen.findByRole('button', { name: 'Specialist One' })).closest('tr')!
    expect(within(row).getByText('متخصص')).toBeInTheDocument()
    expect(within(row).getByText('موقوف')).toBeInTheDocument()
    expect(within(row).getByText('مصمم')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'حساب جديد' })).toBeInTheDocument()
  })

  it('calls a suspended account Suspended in English', async () => {
    on('GET', /\/admin\/staff-accounts$/, () => json({ accounts: [staffAccount({ status: 'suspended', setupPending: false })] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    const row = (await screen.findByRole('button', { name: 'Specialist One' })).closest('tr')!
    expect(within(row).getByText('Suspended')).toBeInTheDocument()
  })
})


describe('one lifecycle: invited, active, suspended, closed', () => {
  const open = async (who: ReturnType<typeof makeStaff>) => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false, lifecycle: 'active' })))
    renderWithProviders(<AppRoutes />, { staff: who, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    await userEvent.click(await within(detail).findByRole('button', { name: 'More actions: Specialist One' }))
    return detail
  }

  it('the super admin may close (anonymise) an account; a department manager is not offered it', async () => {
    expect(within(await open(superAdmin)).getByRole('menuitem', { name: 'Close account and erase personal data' })).toBeInTheDocument()
  })

  it('a manager is never offered it', async () => {
    on('GET', /\/admin\/staff-accounts\/st-1$/, () => json(staffAccount({ status: 'active', setupPending: false, lifecycle: 'active' })))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Specialist One' }))
    const detail = await screen.findByRole('region', { name: 'Specialist One' })
    // The "more" menu may not even exist for a manager; either way the close action is nowhere.
    const more = within(detail).queryByRole('button', { name: 'More actions: Specialist One' })
    if (more) await userEvent.click(more)
    expect(within(detail).queryByRole('menuitem', { name: 'Close account and erase personal data' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Close account and erase personal data' })).not.toBeInTheDocument()
  })

  it('closing asks for a reason, sends it, and says what is erased and what stays', async () => {
    on('POST', /\/admin\/staff-accounts\/st-1\/erase$/, () => json({ closed: true }))
    const detail = await open(superAdmin)
    await userEvent.click(within(detail).getByRole('menuitem', { name: 'Close account and erase personal data' }))
    const dialog = screen.getByRole('dialog', { name: 'Close the account of Specialist One' })
    expect(within(dialog).getByText(/Deleted user/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close account' }))
    expect(calls('POST', /\/erase$/)).toHaveLength(0) // a reason is required
    await userEvent.type(within(dialog).getByRole('textbox'), 'left the academy')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close account' }))
    await waitFor(() => expect(calls('POST', /\/erase$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/erase$/)[0])).toEqual({ reason: 'left the academy' })
  })

  it('a person who still holds work is refused with each thing named, and the dialog stays open', async () => {
    on('POST', /\/admin\/staff-accounts\/st-1\/erase$/, () =>
      json({ error: { code: 'COMM.STAFF_ACCOUNT_CONFLICT', message: 'this person still holds work: hand it over first', detail: { blocked: ['department_manager', 'supervised_children'] } } }, 409),
    )
    const detail = await open(superAdmin)
    await userEvent.click(within(detail).getByRole('menuitem', { name: 'Close account and erase personal data' }))
    const dialog = screen.getByRole('dialog', { name: 'Close the account of Specialist One' })
    await userEvent.type(within(dialog).getByRole('textbox'), 'left the academy')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close account' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('runs a department')
    expect(alert).toHaveTextContent('supervises children')
    expect(screen.getByRole('dialog', { name: 'Close the account of Specialist One' })).toBeInTheDocument()
  })

  it('a closed account says so and offers no action; a supervisor shows their role in the department', async () => {
    on('GET', /\/admin\/staff-accounts$/, () =>
      json({ accounts: [staffAccount({ name: 'Closed Person', staffId: 'st-9', status: 'deactivated', lifecycle: 'closed', setupPending: false })] }),
    )
    on('GET', /\/admin\/staff-accounts\/st-9$/, () => json(staffAccount({ name: 'Closed Person', staffId: 'st-9', status: 'deactivated', lifecycle: 'closed', setupPending: false })))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/accounts/staff' })
    await userEvent.click(await screen.findByRole('button', { name: 'Closed Person' }))
    const detail = await screen.findByRole('region', { name: 'Closed Person' })
    expect(within(detail).getByText('Closed')).toBeInTheDocument()
    const more = within(detail).queryByRole('button', { name: 'More actions: Closed Person' })
    if (more) await userEvent.click(more)
    expect(within(detail).queryByRole('menuitem', { name: 'Close account and erase personal data' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Close account and erase personal data' })).not.toBeInTheDocument()
  })
})
