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
    expect(fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/announcements'))).toEqual([
      // The navigation's one probe (does the server list this account as a supervisor or a manager?): never a page request.
      '/api/v1/announcements/log/senders',
    ])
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

/* ---- Supervisor announcements and the department sent log (server decides who is who) ---- */

const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })
const teacherStaff = makeStaff({ id: 'spec_s', name: 'Spec S', role: 'specialist' })
const forbidden = (code = 'COMM.ANNOUNCEMENT_FORBIDDEN') => ({ __status: 403, body: { error: { code, message: 'no' } } })

const SUP_FACTS = { ...FACTS, teachers: 0, scope: 'supervisor' }
const SUP_ESTIMATE = { ...ESTIMATE, matched: 12, reachable: 10, optedIn: 9, willReceive: 9, inboxOnly: 3, families: 6, skippedRateLimited: 2 }

function logEntry(over: Record<string, unknown> = {}) {
  return {
    kind: 'announcement', id: 'a1', at: '2026-12-10T09:30:00.000Z',
    sender: { id: 'sup1', name: 'Sara Supervisor' },
    audience: { targeted: 12, families: 6 },
    text: { title: { ar: 'تذكير', en: 'Reminder' }, body: { ar: 'غدًا حصة', en: 'Lesson tomorrow' }, storyBody: null, mediaKind: null },
    counts: { targeted: 12, pushScheduled: 9, pushSent: 9, pushDelivered: 8, pushFailed: 1, inboxCreated: 12, read: 5 },
    status: 'sent',
    ...over,
  }
}
const STORY_ENTRY = logEntry({
  kind: 'story', id: 's1', at: '2026-12-11T09:30:00.000Z', sender: { id: 'sup2', name: 'Omar Supervisor' },
  audience: { targeted: 7, families: null },
  text: { title: { ar: '', en: '' }, body: { ar: '', en: '' }, storyBody: 'Well done everyone', mediaKind: null },
  counts: { targeted: 7, pushScheduled: 0, pushSent: 0, pushDelivered: 0, pushFailed: 0, inboxCreated: 0, read: 4 },
  status: 'published',
})
const SENDERS = { scope: 'department', senders: [{ id: 'sup1', name: 'Sara Supervisor' }, { id: 'sup2', name: 'Omar Supervisor' }] }

function renderAt(staff: typeof manager, route = '/announcements', locale: 'en' | 'ar' = 'en') {
  return renderWithProviders(<AppRoutes />, { staff, route, locale })
}

