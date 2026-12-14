import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'

/**
 * The Announcements page against a mocked API (docs/communication/announcements-contract.md):
 * what it sends (an audience and a typed message, one idempotency key per
 * attempt), what it shows before sending (the exact count), and the history.
 */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const supervisor = makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' })

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any, url: URL) => unknown
type Route = Handler | object | { __status: number; body: unknown }
function server(routes: Record<string, Route>) {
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

const FACTS = {
  families: 4, contacts: 5, teachers: 3,
  countries: [{ code: 'AE', families: 2 }, { code: 'KW', families: 1 }],
  plans: [{ months: 1, families: 1 }, { months: 3, families: 0 }, { months: 6, families: 1 }, { months: 12, families: 1 }],
  children: [{ bucket: 1, families: 1 }, { bucket: 2, families: 1 }, { bucket: 3, families: 0 }, { bucket: 4, families: 1 }],
  unknownCountry: 1, unknownPlan: 1, noChildren: 1,
}

const ESTIMATE = {
  matched: 120, reachable: 100, optedIn: 80, willReceive: 80, inboxOnly: 40,
  excluded: { noDevice: 20, optedOut: 20, unknownCountry: 3 },
  families: 120,
}

function campaign(over: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    createdAt: '2026-12-10T09:30:00.000Z',
    createdBy: { id: 'owner_o', name: 'Owner O' },
    audience: { who: 'families', countries: ['AE'] },
    message: { title: { ar: 'عيد مبارك', en: 'Eid Mubarak' }, body: { ar: 'كل عام وأنتم بخير', en: 'Happy Eid to you all' }, link: { kind: 'none' } },
    linkKind: 'none',
    status: 'sent',
    counts: { targeted: 120, pushScheduled: 80, pushSent: 78, pushDelivered: 75, pushFailed: 3, inboxCreated: 120, read: 41 },
    ...over,
  }
}

const baseRoutes = () => ({
  'GET /announcements/audience/facts': FACTS,
  'POST /announcements/audience/estimate': ESTIMATE,
  'GET /announcements': [campaign()],
})

function render(locale: 'en' | 'ar' = 'en', staff = superAdmin) {
  return renderWithProviders(<AppRoutes />, { staff, route: '/admin/notifications', locale })
}

async function fillMessage(locale: 'en' | 'ar' = 'en') {
  const L = locale === 'en'
    ? { tAr: 'Title (Arabic)', tEn: 'Title (English)', bAr: 'Message (Arabic)', bEn: 'Message (English)' }
    : { tAr: 'العنوان (العربية)', tEn: 'العنوان (الإنجليزية)', bAr: 'نص الرسالة (العربية)', bEn: 'نص الرسالة (الإنجليزية)' }
  await userEvent.type(await screen.findByLabelText(L.tAr), 'عيد مبارك')
  await userEvent.type(screen.getByLabelText(L.tEn), 'Eid Mubarak')
  await userEvent.type(screen.getByLabelText(L.bAr), 'كل عام وأنتم بخير')
  await userEvent.type(screen.getByLabelText(L.bEn), 'Happy Eid')
}

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the audience builder and the live count', () => {
  it('asks the server for a count on every change, and shows matched, push and in-app only with reasons', async () => {
    const estimates: unknown[] = []
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/audience/estimate': (body) => { estimates.push(body); return ESTIMATE },
    }))
    render()
    expect(await screen.findByText('Choose an audience to see how many people it reaches.')).toBeInTheDocument()

    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'everyone' } }))
    const panel = await screen.findByRole('region', { name: 'Who will get it' })
    expect(await within(panel).findByText('120 people')).toBeInTheDocument()
    expect(panel.querySelector('[data-stat="will"]')).toHaveTextContent('80')
    expect(panel.querySelector('[data-stat="inbox"]')).toHaveTextContent('40')
    expect(within(panel).getByText('No device with the app')).toBeInTheDocument()
    expect(within(panel).getByText('Switched push off')).toBeInTheDocument()
    expect(within(panel).getByText('Country unknown')).toBeInTheDocument()
    expect(within(panel).queryByText('Plan unknown')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: /Parents & students/ }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Subscription plan' })).getByRole('button', { name: /6 months/ }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Number of children' })).getByRole('button', { name: /4 or more/ }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Country' })).getByRole('button', { name: /United Arab Emirates/ }))
    await waitFor(() =>
      expect(estimates.at(-1)).toEqual({ audience: { who: 'families', planMonths: [6], children: [4], countries: ['AE'] } }),
    )
  })

  it('says so when nobody matches, and when the count fails', async () => {
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/audience/estimate': { ...ESTIMATE, matched: 0, reachable: 0, optedIn: 0, willReceive: 0, inboxOnly: 0, excluded: { noDevice: 0, optedOut: 0 } },
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    expect(await screen.findByText('Nobody matches this audience.')).toBeInTheDocument()
  })

  it('shows an error state when the estimate fails', async () => {
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/audience/estimate': { __status: 500, body: { error: { code: 'X', message: 'boom' } } },
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    expect(await screen.findByText('The count could not be loaded.')).toBeInTheDocument()
  })
})

