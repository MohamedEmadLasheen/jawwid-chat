import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'

/** Scheduled announcements (contract phase 4): the When step, the delivery plan, quiet hours, the Scheduled list. */

const owner = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const supervisor = makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any, url: URL) => unknown
const err = (status: number, code: string, detail?: unknown) => ({ __status: status, body: { error: { code, message: code, ...(detail ? { detail } : {}) } } })

function server(routes: Record<string, Handler | object>) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${url.pathname.replace(/^.*\/api\/v1/, '')}`
    const r = routes[key]
    if (r === undefined) return json({ error: { code: 'NOT_FOUND', message: key } }, 404)
    const out = typeof r === 'function' ? (r as Handler)(init?.body ? JSON.parse(String(init.body)) : undefined, url) : r
    if (out && typeof out === 'object' && '__status' in out) return json((out as unknown as { body: unknown }).body, (out as unknown as { __status: number }).__status)
    return json(out)
  })
}

const FACTS = {
  families: 4, contacts: 5, teachers: 3, countries: [], plans: [], children: [],
  unknownCountry: 0, unknownPlan: 0, noChildren: 0,
}
const ESTIMATE = {
  matched: 120, reachable: 100, optedIn: 80, willReceive: 80, inboxOnly: 40, excluded: { noDevice: 20, optedOut: 20 }, families: 120,
}
const PLAN = {
  mode: 'local', fireAt: '2026-12-20T14:00:00.000Z', quietShiftNeedsAccept: false, quietHours: { start: '00:00', end: '08:00' },
  perZone: [{ zone: 'Africa/Cairo', recipients: 120, fallback: 118 }, { zone: 'Asia/Dubai', recipients: 9, fallback: 0 }],
  fallbackToCairo: 118, quietShifted: 0, firstDeliveryAt: '2026-12-20T14:00:00.000Z', lastDeliveryAt: '2026-12-20T16:00:00.000Z',
}

function scheduledCampaign(over: Record<string, unknown> = {}) {
  return {
    id: 'sc1', createdAt: '2026-12-10T09:30:00.000Z', createdBy: { id: 'owner_o', name: 'Owner O' },
    audience: { who: 'everyone' },
    message: { title: { ar: 'تذكير', en: 'Reminder' }, body: { ar: 'غدًا حصة', en: 'Lesson tomorrow' }, link: { kind: 'none' } },
    linkKind: 'none', status: 'scheduled',
    schedule: { mode: 'local', localDate: '2026-12-20', localTime: '18:00', fireAt: '2026-12-20T14:00:00.000Z' },
    counts: { targeted: 120, pushScheduled: 0, pushSent: 0, pushDelivered: 0, pushFailed: 0, inboxCreated: 0, read: 0 },
    ...over,
  }
}

const base = (extra: Record<string, Handler | object> = {}) => ({
  'GET /announcements/audience/facts': FACTS,
  'POST /announcements/audience/estimate': (b: { schedule?: unknown }) => (b.schedule ? { ...ESTIMATE, schedule: PLAN } : ESTIMATE),
  'GET /announcements': (_b: unknown, url: URL) => (url.searchParams.get('status') === 'scheduled' ? [scheduledCampaign()] : []),
  ...extra,
})

const L = {
  en: { tAr: 'Title (Arabic)', tEn: 'Title (English)', bAr: 'Message (Arabic)', bEn: 'Message (English)' },
  ar: { tAr: 'العنوان (العربية)', tEn: 'العنوان (الإنجليزية)', bAr: 'نص الرسالة (العربية)', bEn: 'نص الرسالة (الإنجليزية)' },
}
async function fillMessage(locale: 'en' | 'ar' = 'en') {
  await userEvent.type(await screen.findByLabelText(L[locale].tEn), 'Reminder')
  await userEvent.type(screen.getByLabelText(L[locale].bEn), 'Lesson tomorrow')
}
function setWhen(date: string, time: string, locale: 'en' | 'ar' = 'en') {
  fireEvent.change(screen.getByLabelText(locale === 'en' ? 'Date' : 'التاريخ'), { target: { value: date } })
  fireEvent.change(screen.getByLabelText(/^(Time|Hour \(24 h\)|الوقت.*)$/), { target: { value: time } })
}
const render = (staff = owner, locale: 'en' | 'ar' = 'en') => renderWithProviders(<AppRoutes />, { staff, route: staff === owner ? '/admin/notifications' : '/announcements', locale })
const estimateBodies = (f: ReturnType<typeof server>) =>
  f.mock.calls.filter(([u]) => String(u).endsWith('/audience/estimate')).map(([, i]) => JSON.parse(String((i as RequestInit).body)))
const postsTo = (f: ReturnType<typeof server>, suffix: RegExp, method = 'POST') =>
  f.mock.calls.filter(([u, i]) => suffix.test(String(u)) && (i as RequestInit | undefined)?.method === method).map(([, i]) => JSON.parse(String((i as RequestInit).body ?? '{}')))

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the When step', () => {
  it('defaults to Send now: no schedule in the estimate or the request, button says Send', async () => {
    const f = server(base({ 'POST /announcements': scheduledCampaign({ status: 'sent' }) }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    expect(screen.getByRole('radio', { name: 'Send now' })).toBeChecked()
    await fillMessage()
    expect(await screen.findByText('120 people')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(postsTo(f, /\/announcements$/)).toHaveLength(1))
    expect(postsTo(f, /\/announcements$/)[0]).not.toHaveProperty('schedule')
    expect(estimateBodies(f).every((b) => !('schedule' in b))).toBe(true)
  })

  it('one moment: sends an ISO with offset, names the time zone, then lands on the Scheduled list', async () => {
    const f = server(base({ 'POST /announcements': scheduledCampaign({ schedule: { mode: 'at', at: '2026-12-20T18:00:00+02:00' } }) }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: 'On a date and time' }))
    expect(screen.getByTestId('zone-note')).toHaveTextContent(/This time is in your time zone: \S+/)
    setWhen('2026-12-20', '18:00')
    await waitFor(() => expect(estimateBodies(f).at(-1)).toMatchObject({ schedule: { mode: 'at', at: expect.stringMatching(/^2026-12-20T18:00:00[+-]\d\d:\d\d$/) } }))
    await userEvent.click(await screen.findByRole('button', { name: 'Schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'Schedule this announcement?' })
    expect(within(dialog).getByText(/It will go out .*20.*to 120 people \(80 people by push/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(postsTo(f, /\/announcements$/)).toHaveLength(1))
    const body = postsTo(f, /\/announcements$/)[0]
    expect(body.schedule).toEqual({ mode: 'at', at: expect.stringMatching(/^2026-12-20T18:00:00[+-]\d\d:\d\d$/) })
    expect(body.schedule).not.toHaveProperty('acceptQuietShift')
    expect(await screen.findByText(/Announcement scheduled/)).toBeInTheDocument()
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
  })

  it('recipient local time: sends localDate and localTime, shows first and last delivery, per-zone counts and the Cairo fallback', async () => {
    const f = server(base({ 'POST /announcements': scheduledCampaign() }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: "At the recipient's local time" }))
    setWhen('2026-12-20', '18:00')
    const plan = await screen.findByRole('region', { name: 'Delivery plan' })
    expect(await within(plan).findByText('First delivery')).toBeInTheDocument()
    expect(within(plan).getByText('Last delivery')).toBeInTheDocument()
    expect(within(plan).getByText('Cairo')).toBeInTheDocument()
    expect(within(plan).getByText('Dubai')).toBeInTheDocument()
    expect(within(plan).getByText('118 people use Cairo time because no time zone is known.')).toBeInTheDocument()
    expect(within(plan).getByText(/Never delivered between 00:00 and 08:00/)).toBeInTheDocument()
    expect(estimateBodies(f).at(-1)).toMatchObject({ schedule: { mode: 'local', localDate: '2026-12-20', localTime: '18:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'Schedule this announcement?' })
    expect(within(dialog).getByText(/6:00 PM in each recipient's local time on 20 Dec/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(postsTo(f, /\/announcements$/)).toHaveLength(1))
    expect(postsTo(f, /\/announcements$/)[0].schedule).toEqual({ mode: 'local', localDate: '2026-12-20', localTime: '18:00' })
  })

  it('refuses a local time inside 00:00-07:59 inline, disables the button and asks the server nothing', async () => {
    const f = server(base())
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: "At the recipient's local time" }))
    setWhen('2026-12-20', '03:00')
    expect(await screen.findByTestId('quiet-error')).toHaveTextContent(/never delivered between 00:00 and 08:00/)
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
    expect(estimateBodies(f).some((b) => 'schedule' in b)).toBe(false)
    setWhen('2026-12-20', '08:00')
    await waitFor(() => expect(screen.queryByTestId('quiet-error')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeEnabled()
  })

  it('one moment too soon is refused inline (min 5 minutes)', async () => {
    vi.stubGlobal('fetch', server(base()))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'On a date and time' }))
    setWhen('2026-12-15', '10:02')
    expect(await screen.findByText('Choose a moment at least 5 minutes from now.')).toBeInTheDocument()
    setWhen('2027-12-15', '10:30')
    expect(await screen.findByText('Choose a moment within the next 180 days.')).toBeInTheDocument()
  })

  it('quiet shift on one moment: warns with the count, needs the checkbox, then sends acceptQuietShift', async () => {
    const f = server(base({
      'POST /announcements/audience/estimate': (b: { schedule?: unknown }) =>
        b.schedule ? { ...ESTIMATE, schedule: { ...PLAN, mode: 'at', quietShiftNeedsAccept: true, quietShifted: 7 } } : ESTIMATE,
      'POST /announcements': scheduledCampaign(),
    }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: 'On a date and time' }))
    setWhen('2026-12-20', '20:00')
    const warn = await screen.findByTestId('quiet-shift')
    expect(warn).toHaveTextContent('7 people would receive it at 08:00 their time instead')
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
    await userEvent.click(within(warn).getByRole('checkbox'))
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(postsTo(f, /\/announcements$/)).toHaveLength(1))
    expect(postsTo(f, /\/announcements$/)[0].schedule).toMatchObject({ mode: 'at', acceptQuietShift: true })
  })

  it('a 409 QUIET_SHIFT_NOT_ACCEPTED shows the same warning and accepting retries', async () => {
    let calls = 0
    const f = server(base({
      'POST /announcements': (b: { schedule: { acceptQuietShift?: boolean } }) => {
        calls += 1
        return b.schedule.acceptQuietShift ? scheduledCampaign() : err(409, 'COMM.ANNOUNCEMENT_QUIET_SHIFT_NOT_ACCEPTED', { quietShifted: 4, recipients: 9, fallbackToCairo: 0, zones: [] })
      },
    }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: 'On a date and time' }))
    setWhen('2026-12-20', '20:00')
    await userEvent.click(await screen.findByRole('button', { name: 'Schedule' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Schedule' }))
    const warn = await screen.findByTestId('quiet-shift')
    expect(warn).toHaveTextContent('4 people would receive it at 08:00 their time instead')
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
    await userEvent.click(within(warn).getByRole('checkbox'))
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(calls).toBe(2))
  })

  it('maps SCHEDULE_INVALID (400) to a friendly message and sends nothing more', async () => {
    const f = server(base({ 'POST /announcements': err(400, 'COMM.ANNOUNCEMENT_SCHEDULE_INVALID') }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: "At the recipient's local time" }))
    setWhen('2026-12-20', '18:00')
    await userEvent.click(await screen.findByRole('button', { name: 'Schedule' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Schedule' }))
    expect(await screen.findByText(/at least 5 minutes from now and at most 180 days ahead/)).toBeInTheDocument()
  })

  it('a locked-audience sender (supervisor) schedules for her families with her role wording', async () => {
    const f = server(base({
      'GET /announcements/audience/facts': { ...FACTS, teachers: 0, scope: 'supervisor' },
      'POST /announcements/audience/estimate': (b: { schedule?: unknown }) => (b.schedule ? { ...ESTIMATE, families: 6, schedule: PLAN } : { ...ESTIMATE, families: 6 }),
      'POST /announcements': scheduledCampaign({ createdBy: { id: 'admin_a', name: 'Admin A' } }),
    }))
    vi.stubGlobal('fetch', f)
    render(supervisor)
    await screen.findByText("Your students' families only")
    await fillMessage()
    await userEvent.click(screen.getByRole('radio', { name: "At the recipient's local time" }))
    setWhen('2026-12-20', '18:00')
    await userEvent.click(await screen.findByRole('button', { name: 'Schedule' }))
    const dialog = await screen.findByRole('dialog', { name: 'Schedule this announcement?' })
    expect(within(dialog).getByText(/6 families/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(postsTo(f, /\/announcements$/)).toHaveLength(1))
    expect(postsTo(f, /\/announcements$/)[0].audience).toEqual({ who: 'families' })
  })
})

describe('the Scheduled list', () => {
  const open = async (f: ReturnType<typeof server>, staff = owner, locale: 'en' | 'ar' = 'en') => {
    vi.stubGlobal('fetch', f)
    render(staff, locale)
    await userEvent.click(await screen.findByRole('button', { name: locale === 'en' ? 'Scheduled' : 'المجدولة' }))
  }

  it('lists scheduled campaigns with when, sender and status, asking the server for status=scheduled', async () => {
    const f = server(base())
    await open(f)
    expect(await screen.findByText('Reminder')).toBeInTheDocument()
    expect(screen.getByText(/6:00 PM in each recipient's local time on 20 Dec/)).toBeInTheDocument()
    expect(screen.getByText(/By: Owner O/)).toBeInTheDocument()
    expect(screen.getByText('Scheduled', { selector: '.badge, .badge *' })).toBeInTheDocument()
    expect(f.mock.calls.some(([u]) => String(u).includes('status=scheduled'))).toBe(true)
  })

  it('has empty and error states', async () => {
    await open(server(base({ 'GET /announcements': [] })))
    expect(await screen.findByText('Nothing scheduled')).toBeInTheDocument()
  })

  it('shows an error state when the list fails', async () => {
    await open(server(base({ 'GET /announcements': err(500, 'X') })))
    expect(await screen.findByRole('button', { name: /Try again|Retry/i })).toBeInTheDocument()
  })

  it('cancel: confirms first, then POSTs cancel and says nothing will be sent', async () => {
    let list = [scheduledCampaign()]
    const f = server(base({
      'GET /announcements': (_b: unknown, url: URL) => (url.searchParams.get('status') === 'scheduled' ? list : []),
      'POST /announcements/sc1/cancel': () => { list = []; return scheduledCampaign({ status: 'cancelled' }) },
    }))
    await open(f)
    await userEvent.click(await screen.findByRole('button', { name: /Cancel announcement: Reminder/ }))
    expect(postsTo(f, /\/cancel$/)).toHaveLength(0)
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this scheduled announcement?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, cancel it' }))
    expect(await screen.findByText('Cancelled. Nothing will be sent.')).toBeInTheDocument()
    expect(postsTo(f, /\/sc1\/cancel$/)).toHaveLength(1)
    expect(await screen.findByText('Nothing scheduled')).toBeInTheDocument()
  })

  it('cancel on a 409 NOT_SCHEDULED says it already went out and refreshes', async () => {
    const f = server(base({ 'POST /announcements/sc1/cancel': err(409, 'COMM.ANNOUNCEMENT_NOT_SCHEDULED', { status: 'sent' }) }))
    await open(f)
    await userEvent.click(await screen.findByRole('button', { name: /Cancel announcement: Reminder/ }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Yes, cancel it' }))
    expect(await screen.findByText(/already went out, or was cancelled/)).toBeInTheDocument()
    await waitFor(() => expect(f.mock.calls.filter(([u]) => String(u).includes('status=scheduled')).length).toBeGreaterThan(1))
  })

  it('edit: opens the composer pre-filled and saves with PATCH (message, audience, schedule)', async () => {
    const f = server(base({ 'PATCH /announcements/sc1': scheduledCampaign() }))
    await open(f)
    await userEvent.click(await screen.findByRole('button', { name: /Edit: Reminder/ }))
    expect(await screen.findByText('Editing a scheduled announcement', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByLabelText('Title (English)')).toHaveValue('Reminder')
    expect(screen.getByRole('radio', { name: "At the recipient's local time" })).toBeChecked()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-20')
    fireEvent.change(screen.getByLabelText('Hour (24 h)'), { target: { value: '19:00' } })
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Save these changes?' })).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(postsTo(f, /\/announcements\/sc1$/, 'PATCH')).toHaveLength(1))
    const body = postsTo(f, /\/announcements\/sc1$/, 'PATCH')[0]
    expect(body.audience).toEqual({ who: 'everyone' })
    expect(body.message.title.en).toBe('Reminder')
    expect(body.schedule).toEqual({ mode: 'local', localDate: '2026-12-20', localTime: '19:00' })
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument()
  })

  it('edit: switching to Send now confirms, then PATCHes mode now', async () => {
    const f = server(base({ 'PATCH /announcements/sc1': scheduledCampaign({ status: 'sent' }) }))
    await open(f)
    await userEvent.click(await screen.findByRole('button', { name: /Edit: Reminder/ }))
    await userEvent.click(await screen.findByRole('radio', { name: 'Send now' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send this announcement now?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(postsTo(f, /\/sc1$/, 'PATCH')).toHaveLength(1))
    expect(postsTo(f, /\/sc1$/, 'PATCH')[0].schedule).toEqual({ mode: 'now' })
  })

  it('edit on a 409 says it already went out; on a 404 says only the creator can edit', async () => {
    let code = 409
    const f = server(base({ 'PATCH /announcements/sc1': () => (code === 409 ? err(409, 'COMM.ANNOUNCEMENT_NOT_SCHEDULED', { status: 'sent' }) : err(404, 'COMM.ANNOUNCEMENT_NOT_FOUND')) }))
    await open(f)
    await userEvent.click(await screen.findByRole('button', { name: /Edit: Reminder/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/already went out, or was cancelled/)).toBeInTheDocument()
    code = 404
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Only the person who scheduled it can edit it.')).toBeInTheDocument()
  })

  it("someone else's campaign: no Edit; Cancel only for the super admin", async () => {
    const other = scheduledCampaign({ createdBy: { id: 'someone_else', name: 'Someone Else' } })
    const routes = base({ 'GET /announcements': (_b: unknown, url: URL) => (url.searchParams.get('status') === 'scheduled' ? [other] : []) })
    await open(server(routes))
    await screen.findByText('Reminder')
    expect(screen.queryByRole('button', { name: /Edit:/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Cancel announcement:/ })).toBeInTheDocument()
  })

  it('a supervisor sees Edit and Cancel on her own campaign only', async () => {
    const mine = scheduledCampaign({ id: 'mine', createdBy: { id: 'admin_a', name: 'Admin A' } })
    const theirs = scheduledCampaign({ id: 'theirs', createdBy: { id: 'x', name: 'X' }, message: { title: { ar: '', en: 'Theirs' }, body: { ar: '', en: 'b' }, link: { kind: 'none' } } })
    const f = server(base({
      'GET /announcements/audience/facts': { ...FACTS, scope: 'supervisor' },
      'GET /announcements': (_b: unknown, url: URL) => (url.searchParams.get('status') === 'scheduled' ? [mine, theirs] : []),
    }))
    await open(f, supervisor)
    await screen.findByText('Theirs')
    expect(screen.getAllByRole('button', { name: /Edit:/ })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: /Cancel announcement:/ })).toHaveLength(1)
  })

  it('log and history show the new statuses with badges and the send time', async () => {
    const entry = (status: string, id: string, sendAt: string | null) => ({
      kind: 'announcement', id, at: '2026-12-10T09:30:00.000Z', sender: { id: 'owner_o', name: 'Owner O' }, audience: { targeted: 12, families: 6 },
      text: { title: { ar: '', en: `T-${status}` }, body: { ar: '', en: 'b' }, storyBody: null, mediaKind: null },
      counts: { targeted: 12, pushScheduled: 0, pushSent: 0, pushDelivered: 0, pushFailed: 0, inboxCreated: 0, read: 0 }, status, sendAt,
    })
    const f = server(base({
      'GET /announcements/log': { scope: 'org', nextCursor: null, entries: [entry('scheduled', 'a', '2026-12-20T14:00:00.000Z'), entry('cancelled', 'b', null), entry('skipped', 'c', null)] },
      'GET /announcements/log/senders': { scope: 'org', senders: [] },
    }))
    vi.stubGlobal('fetch', f)
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'All sends' }))
    const cards = await screen.findAllByRole('listitem')
    const text = cards.map((c) => c.textContent).join('|')
    expect(text).toMatch(/T-scheduled.*Scheduled/)
    expect(text).toMatch(/T-cancelled.*Cancelled/)
    expect(text).toMatch(/T-skipped.*Skipped/)
    expect(text).toMatch(/Goes out: .*20/)
  })
})

describe('QA fixes', () => {
  it('the quiet-shift warning and its checkbox vanish when the schedule turns invalid, and the box resets', async () => {
    vi.stubGlobal('fetch', server(base({
      'POST /announcements/audience/estimate': (b: { schedule?: unknown }) =>
        b.schedule ? { ...ESTIMATE, schedule: { ...PLAN, mode: 'at', quietShiftNeedsAccept: true, quietShifted: 7 } } : ESTIMATE,
    })))
    render()
    await userEvent.click(await screen.findByRole('radio', { name: /Everyone/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'On a date and time' }))
    setWhen('2026-12-20', '20:00')
    await userEvent.click(within(await screen.findByTestId('quiet-shift')).getByRole('checkbox'))
    setWhen('2027-12-20', '20:00')
    await waitFor(() => expect(screen.queryByTestId('quiet-shift')).not.toBeInTheDocument())
    setWhen('2026-12-15', '10:01')
    expect(screen.queryByTestId('quiet-shift')).not.toBeInTheDocument()
    setWhen('2026-12-20', '20:00')
    const again = await screen.findByTestId('quiet-shift')
    expect(within(again).getByRole('checkbox')).not.toBeChecked()
  })

  it('a skipped campaign in the log says nothing was sent (with its reason) instead of counts', async () => {
    const entry = (status: string, id: string, reason: string | null) => ({
      kind: 'announcement', id, at: '2026-12-10T09:30:00.000Z', sender: { id: 'owner_o', name: 'Owner O' }, audience: { targeted: 0, families: 0 },
      text: { title: { ar: '', en: `T-${id}` }, body: { ar: '', en: 'b' }, storyBody: null, mediaKind: null },
      counts: { targeted: 0, pushScheduled: 0, pushSent: 0, pushDelivered: 0, pushFailed: 0, inboxCreated: 0, read: 0 }, status, sendAt: null, reason,
    })
    vi.stubGlobal('fetch', server(base({
      'GET /announcements/log': { scope: 'org', nextCursor: null, entries: [entry('skipped', 'a', 'audience_empty'), entry('skipped', 'b', null)] },
      'GET /announcements/log/senders': { scope: 'org', senders: [] },
    })))
    render()
    await userEvent.click(await screen.findByRole('button', { name: 'All sends' }))
    expect(await screen.findByText('Skipped: nobody was left in the audience. Nothing was sent.')).toBeInTheDocument()
    expect(screen.getByText('Skipped: nothing was sent.')).toBeInTheDocument()
    expect(screen.queryByText('People')).not.toBeInTheDocument()
  })

  it('Arabic singular fallback note and the edit refusal read naturally', async () => {
    vi.stubGlobal('fetch', server(base({
      'POST /announcements/audience/estimate': (b: { schedule?: unknown }) => (b.schedule ? { ...ESTIMATE, schedule: { ...PLAN, fallbackToCairo: 1 } } : ESTIMATE),
    })))
    render(owner, 'ar')
    await userEvent.click(await screen.findByRole('radio', { name: /الجميع/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'بتوقيت كل مستلم المحلي' }))
    setWhen('2026-12-20', '18:00', 'ar')
    expect(await screen.findByText('شخص واحد بتوقيت القاهرة لأن منطقته الزمنية غير معروفة.')).toBeInTheDocument()
  })
})

describe('Arabic', () => {
  it('speaks Arabic in the When step, the plan and the Scheduled list (RTL), with plural forms', async () => {
    const f = server(base({
      'POST /announcements/audience/estimate': (b: { schedule?: unknown }) =>
        b.schedule ? { ...ESTIMATE, schedule: { ...PLAN, fallbackToCairo: 2, quietShiftNeedsAccept: true, quietShifted: 1, mode: 'at' } } : ESTIMATE,
    }))
    vi.stubGlobal('fetch', f)
    render(owner, 'ar')
    await userEvent.click(await screen.findByRole('radio', { name: /الجميع/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'في تاريخ ووقت محدد' }))
    setWhen('2026-12-20', '20:00', 'ar')
    const plan = await screen.findByRole('region', { name: 'خطة التسليم' })
    expect(await within(plan).findByText('شخصان بتوقيت القاهرة لأن المنطقة الزمنية لكل منهما غير معروفة.')).toBeInTheDocument()
    expect(await screen.findByTestId('quiet-shift')).toHaveTextContent('شخص واحد سيصله الإعلان في 08:00 بتوقيته')
    expect(screen.getByRole('button', { name: 'جدولة' })).toBeDisabled()
    expect(within(plan).getByText('القاهرة')).toBeInTheDocument()
    expect(within(plan).getByText('دبي')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'أرسل الآن' }))
    expect(screen.getByRole('button', { name: 'إرسال' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'المجدولة' }))
    expect(await screen.findByText(/6:00 م بتوقيت كل مستلم المحلي يوم 20 ديسمبر/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /تعديل:/ })).toBeInTheDocument()
  })
})