describe('supervisor mode (her own students\' families only)', () => {
  const routes = () => ({
    'GET /announcements/audience/facts': SUP_FACTS,
    'POST /announcements/audience/estimate': SUP_ESTIMATE,
    'GET /announcements/log': { scope: 'own', nextCursor: null, entries: [logEntry()] },
    'GET /announcements/log/senders': { scope: 'own', senders: [{ id: 'admin_a', name: 'Admin A' }] },
  })

  it('locks the audience to her families: no who selector, the audience sent is families, the count and the skipped note show', async () => {
    const estimates: Array<{ audience: unknown }> = []
    vi.stubGlobal('fetch', server({ ...routes(), 'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return SUP_ESTIMATE } }))
    renderAt(supervisor)
    expect(await screen.findByText("Your students' families only")).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Everyone/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Teachers/ })).not.toBeInTheDocument()
    const panel = await screen.findByRole('region', { name: 'Who will get it' })
    expect(await within(panel).findByText('12 people')).toBeInTheDocument()
    expect(within(panel).getByText('2 families already received the maximum number of messages in the last 24 hours and are skipped.')).toBeInTheDocument()
    expect(estimates.at(-1)!.audience).toEqual({ who: 'families' })
    // Her tabs: the composer and her own sends (no org-wide history).
    expect(screen.getByRole('button', { name: 'My sends' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sent announcements' })).not.toBeInTheDocument()
  })

  it('confirms with the number of families and "your students\' families only", then sends families only', async () => {
    const posted: Array<{ audience: unknown }> = []
    const base = server(routes())
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).endsWith('/announcements') && init?.method === 'POST') {
        posted.push(JSON.parse(String(init.body)))
        return jsonResponse(campaign({ id: 'new1' }), 201)
      }
      return base(input, init)
    }))
    renderAt(supervisor)
    await fillMessage()
    expect(await screen.findByText('12 people')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this announcement?' })
    expect(within(dialog).getByText("6 families, your students' families only.")).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.audience).toEqual({ who: 'families' })
    expect(await screen.findByText('Announcement sent.')).toBeInTheDocument()
  })

  it('says nothing was sent on 429 (every family at the limit) and on 403 scope refusal, in English and Arabic', async () => {
    for (const [status, code, en, ar] of [
      [429, 'COMM.ANNOUNCEMENT_RATE_LIMITED', 'Every one of these families already received the maximum number of messages in the last 24 hours. Nothing was sent; try again later.', 'كل هذه العائلات استلمت الحد الأقصى من الرسائل خلال آخر 24 ساعة. لم يُرسَل شيء، حاول لاحقًا.'],
      [403, 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN', "You can send only to your own students' families. Nothing was sent.", 'يمكنك الإرسال إلى عائلات طلابك فقط. لم يُرسَل شيء.'],
    ] as const) {
      for (const locale of ['en', 'ar'] as const) {
        const base = server(routes())
        vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
          if (String(input).endsWith('/announcements') && init?.method === 'POST') return jsonResponse({ error: { code, message: 'x' } }, status)
          return base(input, init)
        }))
        const { unmount } = renderAt(supervisor, '/announcements', locale)
        await fillMessage(locale)
        await screen.findByRole('region', { name: locale === 'en' ? 'Who will get it' : 'من سيستلمه' })
        await waitFor(() => expect(screen.getAllByText(/12|١٢/).length).toBeGreaterThan(0))
        await userEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Send' : 'إرسال' }))
        const dialog = await screen.findByRole('dialog')
        await userEvent.click(within(dialog).getByRole('button', { name: locale === 'en' ? 'Send now' : 'أرسل الآن' }))
        expect(await screen.findByRole('alert')).toHaveTextContent(locale === 'en' ? en : ar)
        unmount()
        vi.unstubAllGlobals()
      }
    }
  })

  it('opens "My sends" with her own entries and no supervisor filter', async () => {
    vi.stubGlobal('fetch', server(routes()))
    renderAt(supervisor)
    await userEvent.click(await screen.findByRole('button', { name: 'My sends' }))
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Supervisor' })).not.toBeInTheDocument()
  })
})

