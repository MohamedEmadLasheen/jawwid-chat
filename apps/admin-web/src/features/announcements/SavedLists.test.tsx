import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'

/** Phase 2 of the Announcements page: saved audiences, templates, the teachers pay-type filter and the recipients list. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const supervisor = makeStaff({ id: 'admin_a', name: 'Admin A', role: 'admin' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any, url: URL) => unknown
type Route = Handler | object
function server(routes: Record<string, Route>) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    const path = url.pathname.replace(/^.*\/api\/v1/, '')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    if (key in routes) {
      const r = routes[key]!
      const out = typeof r === 'function' ? (r as Handler)(init?.body ? JSON.parse(String(init.body)) : undefined, url) : r
      if (out && typeof out === 'object' && '__status' in out) { const o = out as unknown as { body: unknown; __status: number }; return json(o.body, o.__status) }
      return json(out)
    }
    return json({ error: { code: 'NOT_FOUND', message: `no route ${key}` } }, 404)
  })
}
const fail = (status: number, code: string) => ({ __status: status, body: { error: { code, message: code } } })

const FACTS = {
  scope: 'org', families: 4, contacts: 5, teachers: 7, countries: [], plans: [], children: [],
  unknownCountry: 0, unknownPlan: 0, noChildren: 0,
  payTypes: { shift: 3, hourly: 2, unknown: 2 },
}
const SUP_FACTS = { ...FACTS, scope: 'supervisor', teachers: 0, payTypes: undefined }
const ESTIMATE = {
  matched: 5, reachable: 4, optedIn: 4, willReceive: 4, inboxOnly: 1,
  excluded: { noDevice: 1, optedOut: 0 }, families: 0,
}
const who = (n: string) => ({ id: `u${n}`, name: n })
const seg = (over: Record<string, unknown> = {}) => ({
  id: 's1', name: 'UAE six months', audience: { who: 'families', planMonths: [6], countries: ['AE'] },
  scope: 'org', createdBy: who('Owner O'), createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...over,
})
const tpl = (over: Record<string, unknown> = {}) => ({
  id: 't1', name: 'Eid greeting',
  message: { title: { ar: 'عيد مبارك', en: 'Eid Mubarak' }, body: { ar: 'كل عام وأنتم بخير', en: 'Happy Eid' }, link: { kind: 'open_stories' } },
  linkKind: 'open_stories', scope: 'org', createdBy: who('Owner O'), createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...over,
})

const base = (extra: Record<string, Route> = {}) => ({
  'GET /announcements/audience/facts': FACTS,
  'POST /announcements/audience/estimate': ESTIMATE,
  'GET /announcements/segments': [],
  'GET /announcements/templates': [],
  'GET /announcements/log/senders': { scope: 'own', senders: [] },
  'GET /announcements/log': { scope: 'own', nextCursor: null, entries: [] },
  ...extra,
})

function render(locale: 'en' | 'ar' = 'en', staff = superAdmin) {
  return renderWithProviders(<AppRoutes />, { staff, route: '/admin/notifications', locale })
}
const L = {
  en: { everyone: /Everyone/, teachers: /Teachers/, families: /Parents & students/, tEn: 'Title (English)', tAr: 'Title (Arabic)', bEn: 'Message (English)', bAr: 'Message (Arabic)', saved: 'Saved audiences', tpls: 'Templates', saveAud: 'Save this audience', saveTpl: 'Save as template', save: 'Save' },
  ar: { everyone: /الجميع/, teachers: /المعلمون/, families: /أولياء الأمور والطلاب/, tEn: 'العنوان (الإنجليزية)', tAr: 'العنوان (العربية)', bEn: 'نص الرسالة (الإنجليزية)', bAr: 'نص الرسالة (العربية)', saved: 'الجماهير المحفوظة', tpls: 'القوالب', saveAud: 'احفظ هذا الجمهور', saveTpl: 'احفظ كقالب', save: 'حفظ' },
}

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

for (const locale of ['en', 'ar'] as const) {
  const T = L[locale]
  describe(`saved audiences (${locale})`, () => {
    it('saves the current audience under a name, and lists it', async () => {
      const saved: unknown[] = []
      vi.stubGlobal('fetch', server(base({ 'POST /announcements/segments': (b) => { saved.push(b); return seg() } })))
      render(locale)
      await userEvent.click(await screen.findByRole('radio', { name: T.everyone }))
      await userEvent.click(screen.getByRole('button', { name: T.saveAud }))
      const dlg = await screen.findByRole('dialog')
      await userEvent.type(within(dlg).getByRole('textbox'), '  Everyone   now ')
      await userEvent.click(within(dlg).getByRole('button', { name: T.save }))
      await waitFor(() => expect(saved).toEqual([{ name: 'Everyone now', audience: { who: 'everyone' } }]))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })

    it('needs a name, and says why a duplicate or a full list was refused', async () => {
      const routes = base({ 'POST /announcements/segments': fail(409, 'ANNOUNCEMENT_SAVED_DUPLICATE') })
      vi.stubGlobal('fetch', server(routes))
      render(locale)
      await userEvent.click(await screen.findByRole('radio', { name: T.everyone }))
      await userEvent.click(screen.getByRole('button', { name: T.saveAud }))
      const dlg = await screen.findByRole('dialog')
      await userEvent.click(within(dlg).getByRole('button', { name: T.save }))
      expect(dlg.querySelector('.field__error')).not.toBeNull()
      await userEvent.type(within(dlg).getByRole('textbox'), 'Dup')
      await userEvent.click(within(dlg).getByRole('button', { name: T.save }))
      const err = await within(dlg).findByRole('alert')
      expect(err).toHaveTextContent(locale === 'en' ? /already have one/ : /بهذا الاسم/)
      expect(getComputedStyle(err).display).toBe('block')
      vi.stubGlobal('fetch', server({ ...routes, 'POST /announcements/segments': fail(409, 'ANNOUNCEMENT_SAVED_LIMIT') }))
      await userEvent.click(within(dlg).getByRole('button', { name: T.save }))
      expect(await within(dlg).findByRole('alert')).toHaveTextContent(locale === 'en' ? /full \(50\)/ : /ممتلئة/)
    })

    it('one tap loads the audience into the builder and the count is recalculated', async () => {
      const estimates: Array<{ audience: unknown }> = []
      vi.stubGlobal('fetch', server(base({
        'GET /announcements/segments': [seg(), seg({ id: 's2', name: 'Mine', scope: 'own' })],
        'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return ESTIMATE },
      })))
      render(locale)
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(T.saved) }))
      expect(await screen.findByText(locale === 'en' ? 'Shared' : 'مشترك')).toBeInTheDocument()
      expect(screen.getByText(locale === 'en' ? 'Mine' : 'خاص بي', { selector: '.ann-saved__badge' })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: /^UAE six months/ }))
      await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'families', planMonths: [6], countries: ['AE'] } }))
      expect(await screen.findByRole('radio', { name: T.families })).toBeChecked()
    })

    it('has an empty state', async () => {
      vi.stubGlobal('fetch', server(base()))
      render(locale)
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(T.saved) }))
      expect(await screen.findByText(locale === 'en' ? /No saved audiences yet/ : /لا جماهير محفوظة/)).toBeInTheDocument()
    })

    it('renames, and deletes only after a confirmation', async () => {
      const calls: string[] = []
      vi.stubGlobal('fetch', server(base({
        'GET /announcements/segments': [seg()],
        'PATCH /announcements/segments/s1': (b) => { calls.push(`patch ${JSON.stringify(b)}`); return seg({ name: b.name }) },
        'DELETE /announcements/segments/s1': () => { calls.push('delete'); return { deleted: true } },
      })))
      render(locale)
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(T.saved) }))
      await userEvent.click(await screen.findByRole('button', { name: new RegExp((locale === 'en' ? 'Rename' : 'إعادة التسمية') + ': UAE') }))
      const r = await screen.findByRole('dialog')
      const input = within(r).getByRole('textbox')
      await userEvent.clear(input)
      await userEvent.type(input, 'Renamed')
      await userEvent.click(within(r).getByRole('button', { name: T.save }))
      await waitFor(() => expect(calls).toEqual(['patch {"name":"Renamed"}']))
      await userEvent.click(await screen.findByRole('button', { name: new RegExp((locale === 'en' ? 'Delete' : 'حذف') + ': UAE') }))
      expect(calls).toHaveLength(1)
      const d = await screen.findByRole('dialog')
      await userEvent.click(within(d).getByRole('button', { name: locale === 'en' ? 'Delete' : 'حذف' }))
      await waitFor(() => expect(calls.at(-1)).toBe('delete'))
    })
  })

  describe(`templates (${locale})`, () => {
    it('saves one language only, with the link kind', async () => {
      const saved: Array<{ name: string; message: unknown }> = []
      vi.stubGlobal('fetch', server(base({ 'POST /announcements/templates': (b) => { saved.push(b); return tpl() } })))
      render(locale)
      await userEvent.type(await screen.findByLabelText(T.tEn), 'Hello')
      await userEvent.type(screen.getByLabelText(T.bEn), 'World')
      await userEvent.click(screen.getByRole('button', { name: T.saveTpl }))
      const dlg = await screen.findByRole('dialog')
      await userEvent.type(within(dlg).getByRole('textbox'), 'Hello tpl')
      await userEvent.click(within(dlg).getByRole('button', { name: T.save }))
      await waitFor(() => expect(saved).toEqual([{ name: 'Hello tpl', message: { title: { en: 'Hello' }, body: { en: 'World' }, link: { kind: 'none' } } }]))
    })

    it('refuses to save an incomplete message (nothing is sent to the server)', async () => {
      const f = server(base())
      vi.stubGlobal('fetch', f)
      render(locale)
      await userEvent.type(await screen.findByLabelText(T.tEn), 'Title only')
      await userEvent.click(screen.getByRole('button', { name: T.saveTpl }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(f.mock.calls.some(([, i]) => (i as RequestInit | undefined)?.method === 'POST' && String(f.mock.calls)?.includes('/templates'))).toBe(false)
    })

    it('loads a template into the composer (both languages), then one-language template empties the other', async () => {
      vi.stubGlobal('fetch', server(base({
        'GET /announcements/templates': [tpl(), tpl({ id: 't2', name: 'English only', message: { title: { ar: '', en: 'Only EN' }, body: { ar: '', en: 'Body EN' }, link: { kind: 'none' } }, linkKind: 'none' })],
      })))
      render(locale)
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(T.tpls) }))
      await userEvent.click(await screen.findByRole('button', { name: /^Eid greeting/ }))
      expect(screen.getByLabelText(T.tEn)).toHaveValue('Eid Mubarak')
      expect(screen.getByLabelText(T.tAr)).toHaveValue('عيد مبارك')
      expect(screen.getByLabelText(T.bAr)).toHaveValue('كل عام وأنتم بخير')
      await userEvent.click(screen.getByRole('button', { name: /^English only/ }))
      expect(screen.getByLabelText(T.tEn)).toHaveValue('Only EN')
      expect(screen.getByLabelText(T.tAr)).toHaveValue('')
      expect(screen.getByLabelText(T.bAr)).toHaveValue('')
      // One language written: no "fill the other language" error.
      expect(document.querySelector('.ann-lang .field__error')).toBeNull()
    })

    it('has an empty state and deletes after a confirmation', async () => {
      const calls: string[] = []
      vi.stubGlobal('fetch', server(base({
        'GET /announcements/templates': [tpl()],
        'DELETE /announcements/templates/t1': () => { calls.push('delete'); return { deleted: true } },
      })))
      render(locale)
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(T.tpls) }))
      await userEvent.click(await screen.findByRole('button', { name: new RegExp((locale === 'en' ? 'Delete' : 'حذف') + ': Eid') }))
      expect(calls).toEqual([])
      const d = await screen.findByRole('dialog')
      await userEvent.click(within(d).getByRole('button', { name: locale === 'en' ? 'Delete' : 'حذف' }))
      await waitFor(() => expect(calls).toEqual(['delete']))
    })
  })
}

describe('templates empty state', () => {
  it('says so when there are none', async () => {
    vi.stubGlobal('fetch', server(base()))
    render('en')
    await userEvent.click(await screen.findByRole('button', { name: /Templates/ }))
    expect(await screen.findByText(/No templates yet/)).toBeInTheDocument()
  })
})

describe('teachers pay type (super admin)', () => {
  const payRoutes = (extra: Record<string, Route> = {}) => base({ ...extra })

  it('offers All / Shift / Hourly with counts, sends payType, and explains the teachers left out', async () => {
    const estimates: Array<{ audience: unknown }> = []
    vi.stubGlobal('fetch', server(payRoutes({
      'POST /announcements/audience/estimate': (b: { audience: { payType?: string } }) => {
        estimates.push(b)
        return { ...ESTIMATE, excluded: { noDevice: 0, optedOut: 0, ...(b.audience.payType ? { unknownPayType: 2 } : {}) } }
      },
    })))
    render('en')
    expect(screen.queryByTestId('pay-type-control')).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    const group = await screen.findByRole('group', { name: 'Pay type' })
    expect(within(group).getByRole('button', { name: /Shift/ })).toHaveTextContent('3')
    expect(within(group).getByRole('button', { name: /Hourly/ })).toHaveTextContent('2')
    expect(screen.getByText(/read only to pick the audience, and each read is logged/)).toBeInTheDocument()
    await userEvent.click(within(group).getByRole('button', { name: /Shift/ }))
    await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'teachers', payType: 'shift' } }))
    expect(await screen.findByText('2 teachers with no pay type on file are left out.')).toBeInTheDocument()
    await userEvent.click(within(group).getByRole('button', { name: /All/ }))
    await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'teachers' } }))
    await waitFor(() => expect(screen.queryByTestId('unknown-pay-type')).not.toBeInTheDocument())
  })

  it('uses the singular verb for one teacher left out', async () => {
    vi.stubGlobal('fetch', server(payRoutes({
      'POST /announcements/audience/estimate': { ...ESTIMATE, excluded: { noDevice: 0, optedOut: 0, unknownPayType: 1 } },
    })))
    render('en')
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    await userEvent.click(within(await screen.findByRole('group', { name: 'Pay type' })).getByRole('button', { name: /Hourly/ }))
    expect(await screen.findByText('1 teacher with no pay type on file is left out.')).toBeInTheDocument()
  })

  it('says the unknown-pay-type note in Arabic with an Arabic plural', async () => {
    vi.stubGlobal('fetch', server(payRoutes({
      'POST /announcements/audience/estimate': { ...ESTIMATE, excluded: { noDevice: 0, optedOut: 0, unknownPayType: 2 } },
    })))
    render('ar')
    await userEvent.click(await screen.findByRole('radio', { name: /المعلمون/ }))
    await userEvent.click(within(await screen.findByRole('group', { name: 'نوع الأجر' })).getByRole('button', { name: /بالساعة/ }))
    expect(await screen.findByText('استُبعد معلمان بلا نوع أجر مسجّل.')).toBeInTheDocument()
  })

  it('pages the recipients list with names and type only, never pay data', async () => {
    const bodies: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', server(payRoutes({
      'POST /announcements/audience/recipients': (b: Record<string, unknown>) => {
        bodies.push(b)
        return b.cursor
          ? { total: 3, nextCursor: null, entries: [{ id: 'c', name: 'Carol Teacher', kind: 'teacher', salaryType: 'hourly' }] }
          : { total: 3, nextCursor: 'cur1', entries: [
              { id: 'a', name: 'Alice Teacher', kind: 'teacher', payType: 'shift', monthlyRate: 99999, hourlyRate: 77777 },
              { id: 'b', name: 'Bob Teacher', kind: 'teacher', salary: 88888 },
            ] }
      },
    })))
    render('en')
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'View recipients' }))
    const dlg = await screen.findByRole('dialog')
    expect(await within(dlg).findByText('Alice Teacher')).toBeInTheDocument()
    expect(within(dlg).getByText('Bob Teacher')).toBeInTheDocument()
    expect(bodies[0]).toMatchObject({ audience: { who: 'teachers' }, limit: 50 })
    await userEvent.click(within(dlg).getByRole('button', { name: 'Load more' }))
    expect(await within(dlg).findByText('Carol Teacher')).toBeInTheDocument()
    expect(bodies[1]).toMatchObject({ cursor: 'cur1' })
    expect(within(dlg).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
    const text = dlg.textContent ?? ''
    for (const leak of ['99999', '77777', '88888', 'shift', 'hourly', 'Shift', 'Hourly']) expect(text).not.toContain(leak)
  })

  it('has empty and error states for the recipients list', async () => {
    vi.stubGlobal('fetch', server(payRoutes({ 'POST /announcements/audience/recipients': { total: 0, nextCursor: null, entries: [] } })))
    const first = render('en')
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'View recipients' }))
    expect(await screen.findByText('Nobody matches this audience.', { selector: 'p.field__hint' })).toBeInTheDocument()
    first.unmount()
    vi.stubGlobal('fetch', server(payRoutes({ 'POST /announcements/audience/recipients': fail(500, 'BOOM') })))
    render('en')
    await userEvent.click(await screen.findByRole('radio', { name: /Teachers/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'View recipients' }))
    expect(await screen.findByText('The list could not be loaded.')).toBeInTheDocument()
  })

  it('a saved teachers audience keeps its pay type', async () => {
    const estimates: Array<{ audience: unknown }> = []
    vi.stubGlobal('fetch', server(payRoutes({
      'GET /announcements/segments': [seg({ id: 's9', name: 'Shift teachers', audience: { who: 'teachers', payType: 'shift' } })],
      'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return ESTIMATE },
    })))
    render('en')
    await userEvent.click(await screen.findByRole('button', { name: /Saved audiences/ }))
    await userEvent.click(await screen.findByRole('button', { name: /^Shift teachers/ }))
    await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'teachers', payType: 'shift' } }))
    expect(within(await screen.findByRole('group', { name: 'Pay type' })).getByRole('button', { name: /Shift/ })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('supervisor mode', () => {
  const supRoutes = () => base({
    'GET /announcements/audience/facts': SUP_FACTS,
    'GET /announcements/segments': [seg({ scope: 'own' })],
    'GET /announcements/templates': [tpl({ scope: 'own' })],
  })

  it('never sees the teacher controls, but saves and loads her private audiences and templates', async () => {
    const estimates: Array<{ audience: unknown }> = []
    const saved: unknown[] = []
    vi.stubGlobal('fetch', server({
      ...supRoutes(),
      'POST /announcements/audience/estimate': (b: { audience: unknown }) => { estimates.push(b); return ESTIMATE },
      'POST /announcements/segments': (b) => { saved.push(b); return seg({ scope: 'own' }) },
    }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/announcements', locale: 'en' })
    await screen.findByText("Your students' families only")
    expect(screen.queryByRole('radio', { name: /Teachers/ })).not.toBeInTheDocument()
    expect(screen.queryByTestId('pay-type-control')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View recipients' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save this audience' }))
    const dlg = await screen.findByRole('dialog')
    await userEvent.type(within(dlg).getByRole('textbox'), 'Mine')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saved).toEqual([{ name: 'Mine', audience: { who: 'families' } }]))
    await userEvent.click(screen.getByRole('button', { name: /Saved audiences/ }))
    expect(await screen.findByText('Mine', { selector: '.ann-saved__badge' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^UAE six months/ }))
    await waitFor(() => expect(estimates.at(-1)).toEqual({ audience: { who: 'families', planMonths: [6], countries: ['AE'] } }))
    await userEvent.click(screen.getByRole('button', { name: /^Templates/ }))
    await userEvent.click(await screen.findByRole('button', { name: /^Eid greeting/ }))
    expect(screen.getByLabelText('Title (English)')).toHaveValue('Eid Mubarak')
  })

  it('shows the scope refusal in words when the server rejects a save', async () => {
    vi.stubGlobal('fetch', server({ ...supRoutes(), 'POST /announcements/segments': fail(403, 'ANNOUNCEMENT_SCOPE_FORBIDDEN') }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/announcements', locale: 'en' })
    await userEvent.click(await screen.findByRole('button', { name: 'Save this audience' }))
    const dlg = await screen.findByRole('dialog')
    await userEvent.type(within(dlg).getByRole('textbox'), 'X')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Save' }))
    expect(await within(dlg).findByRole('alert')).toHaveTextContent(/students' families/)
  })
})
