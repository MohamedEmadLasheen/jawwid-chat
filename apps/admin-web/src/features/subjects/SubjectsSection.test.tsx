import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import type { SubscriptionView } from '@/features/subscriptions/api'
import type { StudentSubject } from './api'
import { SubjectPicker, subjectBody } from './SubjectPicker'
import { SubjectTag } from './SubjectTag'
import { SubjectsSection } from './SubjectsSection'
import { withSubject } from './copy'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[] | undefined) => JSON.parse(String((call![1] as RequestInit).body))

const primary: StudentSubject = {
  id: 'p-1', isPrimary: true, course: { id: 'c-1', name: 'Quran' }, teacher: { id: 't-1', name: 'Teacher One' }, supervisor: null,
  conversationId: 'cv-1', package: { included: 24, used: 10, left: 14, state: 'open' }, extrasLeft: 0,
}
const added: StudentSubject = {
  id: 's-2', isPrimary: false, course: { id: 'c-2', name: 'Arabic' }, teacher: { id: 't-2', name: 'Teacher Two' },
  supervisor: { id: 'u-9', name: 'Supervisor Nine' }, conversationId: 'cv-2',
  package: { included: 8, used: 8, left: 0, state: 'closed' }, extrasLeft: 2,
}
const sub = (over: Partial<SubscriptionView> = {}) =>
  ({ enforced: true, canRecord: true, canAddSubscription: true, canGrantException: false, standing: undefined, subscriptions: [], exceptions: [], renewalRequests: [],
     packageLock: { locked: false, extraLessonsLeft: 0, canGrantExtraLessons: true }, ...over }) as SubscriptionView

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  on('GET', /\/learners\/k-1\/subscription$/, () => json(sub()))
  on('GET', /\/teachers\/candidates$/, () =>
    json({ teachers: [{ id: 't-1', name: 'Teacher One', isActive: true }, { id: 't-2', name: 'Teacher Two', isActive: true }] }))
  on('GET', /\/courses$/, () => json({ canManage: false, courses: [{ id: 'c-2', name: 'Arabic', isActive: true }] }))
  on('GET', /\/learners\?/, () => json({ items: [], students: [], total: 0, filters: { supervisors: [{ id: 'u-9', name: 'Supervisor Nine' }] } }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('SubjectsSection', () => {
  it('lists the main subject first with counter, state and extras, and offers actions on added subjects only', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([added, primary]))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    const section = await screen.findByTestId('subjects-section')
    const cards = within(section).getAllByTestId(/^subject-/)
    expect(cards[0]).toHaveTextContent('Quran')
    expect(cards[0]).toHaveTextContent('10 used of 24 · 14 left')
    expect(cards[1]).toHaveTextContent('Stopped, waiting for renewal')
    expect(cards[1]).toHaveTextContent('2 extra lesson(s) left')
    expect(within(cards[0]!).queryByRole('button')).not.toBeInTheDocument()
    expect(within(cards[1]!).getAllByRole('button')).toHaveLength(3)
  })

  it('a primary subject without an enrolment course (course null) renders with a neutral label, no empty action row', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([{ ...primary, course: null }, added]))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    const card = await screen.findByTestId('subject-p-1')
    expect(card).toHaveTextContent('Main subject')
    // Nothing to do on the primary subject: no action row at all (not an empty one).
    expect(card.querySelector('.subj-actions')).toBeNull()
    expect(screen.getByTestId('subject-s-2').querySelector('.subj-actions')).not.toBeNull()
  })

  it('shows nothing when the server refuses the reader', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json({ error: { code: 'x', message: 'no' } }, 403))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    await waitFor(() => expect(calls('GET', /\/subjects$/)).toHaveLength(1))
    expect(screen.queryByTestId('subjects-section')).not.toBeInTheDocument()
  })

  it('adds a subject; "same chat" is offered only for the student’s own teacher', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([primary]))
    on('POST', /\/learners\/k-1\/subjects$/, () => json(added))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Add subject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a subject' })
    await chooseOption(userEvent, within(dialog).getByLabelText('Course'), 'c-2')
    await chooseOption(userEvent, within(dialog).getByLabelText('Teacher'), 't-2')
    expect(within(dialog).queryByLabelText(/Use the student’s current chat/)).not.toBeInTheDocument()
    await chooseOption(userEvent, within(dialog).getByLabelText('Teacher'), 't-1')
    await userEvent.click(within(dialog).getByLabelText(/Use the student’s current chat/))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/subjects$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/subjects$/)[0])).toEqual({ courseId: 'c-2', teacherId: 't-1', sameChat: true })
  })

  it('grants extra lessons to the chosen subject only, with a reason', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([primary, added]))
    on('POST', /\/learner-subjects\/s-2\/extra-lessons$/, () => json({ ok: true }))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Extra lessons' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Extra lessons' }))
    expect(within(dialog).getByText('Required.')).toBeInTheDocument()
    expect(calls('POST', /extra-lessons$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Family travelled')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Extra lessons' }))
    await waitFor(() => expect(calls('POST', /\/learner-subjects\/s-2\/extra-lessons$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /extra-lessons$/)[0])).toEqual({ lessons: 1, reason: 'Family travelled' })
  })

  it('hides the write buttons from a reader who may not add packages or grant extras', async () => {
    on('GET', /\/learners\/k-1\/subscription$/, () => json(sub({ canAddSubscription: false, packageLock: { locked: false, extraLessonsLeft: 0, canGrantExtraLessons: false } })))
    on('GET', /\/learners\/k-1\/subjects$/, () => json([primary, added]))
    renderWithProviders(<SubjectsSection learnerId="k-1" studentTeacherId="t-1" />)
    await screen.findByTestId('subject-s-2')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('subject picker and tag', () => {
  it('shows no picker for a student without added subjects, and no subjectId in the body', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([primary]))
    renderWithProviders(<SubjectPicker learnerId="k-1" value="" onChange={() => {}} />)
    await waitFor(() => expect(calls('GET', /\/subjects$/)).toHaveLength(1))
    expect(screen.queryByTestId('subject-picker')).not.toBeInTheDocument()
    expect(subjectBody('')).toEqual({})
    expect(subjectBody('s-2')).toEqual({ subjectId: 's-2' })
  })

  it('the picker copes with a primary subject that has no course', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([{ ...primary, course: null }, added]))
    renderWithProviders(<SubjectPicker learnerId="k-1" value="" onChange={() => {}} />)
    // It used to throw on `course.name` of null and take the whole dialog down.
    expect(await screen.findByTestId('subject-picker')).toBeInTheDocument()
  })

  it('shows the picker once subjects were added and reports the choice', async () => {
    on('GET', /\/learners\/k-1\/subjects$/, () => json([primary, added]))
    const onChange = vi.fn()
    renderWithProviders(<SubjectPicker learnerId="k-1" value="" onChange={onChange} />)
    const box = await screen.findByLabelText('Subject')
    await chooseOption(userEvent, box, 's-2')
    expect(onChange).toHaveBeenCalledWith('s-2')
  })

  it('names the subject only when the payload has one', () => {
    const { rerender } = render(<SubjectTag subject={null} />)
    expect(screen.queryByTestId('subject-tag')).not.toBeInTheDocument()
    rerender(<SubjectTag subject={{ id: 's-2', name: 'Arabic' }} />)
    expect(screen.getByTestId('subject-tag')).toHaveTextContent('Arabic')
    expect(withSubject('Child', undefined)).toBe('Child')
    expect(withSubject('Child', { name: 'Arabic' })).toBe('Child — Arabic')
  })
})
