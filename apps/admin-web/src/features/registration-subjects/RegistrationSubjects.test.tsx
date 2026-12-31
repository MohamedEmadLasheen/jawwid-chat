import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import type { IntakeOptions } from '@/features/intake/api'
import type { NewStudentDto } from '@/features/trials/api'
import { RegistrationPaymentDialog } from './RegistrationPaymentDialog'
import { childTotal, findClash, subjectErrors, toSubjectInput, emptySubject } from './model'

/**
 * PD-97 (registration): a NEW private student registered in several subjects. The page's side: "إضافة مادة" under the first
 * subject, each subject with its own teacher and times, a clash named at once, one subject sent exactly as before, and one payment split
 * across the packages. Who may do it and what the database keeps is proven in apps/api (registration-subjects-pd097.spec.ts).
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) => fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[] | undefined) => JSON.parse(String((call![1] as RequestInit).body))

const OPTIONS: IntakeOptions = {
  standing: 'operations_supervisor', manager: false, ready: true, onBehalfOf: [],
  teachers: [{ id: 't-1', name: 'Teacher Omega' }, { id: 't-2', name: 'Teacher Sigma' }],
}
const supervisor = makeStaff({ id: 's-1', name: 'Supervisor One', role: 'admin' })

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
  on('GET', /\/courses$/, () => json({ canManage: false, courses: ['Quran', 'Tajweed'].map((name, i) => ({ id: `c-${i}`, name, isActive: true })) }))
  on('GET', /\/instalments\/access$/, () => json({ billingReader: true, canAssignBillingSupervisor: false }))
  on('GET', /\/parent-profiles(\?|$)/, () => json({ items: [], truncated: false }))
  on('GET', /\/family-intake\/options$/, () => json(OPTIONS))
  on('POST', /\/family-intake$/, () => json({ enrolmentId: 'e-1', familyId: 'f-1', contactId: 'p-1', learnerIds: ['k-1'], supervision: 'placed', schedules: [], replay: false }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

async function openForm() {
  renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/parents' })
  await userEvent.click(await screen.findByRole('button', { name: 'Add family' }))
  const dialog = screen.getByRole('dialog')
  await userEvent.type(within(dialog).getByLabelText(/Parent's full name/), 'Parent Alpha')
  await userEvent.type(within(dialog).getByLabelText(/Phone number/), '010 0123 4567')
  await userEvent.type(within(dialog).getByLabelText(/Child's name/), 'Child One')
  return dialog
}

describe('the model', () => {
  const first = { course: 'Quran', schedule: [{ weekday: '1', time: '16:00' }] }
  it('finds a same-course and an overlapping time, and nothing for different days', () => {
    const s = (over: Partial<ReturnType<typeof emptySubject>>) => ({ ...emptySubject('t'), course: 'Tajweed', ...over })
    expect(findClash(first, [s({ schedule: [{ weekday: '2', time: '16:00' }] })])).toBeNull()
    expect(findClash(first, [s({ schedule: [{ weekday: '1', time: '16:15' }] })])).toMatchObject({ kind: 'overlap' })
    expect(findClash(first, [s({ course: ' quran ' })])).toMatchObject({ kind: 'same-course' })
  })
  it('lists what is missing, needing a price only on Sales\' form', () => {
    const s = emptySubject()
    expect(subjectErrors([s], { priced: true, scheduleRequired: true })).toEqual(expect.arrayContaining(['x0.course', 'x0.teacherId', 'x0.packagePrice', 'x0.t0']))
    expect(subjectErrors([s], { priced: false, scheduleRequired: false })).toEqual(['x0.course', 'x0.teacherId'])
  })
  it('sends a subject with its own teacher, lessons and times; no supervisor key unless one was chosen', () => {
    const s = { ...emptySubject('t-2'), course: ' Tajweed ', lessons: '12', packagePrice: '350', schedule: [{ weekday: '2', time: '10:00' }, { weekday: '', time: '' }] }
    expect(toSubjectInput(s, { priced: true })).toEqual({ course: 'Tajweed', teacherId: 't-2', lessons: 12, packagePrice: 350, schedule: [{ weekday: 2, time: '10:00' }] })
    expect(toSubjectInput({ ...s, supervisorId: 'sup' }, { priced: false })).toMatchObject({ supervisorId: 'sup', packagePrice: 0 })
  })
  it('the total is the first package plus every subject\'s', () => {
    expect(childTotal('100', [{ ...emptySubject(), packagePrice: '60.5' }, { ...emptySubject(), packagePrice: '' }])).toBe(160.5)
  })
})

describe('Add family: more subjects (PD-97)', () => {
  it('one subject: the request has no subjects key, exactly as before', async () => {
    const dialog = await openForm()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await screen.findByText('The family was entered.')
    expect(bodyOf(calls('POST', /\/family-intake$/)[0]).children[0]).not.toHaveProperty('subjects')
  })

  it('"Add a subject" adds a block with its own teacher and times, sent with the child', async () => {
    const dialog = await openForm()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a subject' }))
    const block = within(dialog).getByRole('group', { name: 'Subject 2' })
    await chooseOption(userEvent, within(block).getByLabelText('Subject (course)'), 'Tajweed')
    await chooseOption(userEvent, within(block).getByLabelText('Teacher of this subject'), 't-2')
    await userEvent.type(within(block).getByLabelText('Lessons in the package'), '8')
    await chooseOption(userEvent, within(block).getByLabelText('Day'), '2')
    await userEvent.type(within(block).getByLabelText('Time'), '16:00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    expect(within(dialog).getByTestId('review-subjects-0')).toHaveTextContent('Tajweed')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await screen.findByText('The family was entered.')
    const child = bodyOf(calls('POST', /\/family-intake$/)[0]).children[0]
    expect(child.subjects).toEqual([{ course: 'Tajweed', teacherId: 't-2', lessons: 8, packagePrice: 0, schedule: [{ weekday: 2, time: '16:00' }] }])
  })

  it('a subject with the same course as the first is named at once and nothing is sent', async () => {
    const dialog = await openForm()
    await chooseOption(userEvent, within(dialog).getByLabelText('Course'), 'Quran')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a subject' }))
    const block = within(dialog).getByRole('group', { name: 'Subject 2' })
    await chooseOption(userEvent, within(block).getByLabelText('Subject (course)'), 'Quran')
    await chooseOption(userEvent, within(block).getByLabelText('Teacher of this subject'), 't-1')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('more than once')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    expect(within(dialog).queryByText('Check before saving')).not.toBeInTheDocument()
    expect(calls('POST', /\/family-intake$/)).toHaveLength(0)
  })

  it('a subject can be removed again; with none left the request is as before', async () => {
    const dialog = await openForm()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add a subject' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove this subject' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Review' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await screen.findByText('The family was entered.')
    expect(bodyOf(calls('POST', /\/family-intake$/)[0]).children[0]).not.toHaveProperty('subjects')
  })
})

describe('the registration payment (PD-97)', () => {
  const form = {
    trialId: 'tr-1', parent: { name: 'Parent Alpha', email: null, phone: '1' }, payment: { currency: 'EGP', method: 'bank_transfer' },
    children: [{
      name: 'Child One', age: 9, course: 'Quran', teacher: { id: 't-1', name: 'Omega' }, packagePrice: 100, lessonPrice: 10, schedule: [],
      subjects: [{ course: 'Tajweed', teacher: { id: 't-2', name: 'Sigma' }, supervisorId: null, lessons: 8, packagePrice: 60, schedule: [] }],
    }],
  } as unknown as NewStudentDto

  function open() {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([{ id: null, isPrimary: true, course: { id: 'c-1', name: 'Quran' } }, { id: 'sub-1', isPrimary: false, course: { id: 'c-2', name: 'Tajweed' } }]))
    on('GET', /\/learners\/k-1\/registration-payment$/, () => json({ learnerId: 'k-1', lines: [] }))
    on('POST', /\/learners\/k-1\/registration-payment$/, () => json({ learnerId: 'k-1', totalMinor: 13000, lines: [] }))
    renderWithProviders(<RegistrationPaymentDialog s={form} childIndex={0} learnerId="k-1" onClose={() => {}} />, { staff: supervisor })
  }

  it('shows each price and the total, and splits one payment in order: a partial payment fills the first package', async () => {
    open()
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByTestId('pay-row-1')).toBeInTheDocument())
    expect(within(dialog).getByTestId('pay-row-0')).toHaveTextContent('100.00')
    expect(within(dialog).getByTestId('pay-row-1')).toHaveTextContent('60.00')
    await userEvent.type(within(dialog).getByLabelText(/Amount received/), '130')
    await waitFor(() => expect(within(dialog).getByLabelText(/This payment: .*Quran/)).toHaveValue('100.00'))
    expect(within(dialog).getByLabelText('This payment: Tajweed')).toHaveValue('30.00')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the payment' }))
    await waitFor(() => expect(calls('POST', /registration-payment$/)).toHaveLength(1))
    const body = bodyOf(calls('POST', /registration-payment$/)[0])
    expect(body).toMatchObject({
      method: 'bank_transfer', currency: 'EGP', totalMinor: 13000,
      lines: [{ subjectId: null, priceMinor: 10000 }, { subjectId: 'sub-1', priceMinor: 6000, lessons: 8 }],
      allocations: [{ subjectId: null, amountMinor: 10000 }, { subjectId: 'sub-1', amountMinor: 3000 }],
    })
  })

  it('the parts that do not add up to the amount received cannot be saved', async () => {
    open()
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByTestId('pay-row-1')).toBeInTheDocument())
    await userEvent.type(within(dialog).getByLabelText(/Amount received/), '130')
    const second = within(dialog).getByLabelText('This payment: Tajweed')
    await userEvent.clear(second)
    await userEvent.type(second, '10')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('do not add up')
    expect(within(dialog).getByRole('button', { name: 'Save the payment' })).toBeDisabled()
  })

  it('each subject on its own: one subject is paid with its own button', async () => {
    open()
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByTestId('pay-row-1')).toBeInTheDocument())
    await userEvent.click(within(dialog).getByLabelText('Each subject on its own'))
    await userEvent.type(within(dialog).getByLabelText('This payment: Tajweed'), '60')
    await userEvent.click(within(within(dialog).getByTestId('pay-row-1')).getByRole('button', { name: 'Save the payment' }))
    await waitFor(() => expect(calls('POST', /registration-payment$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /registration-payment$/)[0])).toMatchObject({ totalMinor: 6000, lines: [{ subjectId: 'sub-1', priceMinor: 6000 }], allocations: [{ subjectId: 'sub-1', amountMinor: 6000 }] })
  })
})

describe('Sales\' subscription form (PD-97)', () => {
  it('a child with one subject is sent exactly as before; extra subjects are sent with their own price, lessons and times', async () => {
    const { emptyDraft, toInput, formErrors } = await import('@/features/trials/SubscriptionForm')
    const d = emptyDraft('t-1')
    const c = { ...d.children[0]!, name: 'Child', age: '9', course: 'Quran', packagePrice: '100', lessonPrice: '10', schedule: [{ weekday: '1', time: '16:00' }] }
    const base = { ...d, parentName: 'P', phone: '1', method: 'bank_transfer' as const, location: { countryCode: 'EG', subdivisionCode: null } }
    expect(toInput({ ...base, children: [c] }).children[0]).not.toHaveProperty('subjects')
    const sub = { ...emptySubject('t-2'), course: 'Tajweed', lessons: '8', packagePrice: '60', schedule: [{ weekday: '2', time: '10:00' }] }
    const withSub = { ...base, children: [{ ...c, subjects: [sub] }] }
    expect(toInput(withSub).children[0]!.subjects).toEqual([{ course: 'Tajweed', teacherId: 't-2', lessons: 8, packagePrice: 60, schedule: [{ weekday: 2, time: '10:00' }] }])
    expect(formErrors(withSub)).toEqual([])
    expect(formErrors({ ...withSub, children: [{ ...c, subjects: [{ ...sub, packagePrice: '' }] }] })).toContain('c0.x0.packagePrice')
  })
})