describe('department manager (reads, never sends)', () => {
  const routes = () => ({
    'GET /announcements/audience/facts': forbidden(),
    'GET /announcements/log/senders': SENDERS,
    'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [logEntry(), STORY_ENTRY] },
  })

  it('shows only the department log: no composer, no send button, both kinds with sender, kind, counts and audience', async () => {
    vi.stubGlobal('fetch', server(routes()))
    renderAt(manager)
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    expect(screen.queryByText('Audience')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New announcement' })).not.toBeInTheDocument()
    expect(screen.getByText(/Sara Supervisor/)).toBeInTheDocument()
    expect(screen.getByText(/Omar Supervisor/)).toBeInTheDocument()
    expect(screen.getByText('Announcement')).toBeInTheDocument()
    expect(screen.getByText('Story')).toBeInTheDocument()
    expect(screen.getByText(/6 families/)).toBeInTheDocument()
    expect(screen.getByText(/7 recipients/)).toBeInTheDocument()
    expect(screen.getByText('Well done everyone')).toBeInTheDocument()
  })

  it('filters by supervisor and by kind (query parameters), and pages with the cursor', async () => {
    const queries: string[] = []
    const pages: Record<string, unknown> = {
      '': { scope: 'department', nextCursor: 'c2', entries: [logEntry()] },
      c2: { scope: 'department', nextCursor: null, entries: [logEntry({ id: 'a2', text: { title: { ar: '', en: 'Second page' }, body: { ar: '', en: 'b' }, storyBody: null, mediaKind: null } })] },
    }
    vi.stubGlobal('fetch', server({
      ...routes(),
      'GET /announcements/log': (_b: unknown, url: URL) => {
        queries.push(url.search)
        return pages[url.searchParams.get('cursor') ?? '']
      },
    }))
    renderAt(manager)
    await screen.findByText('Reminder')
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('Second page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    expect(queries.some((q) => q.includes('cursor=c2'))).toBe(true)

    await userEvent.click(screen.getByRole('button', { name: 'Stories' }))
    await waitFor(() => expect(queries.at(-1)).toContain('kind=story'))
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Sender' }), 'Sara Supervisor')
    await waitFor(() => expect(queries.at(-1)).toContain('senderId=sup1'))
    expect(queries.at(-1)).toContain('kind=story')
  })

  it('opens a detail for an entry, and has empty and error states', async () => {
    vi.stubGlobal('fetch', server(routes()))
    const first = renderAt(manager)
    await userEvent.click(await screen.findByRole('button', { name: /Details: Reminder/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Sent item details' })
    expect(within(dialog).getByText('Lesson tomorrow')).toBeInTheDocument()
    expect(within(dialog).getByText('غدًا حصة')).toBeInTheDocument()
    first.unmount()

    vi.stubGlobal('fetch', server({ ...routes(), 'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [] } }))
    const second = renderAt(manager)
    expect(await screen.findByText('Nothing sent yet')).toBeInTheDocument()
    second.unmount()

    vi.stubGlobal('fetch', server({ ...routes(), 'GET /announcements/log': { __status: 500, body: { error: { code: 'X', message: 'boom' } } } }))
    renderAt(manager)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('shows the department label, in Arabic too', async () => {
    vi.stubGlobal('fetch', server(routes()))
    renderAt(manager, '/announcements', 'ar')
    expect(await screen.findByText('تذكير')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'المُرسِل' })).toBeInTheDocument()
  })
})

describe('nobody else', () => {
  it('shows the forbidden state when the server refuses both the send scope and the log', async () => {
    vi.stubGlobal('fetch', server({
      'GET /announcements/audience/facts': forbidden(),
      'GET /announcements/log/senders': forbidden(),
    }))
    renderAt(supervisor)
    expect(await screen.findByText("You don't have permission to access this.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
  })

  it('offers the sidebar entry only when the server confirms (a supervisor or a manager); never to other roles', async () => {
    const confirmed = server({ 'GET /announcements/log/senders': SENDERS })
    vi.stubGlobal('fetch', confirmed)
    const a = renderAt(manager, '/chat')
    await waitFor(() => expect(confirmed.mock.calls.some(([u]) => String(u).includes('/announcements/log/senders'))).toBe(true))
    a.unmount()
    // A role the lists never offer it to does not even ask.
    const none = server({})
    vi.stubGlobal('fetch', none)
    renderAt(teacherStaff, '/certificates')
    await new Promise((r) => setTimeout(r, 50))
    expect(none.mock.calls.some(([u]) => String(u).includes('/announcements'))).toBe(false)
  })
})

describe('super admin keeps the page and gains the all-sends log', () => {
  it('still opens on the composer with the who selector, and lists All sends', async () => {
    vi.stubGlobal('fetch', server({
      ...baseRoutes(),
      'GET /announcements/log/senders': { scope: 'org', senders: [{ id: 'sup1', name: 'Sara Supervisor' }] },
      'GET /announcements/log': { scope: 'org', nextCursor: null, entries: [logEntry()] },
    }))
    render()
    expect(await screen.findByRole('radio', { name: /Everyone/ })).toBeInTheDocument()
    expect(screen.queryByText("Your students' families only")).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'All sends' }))
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
  })
})

describe('QA fixes: never a silent send, proper plurals, neutral labels', () => {
  it('Send with nobody left to reach (every family at the limit) shows why, and sends nothing', async () => {
    const fetchMock = server({
      'GET /announcements/audience/facts': SUP_FACTS,
      'POST /announcements/audience/estimate': { ...SUP_ESTIMATE, matched: 0, reachable: 0, optedIn: 0, willReceive: 0, inboxOnly: 0, families: 0, skippedRateLimited: 4 },
    })
    vi.stubGlobal('fetch', fetchMock)
    renderAt(supervisor)
    await fillMessage()
    await screen.findByText('Nobody matches this audience.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was sent')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).endsWith('/announcements') && (i as RequestInit | undefined)?.method === 'POST')).toBe(false)
  })

  it('counts families with the right plural in English and Arabic (1, 2, 3, 11)', async () => {
    const entries = [1, 2, 3, 11].map((n) => logEntry({ id: `p${n}`, audience: { targeted: n, families: n } }))
    for (const [locale, expected] of [
      ['en', ['1 family', '2 families', '3 families', '11 families']],
      ['ar', ['عائلة واحدة', 'عائلتان', '3 عائلات', '11 عائلة']],
    ] as const) {
      vi.stubGlobal('fetch', server({
        'GET /announcements/audience/facts': forbidden(),
        'GET /announcements/log/senders': SENDERS,
        'GET /announcements/log': { scope: 'department', nextCursor: null, entries },
      }))
      const view = renderAt(manager, '/announcements', locale)
      for (const text of expected) expect((await screen.findAllByText(new RegExp(text))).length).toBeGreaterThan(0)
      view.unmount()
      vi.unstubAllGlobals()
    }
  })

  it('uses "recipient" singular for a one-person story', async () => {
    vi.stubGlobal('fetch', server({
      'GET /announcements/audience/facts': forbidden(),
      'GET /announcements/log/senders': SENDERS,
      'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [{ ...STORY_ENTRY, audience: { targeted: 1, families: null } }] },
    }))
    renderAt(manager)
    expect(await screen.findByText(/1 recipient(?!s)/)).toBeInTheDocument()
  })
})

describe('department managers send to their own department audience', () => {
  const OPS_FACTS = { ...FACTS, teachers: 0, scope: 'operations_manager' }
  const TEA_FACTS = { ...FACTS, families: 0, contacts: 0, countries: [], scope: 'teachers_manager' }
  const OPS_EST = { ...ESTIMATE, matched: 30, families: 30 }
  const TEA_EST = { ...ESTIMATE, matched: 9, families: 0, excluded: { noDevice: 1, optedOut: 0, unknownCountry: 0 } }
  const DEPT = { 'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [logEntry()] }, 'GET /announcements/log/senders': SENDERS }

  it('Operations manager: audience locked to all families (no teacher / pay-type / recipients controls), estimate is who=families, tab "Sent by my department"', async () => {
    const estimates: Array<{ audience: unknown }> = []
    vi.stubGlobal('fetch', server({
      ...DEPT,
      'GET /announcements/audience/facts': OPS_FACTS,
      'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return OPS_EST },
    }))
    renderAt(manager)
    expect(await screen.findByText('All families')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Everyone/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Teachers/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Pay type')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /recipients/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sent by my department' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sent announcements' })).not.toBeInTheDocument()
    const panel = await screen.findByRole('region', { name: 'Who will get it' })
    expect(await within(panel).findByText('30 people')).toBeInTheDocument()
    expect(estimates.at(-1)!.audience).toEqual({ who: 'families' })
  })

  it('Operations manager: confirm says all families, send posts who=families; 403 scope refusal is friendly (EN + AR)', async () => {
    for (const locale of ['en', 'ar'] as const) {
      const posted: Array<{ audience: unknown }> = []
      const base = server({ ...DEPT, 'GET /announcements/audience/facts': OPS_FACTS, 'POST /announcements/audience/estimate': OPS_EST })
      let refuse = true
      vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
        if (String(input).endsWith('/announcements') && init?.method === 'POST') {
          posted.push(JSON.parse(String(init.body)))
          return refuse ? jsonResponse({ error: { code: 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN', message: 'x' } }, 403) : jsonResponse(campaign({ id: 'n1' }), 201)
        }
        return base(input, init)
      }))
      const { unmount } = renderAt(manager, '/announcements', locale)
      await fillMessage(locale)
      await screen.findByRole('region', { name: locale === 'en' ? 'Who will get it' : 'من سيستلمه' })
      await waitFor(() => expect(screen.getAllByText(/30|٣٠/).length).toBeGreaterThan(0))
      await userEvent.click(screen.getByRole('button', { name: locale === 'en' ? 'Send' : 'إرسال' }))
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText(locale === 'en' ? '30 families, all families.' : /من كل العائلات/)).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: locale === 'en' ? 'Send now' : 'أرسل الآن' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(locale === 'en' ? 'You can send only to families. Nothing was sent.' : 'يمكنك الإرسال إلى العائلات فقط. لم يُرسَل شيء.')
      expect(posted[0]!.audience).toEqual({ who: 'families' })
      unmount()
      vi.unstubAllGlobals()
      refuse = false
    }
  })

  it('Teachers manager: audience locked to all teachers, no pay type, no family filters, estimate is who=teachers, confirm says all teachers', async () => {
    const estimates: Array<{ audience: unknown }> = []
    vi.stubGlobal('fetch', server({
      ...DEPT,
      'GET /announcements/audience/facts': TEA_FACTS,
      'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return TEA_EST },
    }))
    renderAt(manager)
    expect(await screen.findByText('All teachers')).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /Families/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Pay type')).not.toBeInTheDocument()
    expect(screen.queryByText('Plan')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /recipients/i })).not.toBeInTheDocument()
    await fillMessage()
    const panel = await screen.findByRole('region', { name: 'Who will get it' })
    expect(await within(panel).findByText('9 people')).toBeInTheDocument()
    expect(estimates.at(-1)!.audience).toEqual({ who: 'teachers' })
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('9 teachers, all teachers.')).toBeInTheDocument()
  })

  it('Teachers manager: 403 scope refusal is friendly in Arabic', async () => {
    const base = server({ ...DEPT, 'GET /announcements/audience/facts': TEA_FACTS, 'POST /announcements/audience/estimate': TEA_EST })
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).endsWith('/announcements') && init?.method === 'POST') return jsonResponse({ error: { code: 'COMM.ANNOUNCEMENT_SCOPE_FORBIDDEN', message: 'x' } }, 403)
      return base(input, init)
    }))
    renderAt(manager, '/announcements', 'ar')
    await fillMessage('ar')
    await waitFor(() => expect(screen.getAllByText(/9|٩/).length).toBeGreaterThan(0))
    await userEvent.click(screen.getByRole('button', { name: 'إرسال' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'أرسل الآن' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('يمكنك الإرسال إلى المعلمين فقط')
  })

  it('a manager of another department (facts 403, log 200) stays read-only: no composer, log tab only', async () => {
    vi.stubGlobal('fetch', server({ ...DEPT, 'GET /announcements/audience/facts': forbidden() }))
    renderAt(manager)
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    expect(screen.queryByText('All families')).not.toBeInTheDocument()
    expect(screen.queryByText('All teachers')).not.toBeInTheDocument()
  })

  it('the super admin still picks who (cards) and is unchanged', async () => {
    vi.stubGlobal('fetch', server({ ...baseRoutes(), 'GET /announcements/audience/facts': { ...FACTS, scope: 'org' } }))
    render()
    expect(await screen.findByRole('radio', { name: /Teachers/ })).toBeInTheDocument()
    expect(screen.queryByText('All families')).not.toBeInTheDocument()
  })

  it('log: a teacher send reads "N teachers" (never "0 families"), the filter says Sender, and the Arabic tab is "إرسالات قسمي"', async () => {
    const teacherEntry = logEntry({ id: 't1', audience: { targeted: 9, families: 0 }, text: { title: { ar: '', en: 'Staff memo' }, body: { ar: '', en: 'b' }, storyBody: null, mediaKind: null } })
    vi.stubGlobal('fetch', server({
      ...DEPT,
      'GET /announcements/audience/facts': { ...FACTS, families: 0, scope: 'teachers_manager' },
      'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [teacherEntry] },
    }))
    renderAt(manager, '/announcements', 'ar')
    await userEvent.click(await screen.findByRole('button', { name: 'إرسالات قسمي' }))
    expect(await screen.findByText('Staff memo')).toBeInTheDocument()
    expect(screen.queryByText(/0 عائلات|٠ عائلة|صفر عائل/)).not.toBeInTheDocument()
    expect(screen.getByText(/9|٩/, { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'المُرسِل' })).toBeInTheDocument()
  })

  it('log in English: "9 teachers"', async () => {
    const teacherEntry = logEntry({ id: 't1', audience: { targeted: 9, families: 0 } })
    vi.stubGlobal('fetch', server({
      ...DEPT,
      'GET /announcements/audience/facts': { ...FACTS, families: 0, scope: 'teachers_manager' },
      'GET /announcements/log': { scope: 'department', nextCursor: null, entries: [teacherEntry] },
    }))
    renderAt(manager)
    await userEvent.click(await screen.findByRole('button', { name: 'Sent by my department' }))
    expect(await screen.findByText(/9 teachers/)).toBeInTheDocument()
    expect(screen.queryByText(/0 families/)).not.toBeInTheDocument()
  })
})
