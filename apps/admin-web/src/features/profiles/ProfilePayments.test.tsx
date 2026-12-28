import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { Invoice, Payment, PaymentRequest, Receipt } from '@/features/payments/api'
import type { FamilyBilling, ParentProfile, TimelineInstalment } from './api'
import { chooseOption } from '@/test/select'

/**
 * PD-27 on the Parent Profile, through the real routes and the real API
 * client, with `fetch` answered at the network boundary (docs/admin/
 * pd027-payments.md is the contract). These prove the page's side: every
 * money control sends exactly the documented route and body, the link is
 * shown with Copy and a wa.me link (the server sends nothing), and every
 * action the server would refuse -- `canRecord`, `canVerify`, a card payment's
 * Void -- is not offered. Who may do what is proven server-side.
 */

// Long multi-step dialogs: give a loaded machine room (this file only; vitest isolates files).
vi.setConfig({ testTimeout: 20_000 })
configure({ asyncUtilTimeout: 4_000 })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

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

const PERSON = { id: 's-1', name: 'Supervisor One' }

const profile: ParentProfile = {
  id: 'p-1',
  name: 'Parent Alpha',
  relationship: 'parent',
  isActive: true,
  avatarUrl: null,
  family: { id: 'f-1', name: 'Family Alpha' },
  contact: { phone: null, email: null, countryCode: null, subdivisionCode: null, location: null, locationSource: null, locationUpdatedAt: null, region: null },
  suggestedCountryCode: null, suggestedCallingCode: null, timeZone: { app: null, estimate: null, mismatch: false },
  adminNote: null,
  childrenCount: 2,
  children: [
    { id: 'k-1', name: 'Child One', avatarUrl: null },
    { id: 'k-2', name: 'Child Two', avatarUrl: null },
  ],
  updatedAt: null,
  access: { canEdit: true },
}

function instalment(over: Partial<TimelineInstalment> = {}): TimelineInstalment {
  return {
    id: 'i-1',
    planId: null,
    label: 'Autumn term',
    child: null,
    amountMinor: 100000,
    currency: 'AED',
    dueDate: '2026-10-01',
    status: 'overdue',
    days: 20,
    createdAt: '2026-09-01T08:00:00.000Z',
    createdBy: PERSON,
    payment: null,
    void: null,
    paidMinor: 0,
    remainingMinor: 100000,
    partial: false,
    requestId: null,
    ...over,
  }
}

function request(over: Partial<PaymentRequest> = {}): PaymentRequest {
  return {
    id: 'r-1',
    purpose: 'subscription',
    label: '3-month subscription',
    status: 'open',
    amountMinor: 120000,
    paidMinor: 0,
    remainingMinor: 120000,
    currency: 'AED',
    child: { id: 'k-1', name: 'Child One' },
    instalmentId: null,
    planMonths: 3,
    periodStart: '2026-11-01',
    periodEnd: '2027-01-31',
    expiresAt: '2026-11-05T08:00:00.000Z',
    createdAt: '2026-10-22T08:00:00.000Z',
    link: 'https://api.example.test/api/v1/pay/tok_r1',
    createdBy: PERSON,
    cancelled: null,
    trialId: null,
    ...over,
  }
}

function payment(over: Partial<Payment> = {}): Payment {
  return {
    id: 'pay-1',
    method: 'cash',
    amountMinor: 50000,
    refundedMinor: 0,
    currency: 'AED',
    paidOn: '2026-10-20',
    recordedAt: '2026-10-20T09:00:00.000Z',
    requestId: null,
    instalmentId: null,
    child: null,
    reference: 'RB-12',
    invoice: { id: 'inv-1', number: 'JW-2026-000001' },
    recordedBy: PERSON,
    voided: null,
    refunds: [],
    ...over,
  }
}

const invoice: Invoice = {
  id: 'inv-1',
  number: 'JW-2026-000001',
  issuedAt: '2026-10-20T09:00:00.000Z',
  status: 'paid',
  amountMinor: 50000,
  refundedMinor: 0,
  currency: 'AED',
  method: 'cash',
  paidOn: '2026-10-20',
  label: 'Cash at the office',
  child: null,
  planMonths: null,
  periodStart: null,
  periodEnd: null,
}

const receipt: Receipt = {
  id: 'rc-1',
  status: 'pending',
  requestId: 'r-1',
  label: '3-month subscription',
  amountMinor: 120000,
  currency: 'AED',
  transferredOn: '2026-10-21',
  note: 'Sent from my account',
  uploadedAt: '2026-10-21T12:00:00.000Z',
  fileUrl: 'https://api.example.test/api/v1/media/payment-receipts/rc-1?sig=x',
  mimeType: 'image/png',
  rejectReason: null,
  paymentId: null,
  family: { id: 'f-1', name: 'Family Alpha' },
  uploadedBy: { id: 'p-1', name: 'Parent Alpha' },
  reviewedBy: null,
  reviewedAt: null,
}