describe('the composer', () => {
  it('needs at least one language, shows limits; nothing is sent while invalid', async () => {
    const fetchMock = server(baseRoutes())
    vi.stubGlobal('fetch', fetchMock)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Write the message in Arabic, English or both.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Title (English)'), 'x'.repeat(81))
    expect(screen.getByText('81 of 80')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    // English is started, so its message is needed; Arabic stays untouched and is not required.
    expect(screen.getAllByText('Fill the title and the message for this language, or clear it.').length).toBe(1)
    expect(screen.getByText('Too long: at most 80 characters.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send test to me' }))
    const posts = fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'POST')
    expect(posts.map(([u]) => String(u))).not.toContainEqual(expect.stringMatching(/\/announcements(\/test)?$/))
  })

  it('sends Arabic only, or English only, with just that language in the request (test send and send)', async () => {
    const sent: Array<{ route: string; body: unknown }> = []
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/test': (body) => { sent.push({ route: 'test', body }); return { sent: true, deliveries: 1 } },
      'POST /announcements': (body) => { sent.push({ route: 'send', body }); return campaign() },
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await userEvent.type(screen.getByLabelText('Title (Arabic)'), 'عيد مبارك')
    await userEvent.type(screen.getByLabelText('Message (Arabic)'), 'كل عام وأنتم بخير')
    expect(screen.queryByTestId('preview-en')).not.toBeInTheDocument()
    expect(screen.getByText('Written in one language: everyone gets this text.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send test to me' }))
    await screen.findByText(/Test sent/)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/written in Arabic only/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(sent.map((x) => x.route)).toEqual(['test', 'send']))
    for (const x of sent) {
      const m = (x.body as { message: { title: object; body: object } }).message
      expect(m.title).toEqual({ ar: 'عيد مبارك' })
      expect(m.body).toEqual({ ar: 'كل عام وأنتم بخير' })
    }
  })

  it('previews the push and the inbox card in each language, RTL for Arabic, Western digits', async () => {
    vi.stubGlobal('fetch', server(baseRoutes()))
    render()
    await userEvent.type(await screen.findByLabelText('Title (Arabic)'), 'خصم ٢٠ يوم')
    await userEvent.type(screen.getByLabelText('Title (English)'), 'Hello')
    const ar = screen.getByTestId('preview-ar')
    const en = screen.getByTestId('preview-en')
    expect(ar.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(en.querySelector('[dir="ltr"]')).not.toBeNull()
    expect(within(ar).getByLabelText(/Push/)).toHaveTextContent('خصم 20 يوم')
    expect(within(ar).getByLabelText(/Inbox card/)).toHaveTextContent('خصم 20 يوم')
    expect(within(en).getByLabelText(/Push/)).toHaveTextContent('Hello')
  })

  it('offers a typed link kind, never a URL', async () => {
    const sent: unknown[] = []
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/test': (body) => { sent.push(body); return { sent: true, deliveries: 2 } },
    }))
    render()
    await fillMessage()
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Tapping it opens' }), 'open_payments')
    await userEvent.click(screen.getByRole('button', { name: 'Send test to me' }))
    expect(await screen.findByText('Test sent to your account (2 devices).')).toBeInTheDocument()
    expect(sent).toEqual([{
      message: {
        title: { ar: 'عيد مبارك', en: 'Eid Mubarak' },
        body: { ar: 'كل عام وأنتم بخير', en: 'Happy Eid' },
        link: { kind: 'open_payments' },
      },
    }])
  })

  it('send-test works without choosing an audience', async () => {
    vi.stubGlobal('fetch', server({ ...baseRoutes(), 'POST /announcements/test': { sent: true, deliveries: 0 } }))
    render()
    await fillMessage()
    await userEvent.click(screen.getByRole('button', { name: 'Send test to me' }))
    expect(await screen.findByText(/None of your devices is registered/)).toBeInTheDocument()
  })
})

