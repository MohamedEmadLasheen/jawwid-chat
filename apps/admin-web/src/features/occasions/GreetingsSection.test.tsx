import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { O, SAMPLE } from './copy'

/** The Greetings section of the Occasions page against a mocked API. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const tpl = (key: string, locale: string, title: string, body: string, placeholders: string[], version = 1) => ({
  key, locale, title, body, version, placeholders,
})
const TEMPLATES = [
  tpl('occasion_birthday', 'ar', 'عيد ميلاد سعيد {name}', 'كل عام وأنت بخير يا {name}. من {sender}', ['{name}', '{sender}']),
  tpl('occasion_birthday', 'en', 'Happy birthday {name}', 'Many happy returns, {name}. From {sender}', ['{name}', '{sender}']),
  tpl('occasion_anniversary', 'ar', 'ذكرى انضمامك {name}', 'مرّت {duration} معنا ({years})', ['{name}', '{sender}', '{duration}', '{years}']),
  tpl('occasion_anniversary', 'en', 'Anniversary {name}', 'It has been {duration} ({years})', ['{name}', '{sender}', '{duration}', '{years}']),
]
const settings = (over: Record<string, unknown> = {}) => ({ enabled: false, canEdit: true, templates: TEMPLATES, ...over })

type Handler = (body: any, url: URL) => unknown // eslint-disable-line @typescript-eslint/no-explicit-any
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
        return json(o.body, o.__status)
      }
      return json(out)
    }
    return json({ error: { code: 'NOT_FOUND', message: `no route ${key}` } }, 404)
  })
}

const people = { 'GET /occasions/people': { people: [], nextOffset: null } }
const render = (locale: 'en' | 'ar' = 'en', staff = superAdmin) =>
  renderWithProviders(<AppRoutes />, { staff, route: '/occasions', locale })
const calls = (f: ReturnType<typeof server>, method: string, path: string) =>
  f.mock.calls.filter(([u, i]) => (i?.method ?? 'GET') === method && String(u).includes(path))
const bodyOf = (c: unknown[]) => JSON.parse(String((c[1] as RequestInit).body))

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Greetings section', () => {
  it('ships off and says nothing is being sent', async () => {
    vi.stubGlobal('fetch', server({ ...people, 'GET /occasions/settings': settings() }))
    render()
    const sw = await screen.findByRole('switch', { name: 'Automatic greetings' })
    expect(sw).not.toBeChecked()
    expect(screen.getByText('Nothing is being sent until you turn this on.')).toBeInTheDocument()
    expect(screen.getByText(/greeted in their own morning/)).toBeInTheDocument()
  })

  it('needs the in-page confirmation before it PATCHes enabled:true', async () => {
    const f = server({
      ...people,
      'GET /occasions/settings': settings(),
      'PATCH /occasions/settings': (b: { enabled: boolean }) => ({ enabled: b.enabled }),
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('switch', { name: 'Automatic greetings' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/every morning, at each person’s local time/)).toBeInTheDocument()
    expect(calls(f, 'PATCH', '/occasions/settings')).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/occasions/settings')).toHaveLength(1))
    expect(bodyOf(calls(f, 'PATCH', '/occasions/settings')[0]!)).toEqual({ enabled: true })
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Automatic greetings' })).toBeChecked())
    expect(screen.queryByText('Nothing is being sent until you turn this on.')).not.toBeInTheDocument()
  })

  it('cancelling the confirmation sends nothing', async () => {
    const f = server({ ...people, 'GET /occasions/settings': settings() })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('switch', { name: 'Automatic greetings' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls(f, 'PATCH', '/occasions/settings')).toHaveLength(0)
    expect(screen.getByRole('switch', { name: 'Automatic greetings' })).not.toBeChecked()
  })

  it('is read only for a manager (canEdit false)', async () => {
    vi.stubGlobal('fetch', server({ ...people, 'GET /occasions/settings': settings({ canEdit: false }) }))
    render('en', manager)
    const sw = await screen.findByRole('switch', { name: 'Automatic greetings' })
    expect(sw).toBeDisabled()
    expect(screen.getByText(/Only the super admin can change/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Insert/ })).not.toBeInTheDocument()
  })

  it('saves only the edited template', async () => {
    const f = server({
      ...people,
      'GET /occasions/settings': settings(),
      'PUT /occasions/templates/occasion_birthday/en': (b: { title: string; body: string }) => ({ ...TEMPLATES[1], ...b, version: 2 }),
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const title = await screen.findByRole('textbox', { name: 'Birthday · English: Title' })
    for (const b of screen.getAllByRole('button', { name: /^Save / })) expect(b).toBeDisabled()
    await user.clear(title)
    await user.type(title, 'Hello {{name}')
    const save = screen.getByRole('button', { name: 'Save Birthday · English' })
    expect(save).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Save Birthday · Arabic' })).toBeDisabled()
    await user.click(save)
    await waitFor(() => expect(calls(f, 'PUT', '/occasions/templates')).toHaveLength(1))
    expect(String(calls(f, 'PUT', '/occasions/templates')[0]![0])).toContain('/occasions/templates/occasion_birthday/en')
    expect(bodyOf(calls(f, 'PUT', '/occasions/templates')[0]!)).toEqual({
      title: 'Hello {name}',
      body: 'Many happy returns, {name}. From {sender}',
    })
    expect(await screen.findByText('Version 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Birthday · English' })).toBeDisabled()
  })

  it('inserts a placeholder chip into the body', async () => {
    vi.stubGlobal('fetch', server({ ...people, 'GET /occasions/settings': settings() }))
    const user = userEvent.setup()
    render()
    const body = (await screen.findByRole('textbox', { name: 'Anniversary · English: Message' })) as HTMLTextAreaElement
    await user.click(body)
    await user.keyboard('{Control>}{End}{/Control}')
    const chips = screen.getAllByRole('button', { name: 'Insert {years}' })
    expect(chips.length).toBeGreaterThan(0)
    await user.click(chips[chips.length - 1]!)
    expect(body.value).toContain('{years}')
    expect(screen.getByRole('button', { name: 'Save Anniversary · English' })).toBeEnabled()
  })

  it('shows the server message for an invalid template', async () => {
    const f = server({
      ...people,
      'GET /occasions/settings': settings(),
      'PUT /occasions/templates/occasion_birthday/en': {
        __status: 400,
        body: { error: { code: 'COMM.OCCASION_TEMPLATE_INVALID', message: 'Unknown placeholder {foo}.', message_ar: 'متغير غير معروف {foo}.' } },
      },
    })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const title = await screen.findByRole('textbox', { name: 'Birthday · English: Title' })
    await user.type(title, ' {{foo}')
    await user.click(screen.getByRole('button', { name: 'Save Birthday · English' }))
    expect(await screen.findByText('Unknown placeholder {foo}.')).toBeInTheDocument()
  })

  it('previews with sample values filled in', async () => {
    vi.stubGlobal('fetch', server({ ...people, 'GET /occasions/settings': settings() }))
    render()
    await screen.findByRole('switch', { name: 'Automatic greetings' })
    expect(screen.getByTestId('preview-body-occasion_anniversary-en')).toHaveTextContent('It has been a full year (1)')
    expect(screen.getByTestId('preview-title-occasion_birthday-en')).toHaveTextContent('Happy birthday Sam')
    expect(screen.getByTestId('preview-body-occasion_birthday-ar')).toHaveTextContent('من جَوِّد')
    expect(screen.getByTestId('preview-body-occasion_anniversary-ar')).toHaveTextContent('مرّت سنة كاملة معنا (1)')
  })

  it('reads in Arabic with right-to-left Arabic fields and the diacritic academy name', async () => {
    vi.stubGlobal('fetch', server({ ...people, 'GET /occasions/settings': settings() }))
    render('ar')
    expect(await screen.findByRole('switch', { name: 'التهنئة التلقائية' })).toBeInTheDocument()
    expect(screen.getByText('لا يُرسل شيء إلى أن تفعّل هذا الخيار.')).toBeInTheDocument()
    const arField = screen.getByRole('textbox', { name: 'عيد الميلاد · العربية: العنوان' })
    expect(arField).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('textbox', { name: 'عيد الميلاد · الإنجليزية: العنوان' })).toHaveAttribute('dir', 'ltr')
  })

  it('never writes the academy name without its diacritics', () => {
    const all = JSON.stringify([O, SAMPLE])
    expect(all).not.toContain('جويد')
    expect(SAMPLE.ar.sender).toBe('جَوِّد')
    expect(SAMPLE.en.sender).toBe('Jawwid')
  })
})