function billing(over: Partial<FamilyBilling> = {}): FamilyBilling {
  return {
    familyId: 'f-1',
    today: '2026-10-22',
    paymentMethod: 'bank_transfer',
    currency: 'AED',
    planMonths: 3,
    settingsVersion: 'sv-1',
    instalments: [instalment()],
    totals: [{ currency: 'AED', paidMinor: 50000, outstandingMinor: 100000, overdueMinor: 100000 }],
    canRecord: true,
    requests: [request()],
    payments: [payment()],
    invoices: [invoice],
    receipts: [receipt],
    canVerify: false,
    cardAvailable: true,
    ...over,
  }
}

const supervisor = makeStaff({ id: 's-1', name: 'Supervisor One', role: 'admin' })

function serve(b: FamilyBilling) {
  on('GET', /\/parent-profiles\/p-1$/, () => json(profile))
  on('GET', /\/families\/f-1\/billing$/, () => json(b))
}

let writeText: ReturnType<typeof vi.fn>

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
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/instalments\/access$/, () => json({ billingReader: true, canAssignBillingSupervisor: false, canVerifyPayments: false }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  tokenStore.clear()
})

describe('PD-27 on the Parent Profile', () => {
  it('shows the requests, payments, invoices and receipts the server sends', async () => {
    serve(
      billing({
        instalments: [instalment({ partial: true, paidMinor: 40000, remainingMinor: 60000 })],
        payments: [payment(), payment({ id: 'pay-2', method: 'card', recordedBy: null, reference: null, invoice: { id: 'inv-2', number: 'JW-2026-000002' } })],
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })

    const requests = await screen.findByRole('region', { name: 'Payment requests' })
    // The family's ledgers are the Money tab; the link's hash opens it.
    expect(screen.getByRole('tab', { name: 'Money' })).toHaveAttribute('aria-selected', 'true')
    const r = within(requests).getAllByRole('listitem')[0]!
    expect(within(r).getByText('Open')).toBeInTheDocument()
    expect(within(r).getByText('3-month subscription')).toBeInTheDocument()
    expect(within(r).getByText(/^Amount .*1,200\.00, paid .*0\.00, remaining .*1,200\.00$/)).toBeInTheDocument()
    // PD-30 (3): the package reads "3 months" (and "— N lessons" when the request buys lessons).
    expect(within(r).getByText('3 months')).toBeInTheDocument()
    // One stated action on the row (Copy link); sending and cancelling are in its "⋯" menu.
    await userEvent.click(within(r).getByRole('button', { name: 'More actions: 3-month subscription' }))
    expect(within(r).getByRole('menuitem', { name: 'Send on WhatsApp' })).toBeInTheDocument()
    expect(within(r).getByRole('menuitem', { name: 'Cancel the request: 3-month subscription' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    const received = screen.getByRole('region', { name: 'Payments received' })
    const [cash, card] = within(received).getAllByRole('listitem')
    expect(within(cash!).getByText('Cash')).toBeInTheDocument()
    expect(within(cash!).getByText('recorded by Supervisor One')).toBeInTheDocument()
    expect(within(cash!).getByText('Invoice JW-2026-000001')).toBeInTheDocument()
    expect(within(card!).getByText('confirmed by Stripe')).toBeInTheDocument()
    // A recorder voids (never a card payment); only a verifier refunds. Void waits in the row's "⋯".
    await userEvent.click(within(cash!).getByRole('button', { name: /^More actions: the payment of/ }))
    expect(within(cash!).getByRole('menuitem', { name: 'Void' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(within(card!).queryByRole('button', { name: /^More actions: the payment of/ })).not.toBeInTheDocument()
    expect(within(received).queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument()

    const invoices = screen.getByRole('region', { name: 'Invoices' })
    expect(within(invoices).getByText('JW-2026-000001')).toHaveAttribute('dir', 'ltr')
    expect(within(invoices).getByRole('button', { name: 'Download invoice JW-2026-000001' })).toBeInTheDocument()

    const receipts = screen.getByRole('region', { name: 'Bank-transfer receipts' })
    expect(within(receipts).getByText('Pending verification')).toBeInTheDocument()
    expect(within(receipts).getByRole('img', { name: 'Receipt for 3-month subscription' })).toHaveAttribute('src', receipt.fileUrl)
    // A recorder decides receipts: pointed at the Payments area.
    expect(within(receipts).getByRole('link', { name: 'Review in Payments' })).toHaveAttribute('href', '/payments')

    const timeline = screen.getByRole('region', { name: 'Payment timeline' })
    expect(within(timeline).getByText('Partially paid')).toBeInTheDocument()
    expect(within(timeline).getByText(/^paid .*400\.00 · remaining .*600\.00$/)).toBeInTheDocument()
  })

  it('Overview lists what waits now: the late instalment, the open request and the receipt nobody has checked', async () => {
    serve(billing())
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1' })
    const waiting = await screen.findByRole('region', { name: 'Needs attention now' })
    const [late, open, pending] = await within(waiting).findAllByRole('listitem')
    expect(within(late!).getByText('Autumn term')).toBeInTheDocument()
    expect(within(late!).getByText('20 days late')).toBeInTheDocument()
    expect(within(late!).getByText('1,000.00')).toHaveAttribute('dir', 'ltr')
    expect(within(open!).getByText('3-month subscription')).toBeInTheDocument()
    expect(within(open!).getByText('Open request')).toBeInTheDocument()
    expect(within(pending!).getByText('Pending verification')).toBeInTheDocument()
    // Each leads to where it is handled: the requests and the receipts are on Money.
    expect(within(open!).getByRole('link', { name: 'View' })).toHaveAttribute('href', '/parents/p-1#requests')
    await userEvent.click(within(pending!).getByRole('link', { name: 'View' }))
    expect(screen.getByRole('tab', { name: 'Money' })).toHaveAttribute('aria-selected', 'true')
    // The masthead counts the open requests.
    expect(within(screen.getByText('Open requests', { selector: '.figure__label' }).closest('.figure') as HTMLElement).getByText('1')).toBeInTheDocument()
  })

  it('W61 S4: a refunded payment says refunds do not remove lessons (neutral: the purpose is not known here); one without a refund says nothing', async () => {
    const card = payment({ id: 'pay-2', method: 'card', amountMinor: 80000, refundedMinor: 30000, recordedBy: null, reference: null })
    serve(billing({ payments: [payment(), card] }))
    const view = renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    const received = await screen.findByRole('region', { name: 'Payments received' })
    const [cash, refunded] = within(received).getAllByRole('listitem')
    expect(within(refunded!).getByText(/^Refunded AED\s300\.00\. Refunds do not remove lessons already credited\.$/)).toBeInTheDocument()
    expect(within(refunded!).queryByText(/stays credited/)).not.toBeInTheDocument()
    expect(within(cash!).queryByText(/^Refunded/)).not.toBeInTheDocument()
    view.unmount()

    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money', locale: 'ar' })
    const arReceived = await screen.findByRole('region', { name: 'الدفعات المستلمة' })
    const arCard = within(arReceived).getAllByRole('listitem')[1]!
    expect(within(arCard).getByText(/^تم استرداد .*300\.00.*\. لا يُلغي الاسترداد الحصص المضافة من قبل\.$/)).toBeInTheDocument()
  })

  it('reads in Arabic, right to left', async () => {
    serve(billing())
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money', locale: 'ar' })
    expect(await screen.findByRole('region', { name: 'طلبات الدفع' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    expect(screen.getByRole('region', { name: 'الدفعات المستلمة' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'الفواتير' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'طلب دفعة' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'تسجيل دفعة مستلمة' })).toBeInTheDocument()
  })

  describe('Period to is worked out from the child\'s weekly times', () => {
    const periodEndCalls = () => calls('GET', /\/families\/f-1\/learners\/k-2\/period-end/)
    async function openForm(locale: 'en' | 'ar' = 'en') {
      serve(billing({ requests: [] }))
      renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money', locale })
      await userEvent.click(await screen.findByRole('button', { name: locale === 'ar' ? 'طلب دفعة' : 'Request payment' }))
      const dialog = screen.getByRole('dialog')
      await chooseOption(userEvent, within(dialog).getByLabelText(locale === 'ar' ? 'الطفل' : 'Child'), 'k-2')
      return dialog
    }
    const L = { en: { lessons: 'Lessons', from: 'Period from', to: 'Period to' }, ar: { lessons: 'عدد الحصص', from: 'الفترة من', to: 'الفترة إلى' } }

    it('fills Period to once child, lessons and Period from are set, and says where it came from', async () => {
      on('GET', /\/period-end/, () => json({ periodEnd: '2027-03-25', reason: null }))
      const dialog = await openForm()
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '8')
      expect(periodEndCalls()).toHaveLength(0)
      await userEvent.type(within(dialog).getByLabelText(L.en.from), '2027-03-01')
      await waitFor(() => expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('2027-03-25'))
      expect(within(dialog).getByText('Calculated automatically from the child’s lesson times')).toBeInTheDocument()
      expect(String(periodEndCalls()[0]![0])).toContain('from=2027-03-01')
      expect(String(periodEndCalls()[0]![0])).toContain('lessons=8')
    })

    it('recalculates when the lessons change', async () => {
      on('GET', /\/period-end/, (url) => json({ periodEnd: url.includes('lessons=12') ? '2027-03-27' : '2027-03-25', reason: null }))
      const dialog = await openForm()
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '8')
      await userEvent.type(within(dialog).getByLabelText(L.en.from), '2027-03-01')
      await waitFor(() => expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('2027-03-25'))
      await userEvent.clear(within(dialog).getByLabelText(L.en.lessons))
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '12')
      await waitFor(() => expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('2027-03-27'))
    })

    it('a date typed by hand is kept when something else changes, and sent as typed', async () => {
      on('GET', /\/period-end/, () => json({ periodEnd: '2027-03-25', reason: null }))
      const created = request({ id: 'r-9' })
      on('POST', /\/families\/f-1\/payment-requests$/, () => json({ request: created, billing: billing({ requests: [created] }) }))
      const dialog = await openForm()
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '8')
      await userEvent.type(within(dialog).getByLabelText(L.en.from), '2027-03-01')
      await waitFor(() => expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('2027-03-25'))
      await userEvent.clear(within(dialog).getByLabelText(L.en.to))
      await userEvent.type(within(dialog).getByLabelText(L.en.to), '2027-04-10')
      expect(within(dialog).queryByText('Calculated automatically from the child’s lesson times')).not.toBeInTheDocument()
      await userEvent.clear(within(dialog).getByLabelText(L.en.lessons))
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '9')
      await waitFor(() => expect(periodEndCalls().length).toBeGreaterThan(1))
      expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('2027-04-10')
      await userEvent.type(within(dialog).getByLabelText('Label'), 'Package')
      await userEvent.type(within(dialog).getByLabelText('Amount'), '100')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))
      await waitFor(() => expect(calls('POST', /payment-requests$/)).toHaveLength(1))
      expect(bodyOf(calls('POST', /payment-requests$/)[0])).toMatchObject({ periodStart: '2027-03-01', periodEnd: '2027-04-10', lessonsIncluded: 9 })
    })

    it('a child with no weekly times leaves Period to empty and says why in one line', async () => {
      on('GET', /\/period-end/, () => json({ periodEnd: null, reason: 'no_times' }))
      const dialog = await openForm()
      await userEvent.type(within(dialog).getByLabelText(L.en.lessons), '8')
      await userEvent.type(within(dialog).getByLabelText(L.en.from), '2027-03-01')
      expect(await within(dialog).findByText('The child has no weekly lesson times yet: enter the date by hand.')).toBeInTheDocument()
      expect(within(dialog).getByLabelText(L.en.to)).toHaveValue('')
    })

    it('Period to is required for a package: nothing is sent without it', async () => {
      on('GET', /\/period-end/, () => json({ periodEnd: null, reason: 'no_times' }))
      const dialog = await openForm()
      await userEvent.type(within(dialog).getByLabelText('Label'), 'Package')
      await userEvent.type(within(dialog).getByLabelText('Amount'), '100')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))
      expect(within(dialog).getByText('Required.')).toBeInTheDocument()
      expect(calls('POST', /payment-requests$/)).toHaveLength(0)
    })

    it('with no child chosen it says to choose one, and never calls the route', async () => {
      serve(billing({ requests: [] }))
      renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
      await userEvent.click(await screen.findByRole('button', { name: 'Request payment' }))
      const dialog = screen.getByRole('dialog')
      await userEvent.type(within(dialog).getByLabelText('Lessons'), '8')
      await userEvent.type(within(dialog).getByLabelText('Period from'), '2027-03-01')
      expect(within(dialog).getByText(/Choose the child above/)).toBeInTheDocument()
      expect(calls('GET', /period-end/)).toHaveLength(0)
    })

    it('reads in Arabic with the hint "محسوبة تلقائيًا من مواعيد الطفل"', async () => {
      on('GET', /\/period-end/, () => json({ periodEnd: '2027-03-25', reason: null }))
      const dialog = await openForm('ar')
      await userEvent.type(within(dialog).getByLabelText(L.ar.lessons), '8')
      await userEvent.type(within(dialog).getByLabelText(L.ar.from), '2027-03-01')
      await waitFor(() => expect(within(dialog).getByLabelText(L.ar.to)).toHaveValue('2027-03-25'))
      expect(within(dialog).getByText('محسوبة تلقائيًا من مواعيد الطفل')).toBeInTheDocument()
    })
  })

  it('Request payment sends the documented body, then shows the link with Copy and a wa.me link', async () => {
    serve(billing({ requests: [] }))
    const created = request({ id: 'r-9', label: 'Winter package', link: 'https://api.example.test/api/v1/pay/tok_new', amountMinor: 150000, remainingMinor: 150000 })
    on('POST', /\/families\/f-1\/payment-requests$/, () => json({ request: created, billing: billing({ requests: [created] }) }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })

    await userEvent.click(await screen.findByRole('button', { name: 'Request payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Request a payment' })
    // Nothing is sent without a label and an amount.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))
    // The label and Period to are needed (the amount has its own message).
    expect(within(dialog).getAllByText('Required.')).toHaveLength(2)
    expect(calls('POST', /\/payment-requests$/)).toHaveLength(0)

    await userEvent.type(within(dialog).getByLabelText('Label'), 'Winter package')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '1,500')
    await chooseOption(userEvent, within(dialog).getByLabelText('Child'), 'k-2')
    await chooseOption(userEvent, within(dialog).getByLabelText('Package'), '6')
    await userEvent.type(within(dialog).getByLabelText('Period from'), '2026-11-01')
    await userEvent.type(within(dialog).getByLabelText('Period to'), '2027-04-30')
    const days = within(dialog).getByLabelText('Link valid for (days)')
    await userEvent.clear(days)
    await userEvent.type(days, '30')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))

    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payment-requests$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payment-requests$/)[0])).toEqual({
      purpose: 'subscription',
      label: 'Winter package',
      amountMinor: 150000,
      currency: 'AED',
      expiresInDays: 30,
      learnerId: 'k-2',
      planMonths: 6,
      periodStart: '2026-11-01',
      periodEnd: '2027-04-30',
    })

    const panel = await within(dialog).findByRole('group', { name: 'Payment link' })
    expect(within(panel).getByLabelText('Payment link')).toHaveValue('https://api.example.test/api/v1/pay/tok_new')
    await userEvent.click(within(panel).getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/v1/pay/tok_new')
    expect(await within(panel).findByText('Copied.')).toBeInTheDocument()

    const wa = within(panel).getByRole('link', { name: 'Send on WhatsApp' })
    const href = wa.getAttribute('href')!
    expect(href.startsWith('https://wa.me/?text=')).toBe(true)
    const text = decodeURIComponent(href.slice('https://wa.me/?text='.length))
    expect(text).toContain('Winter package')
    expect(text).toContain('السلام عليكم')
    expect(text.endsWith('\nhttps://api.example.test/api/v1/pay/tok_new')).toBe(true)
    expect(wa).toHaveAttribute('target', '_blank')
    expect(wa).toHaveAttribute('rel', 'noopener noreferrer')
    // And the new request is in the list, from the billing the server answered.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(within(screen.getByRole('region', { name: 'Payment requests' })).getByText('Winter package')).toBeInTheDocument()
  })

  it('an open instalment gets its own link: created with instalmentId, or the existing one shown without a second request', async () => {
    const existing = request({ id: 'r-2', purpose: 'instalment', label: 'Spring term', instalmentId: 'i-2', link: 'https://api.example.test/api/v1/pay/tok_i2' })
    serve(
      billing({
        instalments: [instalment(), instalment({ id: 'i-2', label: 'Spring term', requestId: 'r-2' })],
        requests: [existing],
      }),
    )
    const created = request({ id: 'r-3', purpose: 'instalment', label: 'Autumn term', instalmentId: 'i-1', link: 'https://api.example.test/api/v1/pay/tok_i1' })
    on('POST', /\/families\/f-1\/payment-requests$/, () => json({ request: created, billing: billing() }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })

    const timeline = await screen.findByRole('region', { name: 'Payment timeline' })
    const [first, second] = within(timeline).getAllByRole('listitem')
    // The link is behind each row's menu.
    await userEvent.click(within(second!).getByRole('button', { name: /More actions/ }))
    await userEvent.click(within(second!).getByRole('menuitem', { name: 'Payment link' }))
    let dialog = screen.getByRole('dialog', { name: 'Payment link: Spring term' })
    expect(within(dialog).getByRole('textbox', { name: 'Payment link' })).toHaveValue('https://api.example.test/api/v1/pay/tok_i2')
    expect(calls('POST', /\/payment-requests$/)).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }))

    await userEvent.click(within(first!).getByRole('button', { name: /More actions/ }))
    await userEvent.click(within(first!).getByRole('menuitem', { name: 'Payment link' }))
    dialog = screen.getByRole('dialog', { name: 'Payment link: Autumn term' })
    expect(within(dialog).getByText(/still owes: .*1,000\.00/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payment-requests$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payment-requests$/)[0])).toEqual({
      purpose: 'instalment',
      label: 'Autumn term',
      instalmentId: 'i-1',
      expiresInDays: 14,
    })
    expect(await within(dialog).findByRole('textbox', { name: 'Payment link' })).toHaveValue('https://api.example.test/api/v1/pay/tok_i1')
  })

  it('cancels an open request only with a reason', async () => {
    serve(billing())
    on('POST', /\/payment-requests\/r-1\/cancel$/, () => json(billing({ requests: [request({ status: 'cancelled', cancelled: { at: '2026-10-22T10:00:00Z', by: PERSON, reason: 'wrong amount' } })] })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'More actions: 3-month subscription' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Cancel the request: 3-month subscription' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel the request: 3-month subscription' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel the request' }))
    expect(within(dialog).getByText('Say why.')).toBeInTheDocument()
    expect(calls('POST', /\/cancel$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'wrong amount')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel the request' }))
    await waitFor(() => expect(calls('POST', /\/payment-requests\/r-1\/cancel$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payment-requests\/r-1\/cancel$/)[0])).toEqual({ reason: 'wrong amount' })
    const requests = screen.getByRole('region', { name: 'Payment requests' })
    expect(await within(requests).findByText('Cancelled by Supervisor One: wrong amount')).toBeInTheDocument()
    // A cancelled request has no actions left: no link to copy, no menu to send or cancel from.
    expect(within(requests).queryByRole('button', { name: /More actions/ })).not.toBeInTheDocument()
    expect(within(requests).queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument()
  })

  it('Record a payment: bank transfer by default, cash is not offered; towards a request prefills its remaining amount', async () => {
    serve(billing())
    on('POST', /\/families\/f-1\/payments$/, () => json(billing()))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Record a payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Record a payment' })
    expect(within(dialog).getByLabelText('Method')).toHaveAttribute('data-value', 'bank_transfer')
    await userEvent.click(within(dialog).getByLabelText('Method'))
    expect(within(screen.getAllByRole('listbox').at(-1)!).queryByRole('option', { name: 'Cash' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await chooseOption(userEvent, within(dialog).getByLabelText('Towards'), 'r:r-1')
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('1200.00')
    await userEvent.type(within(dialog).getByLabelText('Reference'), 'RB-77')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payments$/)[0])).toEqual({
      method: 'bank_transfer',
      amountMinor: 120000,
      currency: 'AED',
      paidOn: '2026-10-22',
      requestId: 'r-1',
      learnerId: 'k-1',
      reference: 'RB-77',
      paymentId: expect.stringMatching(UUID),
    })
  })

  it('Record a payment sends the currency the form shows, whether or not the family has one saved', async () => {
    serve(billing({ currency: null }))
    on('POST', /\/families\/f-1\/payments$/, () => json(billing({ currency: null })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Record a payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Record a payment' })
    await chooseOption(userEvent, within(dialog).getByLabelText('Currency'), 'EGP')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '150')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payments$/)[0])).toMatchObject({ currency: 'EGP', amountMinor: 15000 })
  })

  it('any recorder (not only a verifier) may record a bank transfer towards an instalment', async () => {
    serve(billing({ canVerify: false }))
    on('POST', /\/families\/f-1\/payments$/, () => json(billing({ canVerify: false })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Record a payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Record a payment' })
    await chooseOption(userEvent, within(dialog).getByLabelText('Method'), 'bank_transfer')
    await chooseOption(userEvent, within(dialog).getByLabelText('Towards'), 'i:i-1')
    const amount = within(dialog).getByLabelText('Amount')
    await userEvent.clear(amount)
    await userEvent.type(amount, '250')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payments$/)[0])).toEqual({
      method: 'bank_transfer',
      amountMinor: 25000,
      currency: 'AED',
      paidOn: '2026-10-22',
      instalmentId: 'i-1',
      paymentId: expect.stringMatching(UUID),
    })
  })

  it('a verifier voids (with a reason) and refunds (at most what is left); a card payment is refunded, never voided', async () => {
    const card = payment({ id: 'pay-2', method: 'card', amountMinor: 80000, refundedMinor: 30000, recordedBy: null, reference: null })
    serve(billing({ canVerify: true, payments: [payment(), card] }))
    const voided = payment({ voided: { at: '2026-10-22T10:00:00Z', by: PERSON, reason: 'entered twice' } })
    on('POST', /\/payments\/pay-1\/void$/, () => json(billing({ canVerify: true, payments: [voided, card] })))
    on('POST', /\/payments\/pay-2\/refunds$/, () => json(billing({ canVerify: true, payments: [voided, card] })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })

    const received = await screen.findByRole('region', { name: 'Payments received' })
    const [cash] = within(received).getAllByRole('listitem')
    const cardRow = () => within(received).getAllByRole('listitem')[1]!
    // The card payment's only action is Refund: no "⋯", so no Void.
    expect(within(cardRow()).queryByRole('button', { name: /^More actions: the payment of/ })).not.toBeInTheDocument()
    expect(within(cardRow()).getByRole('button', { name: 'Refund' })).toBeInTheDocument()

    await userEvent.click(within(cash!).getByRole('button', { name: /^More actions: the payment of/ }))
    await userEvent.click(within(cash!).getByRole('menuitem', { name: 'Void' }))
    let dialog = screen.getByRole('dialog', { name: /^Void the payment of/ })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void' }))
    expect(within(dialog).getByText('Say why.')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'entered twice')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void' }))
    await waitFor(() => expect(calls('POST', /\/payments\/pay-1\/void$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payments\/pay-1\/void$/)[0])).toEqual({ reason: 'entered twice' })
    // Voided: it says so, and offers neither action again.
    const voidedRow = within(received).getAllByRole('listitem')[0]!
    expect(await within(voidedRow).findByText('Voided by Supervisor One: entered twice')).toBeInTheDocument()
    expect(within(voidedRow).queryByRole('button')).not.toBeInTheDocument()

    await userEvent.click(within(cardRow()).getByRole('button', { name: 'Refund' }))
    dialog = screen.getByRole('dialog', { name: /^Refund the payment of/ })
    const amount = within(dialog).getByLabelText('Amount to refund')
    expect(amount).toHaveValue('500.00')
    await userEvent.clear(amount)
    await userEvent.type(amount, '600')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'lesson cancelled')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Refund' }))
    expect(within(dialog).getByText('More than can be refunded on this payment.')).toBeInTheDocument()
    expect(calls('POST', /\/refunds$/)).toHaveLength(0)
    await userEvent.clear(amount)
    await userEvent.type(amount, '200')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Refund' }))
    await waitFor(() => expect(calls('POST', /\/payments\/pay-2\/refunds$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payments\/pay-2\/refunds$/)[0])).toEqual({ amountMinor: 20000, reason: 'lesson cancelled', refundId: expect.stringMatching(UUID) })
  })

  it('ADMIN-001: a retry of the same Record form resends the same key; a form opened again gets a new one', async () => {
    serve(billing())
    let first = true
    on('POST', /\/families\/f-1\/payments$/, () => {
      if (first) {
        first = false
        return json({ error: { code: 'INTERNAL', message: 'the connection dropped' } }, 503)
      }
      return json(billing())
    })
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Record a payment' }))
    let dialog = screen.getByRole('dialog', { name: 'Record a payment' })
    await userEvent.type(within(dialog).getByLabelText('Amount'), '75')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(1))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' })) // the retry
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(2))
    const [a, b] = calls('POST', /\/families\/f-1\/payments$/).map((c) => bodyOf(c).paymentId)
    expect(a).toMatch(UUID)
    expect(b).toBe(a)

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Record a payment' })).not.toBeInTheDocument())
    await userEvent.click(await screen.findByRole('button', { name: 'Record a payment' }))
    dialog = screen.getByRole('dialog', { name: 'Record a payment' })
    await userEvent.type(within(dialog).getByLabelText('Amount'), '75')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payments$/)).toHaveLength(3))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payments$/)[2]).paymentId).not.toBe(a)
  })

  it('withholds Void on a payment whose instalment is fully paid (the instalment is voided instead)', async () => {
    serve(
      billing({
        canVerify: true,
        instalments: [instalment({ status: 'paid', paidMinor: 100000, remainingMinor: 0 })],
        payments: [payment({ instalmentId: 'i-1', amountMinor: 100000 })],
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    const received = await screen.findByRole('region', { name: 'Payments received' })
    // Void would wait in the row's "⋯": there is none, Refund is the only action.
    expect(within(received).queryByRole('button', { name: /^More actions: the payment of/ })).not.toBeInTheDocument()
    expect(within(received).getByRole('button', { name: 'Refund' })).toBeInTheDocument()
  })

  it('Download asks for this viewer’s signed link, then opens it', async () => {
    serve(billing())
    on('GET', /\/invoices\/inv-1\/link$/, () => json({ url: 'https://storage.example.test/inv-1.pdf?sig=y' }))
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Download invoice JW-2026-000001' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://storage.example.test/inv-1.pdf?sig=y', '_blank', 'noopener,noreferrer'))
    expect(calls('GET', /\/invoices\/inv-1\/link$/)).toHaveLength(1)
  })

  it('store payments policy: a plan or a balance names the child\'s lesson package; one without is marked not payable in the app', async () => {
    const ledger = (id: string, voided = false) => ({
      id, planMonths: 3, lessonsIncluded: 24, startsOn: '2026-09-01', source: 'payment_request' as const, requestId: 'r-x',
      note: null, createdAt: '2026-09-01T08:00:00Z', createdBy: null, voided: voided ? { at: '2026-10-01T08:00:00Z', by: null, reason: 'x' } : null,
    })
    on('GET', /\/learners\/k-1\/subscription$/, () => json({
      enforced: true, canRecord: true, canAddSubscription: false, canGrantException: false, standing: undefined,
      subscriptions: [ledger('pkg-1'), ledger('pkg-void', true)], exceptions: [], renewalRequests: [],
    }))
    serve(billing({
      instalments: [instalment({ id: 'i-loose', label: 'Uniform', payableInApp: false })],
      requests: [request({ id: 'r-loose', label: 'Old balance', purpose: 'balance', payableInApp: false })],
    }))
    on('POST', /\/families\/f-1\/instalments$/, () => json(billing()))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })

    // What the parent cannot pay in the app is marked, for the instalment and the request.
    expect(await screen.findAllByText('Not payable in the app')).toHaveLength(2)

    await userEvent.click(await screen.findByRole('button', { name: 'Add instalments' }))
    const dialog = screen.getByRole('dialog', { name: 'Add instalments' })
    expect(within(dialog).getByTestId('plan-in-app-hint')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Top-up')
    await userEvent.type(within(dialog).getByLabelText('Amount of each instalment'), '50')
    await chooseOption(userEvent, within(dialog).getByLabelText('For'), 'k-1')
    const picker = await within(dialog).findByLabelText('Lesson package')
    await chooseOption(userEvent, picker, 'pkg-1')
    expect(within(dialog).queryByTestId('plan-in-app-hint')).toBeNull()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/instalments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/instalments$/)[0])).toMatchObject({ label: 'Top-up', learnerId: 'k-1', lessonSubscriptionId: 'pkg-1' })
  })

  it('a balance request sends the lesson package chosen for it', async () => {
    on('GET', /\/learners\/k-1\/subscription$/, () => json({
      enforced: true, canRecord: true, canAddSubscription: false, canGrantException: false, standing: undefined,
      subscriptions: [{ id: 'pkg-1', planMonths: null, lessonsIncluded: 8, startsOn: '2026-09-01', source: 'staff', requestId: null, note: 'x', createdAt: '2026-09-01T08:00:00Z', createdBy: null, voided: null }],
      exceptions: [], renewalRequests: [],
    }))
    serve(billing({ requests: [] }))
    const created = request({ id: 'r-b', label: 'Balance', purpose: 'balance' })
    on('POST', /\/families\/f-1\/payment-requests$/, () => json({ request: created, billing: billing({ requests: [created] }) }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Request payment' }))
    const dialog = screen.getByRole('dialog', { name: 'Request a payment' })
    await chooseOption(userEvent, within(dialog).getByLabelText('For'), 'balance')
    expect(within(dialog).getByTestId('request-in-app-hint')).toHaveTextContent('Without one, the family can pay it only outside the app.')
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Balance')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '100')
    await chooseOption(userEvent, within(dialog).getByLabelText('Child'), 'k-1')
    await chooseOption(userEvent, await within(dialog).findByLabelText('Lesson package'), 'pkg-1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/payment-requests$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/payment-requests$/)[0])).toMatchObject({ purpose: 'balance', learnerId: 'k-1', lessonSubscriptionId: 'pkg-1' })
  })

  it('a custom schedule sends items, one row per instalment', async () => {
    serve(billing())
    on('POST', /\/families\/f-1\/instalments$/, () => json(billing()))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    await userEvent.click(await screen.findByRole('button', { name: 'Add instalments' }))
    const dialog = screen.getByRole('dialog', { name: 'Add instalments' })
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Custom schedule' }))
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Year plan')
    await userEvent.type(within(dialog).getByLabelText('Amount 1'), '500')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a row' }))
    await userEvent.type(within(dialog).getByLabelText('Amount 2'), '750.25')
    const due2 = within(dialog).getByLabelText('Due date 2')
    await userEvent.clear(due2)
    await userEvent.type(due2, '2026-12-01')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a row' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove row 3' }))
    expect(within(dialog).getByText(/^Total: .*1,250\.25$/)).toBeInTheDocument()
    await chooseOption(userEvent, within(dialog).getByLabelText('For'), 'k-1')
    // This viewer's server answers no ledger (404 here): the picker says so instead of failing quietly.
    expect(await within(dialog).findByText(/lesson packages could not be loaded/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(calls('POST', /\/families\/f-1\/instalments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/families\/f-1\/instalments$/)[0])).toEqual({
      label: 'Year plan',
      currency: 'AED',
      learnerId: 'k-1',
      items: [
        { amountMinor: 50000, dueDate: '2026-10-22' },
        { amountMinor: 75025, dueDate: '2026-12-01' },
      ],
    })
  })

  it('a viewer the server does not let record sees the money and none of the controls', async () => {
    serve(billing({ canRecord: false }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    const requests = await screen.findByRole('region', { name: 'Payment requests' })
    expect(screen.queryByRole('button', { name: 'Request payment' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record a payment' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Payment link' })).not.toBeInTheDocument()
    // Payment link and Void live in a row's menu: no instalment has one, here or on Overview.
    expect(screen.queryByRole('button', { name: /More actions: Autumn term/ })).not.toBeInTheDocument()
    // Cancelling is not offered: not on the row, and not in its "⋯" menu.
    expect(within(requests).queryByRole('button', { name: /Cancel the request/ })).not.toBeInTheDocument()
    for (const more of within(requests).queryAllByRole('button', { name: /More actions/ })) {
      await userEvent.click(more)
      expect(screen.queryByRole('menuitem', { name: /Cancel the request/ })).not.toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
    }
    // Void would wait in a payment's "⋯": no payment has one.
    expect(screen.queryByRole('button', { name: /^More actions: the payment of/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Review in Payments' })).not.toBeInTheDocument()
    // Copying a link someone else created is still offered.
    expect(within(requests).getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
  })

  it('a verifier who may not record refunds but does not void', async () => {
    serve(billing({ canRecord: false, canVerify: true }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    const received = await screen.findByRole('region', { name: 'Payments received' })
    expect(within(received).getByRole('button', { name: 'Refund' })).toBeInTheDocument()
    // Void would wait in the row's "⋯": there is none.
    expect(within(received).queryByRole('button', { name: /^More actions: the payment of/ })).not.toBeInTheDocument()
  })

  it('a recorder with pending receipts is pointed at the Payments area', async () => {
    serve(billing())
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents/p-1#money' })
    const receipts = await screen.findByRole('region', { name: 'Bank-transfer receipts' })
    expect(within(receipts).getByRole('link', { name: 'Review in Payments' })).toHaveAttribute('href', '/payments')
  })
})