describe('sending', () => {
  it('confirms with the exact count, then sends once with one idempotency key even on a double click', async () => {
    const posted: Array<{ audience: unknown; message: unknown; idempotencyKey: string }> = []
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    const base = server({
      ...baseRoutes(),
      'GET /announcements/c1': campaign(),
    })
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).endsWith('/announcements') && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)))
        await gate
        return jsonResponse(campaign({ id: 'new1' }), 201)
      }
      return base(input, init)
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    expect(await screen.findByText('120 people')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this announcement?' })
    expect(within(dialog).getByText(/goes now to 120 people: 80 people by push, the rest in the app only/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Everyone/)).toBeInTheDocument()

    const confirm = within(dialog).getByRole('button', { name: 'Send now' })
    await userEvent.dblClick(confirm)
    await waitFor(() => expect(posted).toHaveLength(1))
    release()
    expect(posted[0]!.audience).toEqual({ who: 'everyone' })
    expect(posted[0]!.message).toEqual({
      title: { ar: 'عيد مبارك', en: 'Eid Mubarak' },
      body: { ar: 'كل عام وأنتم بخير', en: 'Happy Eid' },
      link: { kind: 'none' },
    })
    expect(posted[0]!.idempotencyKey).toMatch(/\S{8,}/)
    // Lands on the history with a confirmation.
    expect(await screen.findByText('Announcement sent.')).toBeInTheDocument()
    expect(posted).toHaveLength(1)
  })

  it('reuses the same idempotency key when the same attempt is retried after a failure', async () => {
    const keys: string[] = []
    let calls = 0
    const base = server(baseRoutes())
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).endsWith('/announcements') && init?.method === 'POST') {
        keys.push(JSON.parse(String(init.body)).idempotencyKey)
        calls += 1
        return calls === 1
          ? jsonResponse({ error: { code: 'X', message: 'down' } }, 503)
          : jsonResponse(campaign(), 201)
      }
      return base(input, init)
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await screen.findByText('120 people')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }))
    expect(await screen.findByText(/it will not be sent twice/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[1]).toBe(keys[0])
  })

  it('does not open the dialog when the audience is empty', async () => {
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'POST /announcements/audience/estimate': { ...ESTIMATE, matched: 0, willReceive: 0, inboxOnly: 0 },
    }))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    await fillMessage()
    await screen.findByText('Nobody matches this audience.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('the history', () => {
  it('lists past campaigns with date, sender, audience and counts, and opens a detail', async () => {
    vi.stubGlobal('fetch', server({ ...baseRoutes(), 'GET /announcements/c1': campaign() }))
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Sent announcements' }))
    const card = (await screen.findByText('Eid Mubarak')).closest('li')!
    expect(within(card).getByText(/Owner O/)).toBeInTheDocument()
    expect(within(card).getByText(/Parents & students; /)).toBeInTheDocument()
    const counts = card.querySelector('.ann-card__counts')!
    expect(counts).toHaveTextContent('Delivered75')
    expect(counts).toHaveTextContent('Failed3')
    expect(counts).toHaveTextContent('Read41')
    await userEvent.click(within(card).getByRole('button', { name: /Details/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Announcement details' })
    expect(await within(dialog).findByText('Happy Eid to you all')).toBeInTheDocument()
    expect(within(dialog).getByText('كل عام وأنتم بخير')).toBeInTheDocument()
    expect(within(dialog).getByText('In the inbox')).toBeInTheDocument()
  })

  it('has an empty state', async () => {
    vi.stubGlobal('fetch', server({ ...baseRoutes(), 'GET /announcements': [] }))
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Sent announcements' }))
    expect(await screen.findByText('No announcements yet')).toBeInTheDocument()
  })

  it('shows the forbidden state when the server says no', async () => {
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'GET /announcements': { __status: 403, body: { error: { code: 'ANNOUNCEMENT_FORBIDDEN', message: 'no' } } },
    }))
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'Sent announcements' }))
    expect(await screen.findByText("You don't have permission to access this.")).toBeInTheDocument()
  })
})

describe('access', () => {
  it('does not open for anyone but the super admin', async () => {
    const fetchMock = server(baseRoutes())
    vi.stubGlobal('fetch', fetchMock)
    render('en', supervisor)
    await waitFor(() => expect(screen.queryByRole('radio', { name: /Everyone/ })).not.toBeInTheDocument())
    expect(screen.queryByText('New announcement')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/announcements'))).toEqual([])
  })
})

describe('Arabic', () => {
  it('is the same page in Arabic, with Arabic labels and counts', async () => {
    vi.stubGlobal('fetch', server(baseRoutes()))
    render('ar')
    expect(await screen.findByRole('heading', { level: 1, name: 'الإشعارات والإعلانات' })).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('radio', { name: /الجميع/ }))
    const panel = await screen.findByRole('region', { name: 'من سيستلمه' })
    expect(await within(panel).findByText('120 شخصًا')).toBeInTheDocument()
    await fillMessage('ar')
    await userEvent.click(screen.getByRole('button', { name: 'إرسال' }))
    const dialog = await screen.findByRole('dialog', { name: 'إرسال هذا الإعلان؟' })
    expect(within(dialog).getByText(/يُرسَل الآن إلى 120 شخصًا/)).toBeInTheDocument()
  })
})
