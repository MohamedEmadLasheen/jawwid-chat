import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'

/** The app-update notice inside Finance settings: what each row sends, the confirmation for "required", and who may see it. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const OVERVIEW = {
  reportingCurrency: 'USD', booksStartDate: null, approvalLimit: null, departments: [], moneyLines: [],
  rates: { today: '2026-12-25', fixed: [], egp: null, egpHistory: [] }, lockedMonths: [],
}
const SETTINGS = { ios: { version: '', type: 'normal' }, android: { version: '1.0.3', type: 'normal' } }

function server(extra: Record<string, (body: unknown) => Response> = {}) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), 'http://x').pathname.replace(/^.*\/api\/v1/, '')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    if (key === 'GET /finance/overview') return json(OVERVIEW)
    if (key === 'GET /app-update/settings') return json(SETTINGS)
    const h = extra[key]
    if (h) return h(init?.body ? JSON.parse(String(init.body)) : undefined)
    return json({ error: { code: 'NOT_FOUND', message: key } }, 404)
  })
}
const puts = (f: ReturnType<typeof server>, path: string) => f.mock.calls.filter(([u, i]) => i?.method === 'PUT' && String(u).includes(path))
const render = (locale: 'en' | 'ar' = 'en', staff = superAdmin) => renderWithProviders(<AppRoutes />, { staff, route: '/settings/app-update', locale })

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('App update notice', () => {
  it('shows an iPhone row and an Android row, each with its own saved version', async () => {
    vi.stubGlobal('fetch', server())
    render()
    const ios = await screen.findByRole('form', { name: 'iPhone' })
    const android = screen.getByRole('form', { name: 'Android' })
    expect(within(ios).getByLabelText('Latest version in the store')).toHaveValue('')
    expect(within(android).getByLabelText('Latest version in the store')).toHaveValue('1.0.3')
  })

  it('renders in Arabic with the two types عادي and ضروري', async () => {
    vi.stubGlobal('fetch', server())
    render('ar')
    const ios = await screen.findByRole('form', { name: 'آيفون' })
    const type = within(ios).getByLabelText('النوع') as HTMLSelectElement
    expect([...type.options].map((o) => o.text)).toEqual(['عادي', 'ضروري'])
    expect(type.value).toBe('normal')
  })

  it('saves a normal notice for one platform only, with no confirmation', async () => {
    const f = server({ 'PUT /app-update/settings/ios': (b) => json(b) })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const ios = await screen.findByRole('form', { name: 'iPhone' })
    fireEvent.change(within(ios).getByLabelText('Latest version in the store'), { target: { value: '1.0.10' } })
    await user.click(within(ios).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts(f, '/app-update/settings/ios')).toHaveLength(1))
    expect(JSON.parse(String(puts(f, '/app-update/settings/ios')[0]![1]!.body))).toEqual({ version: '1.0.10', type: 'normal' })
    expect(puts(f, '/app-update/settings/android')).toHaveLength(0)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('rejects an invalid version in the browser and sends nothing', async () => {
    const f = server({ 'PUT /app-update/settings/ios': (b) => json(b) })
    vi.stubGlobal('fetch', f)
    render()
    const ios = await screen.findByRole('form', { name: 'iPhone' })
    fireEvent.change(within(ios).getByLabelText('Latest version in the store'), { target: { value: '1.x' } })
    expect(within(ios).getByRole('alert')).toHaveTextContent('Enter a version like 1.0.3')
    expect(within(ios).getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(puts(f, '/app-update')).toHaveLength(0)
  })

  it('asks once before saving "required", and sends nothing if cancelled', async () => {
    const f = server({ 'PUT /app-update/settings/android': (b) => json(b) })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const android = await screen.findByRole('form', { name: 'Android' })
    await user.selectOptions(within(android).getByLabelText('Type'), 'required')
    await user.click(within(android).getByRole('button', { name: 'Save' }))
    const dialog = await screen.findByRole('dialog')
    expect(puts(f, '/app-update')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(puts(f, '/app-update')).toHaveLength(0)

    await user.click(within(android).getByRole('button', { name: 'Save' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, make it required' }))
    await waitFor(() => expect(puts(f, '/app-update/settings/android')).toHaveLength(1))
    expect(JSON.parse(String(puts(f, '/app-update/settings/android')[0]![1]!.body))).toEqual({ version: '1.0.3', type: 'required' })
  })

  it('switching back to normal, or clearing the version, needs no confirmation', async () => {
    const f = server({ 'PUT /app-update/settings/android': (b) => json(b) })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const android = await screen.findByRole('form', { name: 'Android' })
    fireEvent.change(within(android).getByLabelText('Latest version in the store'), { target: { value: '' } })
    await user.selectOptions(within(android).getByLabelText('Type'), 'required')
    await user.click(within(android).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts(f, '/app-update/settings/android')).toHaveLength(1))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(JSON.parse(String(puts(f, '/app-update/settings/android')[0]![1]!.body))).toEqual({ version: '', type: 'required' })
  })

  it('shows the server refusal', async () => {
    vi.stubGlobal('fetch', server({ 'PUT /app-update/settings/ios': () => json({ error: { code: 'COMM.APP_UPDATE_FORBIDDEN', message: 'no' } }, 403) }))
    const user = userEvent.setup()
    render()
    const ios = await screen.findByRole('form', { name: 'iPhone' })
    fireEvent.change(within(ios).getByLabelText('Latest version in the store'), { target: { value: '1.0.4' } })
    await user.click(within(ios).getByRole('button', { name: 'Save' }))
    expect(await within(ios).findByRole('alert')).toHaveTextContent('Only the super admin may change this.')
  })

  it('a manager who opens the page is refused and the settings are never read', async () => {
    const f = server()
    vi.stubGlobal('fetch', f)
    render('en', manager)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'iPhone' })).not.toBeInTheDocument()
    expect(f.mock.calls.filter(([u]) => String(u).includes('/app-update'))).toHaveLength(0)
  })
})
