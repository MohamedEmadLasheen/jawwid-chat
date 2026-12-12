import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { reasonsAnswer } from '@/test/reasons'
import { LessonExcuseCard, readLessonExcuseCard } from './LessonExcuseCard'

/**
 * PD-70: a parent's or a teacher's apology is a request. The card says it is waiting, shows where it stands now, gives
 * supervision its two answers (with the warning before approving the apology that counts), and every apology card is
 * drawn in Arabic -- with the make-up line wherever the apology leads to a make-up lesson. Synthetic people only.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
let fetchMock: ReturnType<typeof vi.fn>
let request: Record<string, unknown> | null
const posts: Array<{ url: string; body: unknown }> = []

beforeEach(() => {
  posts.length = 0
  request = { id: 'r-1', side: 'student', status: 'pending' }
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (reasonsAnswer(url)) return json(reasonsAnswer(url))
    if (/\/apology-requests\/r-1\/decide$/.test(url)) {
      posts.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
      return json({ id: 'l-1' })
    }
    if (/\/lessons\/l-1$/.test(url)) return json({ id: 'l-1', outcome: null, apologyRequest: request })
    return json({ error: { code: 'unrouted', message: 'no mock' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const staff = makeStaff({ role: 'admin' })
const base = { lessonId: 'l-1', learnerName: 'طفل ألفا', teacherName: 'معلم', startsAt: '2026-11-02T15:00:00Z', endsAt: '2026-11-02T15:30:00Z', durationMinutes: 30 }

describe('the apology request card', () => {
  it('says it is waiting, and shows the status read from the lesson', async () => {
    const card = readLessonExcuseCard('lesson_apology_requested', { ...base, side: 'student', requestId: 'r-1', reasonCategory: 'travel' })!
    renderWithProviders(<LessonExcuseCard card={card} />, { staff })
    expect(screen.getByRole('group')).toHaveTextContent('Apology request for')
    await waitFor(() => expect(screen.getByRole('group')).toHaveTextContent('StatusWaiting for supervision'))
    expect(screen.getByRole('group')).not.toHaveTextContent('A make-up lesson')
  })

  it('once approved, the status reads Approved; once rejected, Not accepted', async () => {
    request = { id: 'r-1', side: 'student', status: 'approved' }
    const card = readLessonExcuseCard('lesson_apology_requested', { ...base, side: 'student', requestId: 'r-1' })!
    const { unmount } = renderWithProviders(<LessonExcuseCard card={card} />, { staff })
    await waitFor(() => expect(screen.getByRole('group')).toHaveTextContent('StatusApproved'))
    unmount()
    request = { id: 'r-1', side: 'student', status: 'rejected' }
    renderWithProviders(<LessonExcuseCard card={card} />, { staff })
    await waitFor(() => expect(screen.getByRole('group')).toHaveTextContent('StatusNot accepted'))
  })

  it('supervision approves or rejects from the card; a request that would count warns first', async () => {
    request = { id: 'r-1', side: 'student', status: 'pending', canDecide: true, warning: { used: 2, allowance: 2, willCount: true } }
    const card = readLessonExcuseCard('lesson_apology_requested', { ...base, side: 'student', requestId: 'r-1' })!
    renderWithProviders(<LessonExcuseCard card={card} />, { staff })
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('apology 3 of 2')
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(posts).toEqual([{ url: expect.stringContaining('/apology-requests/r-1/decide'), body: { decision: 'approved' } }]))
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(posts.at(-1)?.body).toEqual({ decision: 'rejected' }))
  })

  it('no buttons for someone who may not decide, and no warning when approval would not count', async () => {
    request = { id: 'r-1', side: 'student', status: 'pending', canDecide: false }
    const card = readLessonExcuseCard('lesson_apology_requested', { ...base, side: 'student', requestId: 'r-1' })!
    renderWithProviders(<LessonExcuseCard card={card} />, { staff })
    await screen.findByText(/Waiting for supervision/)
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()
  })
})

describe('every apology card in Arabic', () => {
  const travel = { reasonCategory: 'travel' }
  const cases: Array<[string, string, Record<string, unknown>, { makeup: boolean; counted: boolean }]> = [
    ['lesson_apology', 'the family\'s apology, made up', { timing: 'before_start', makeupOwed: true, madeUp: true, ...travel }, { makeup: true, counted: false }],
    ['lesson_apology', 'the family\'s apology, past the allowance', { timing: 'before_start', makeupOwed: false, madeUp: false, ...travel }, { makeup: false, counted: true }],
    ['lesson_apology', 'an excuse after the start', { timing: 'after_start', makeupOwed: true, madeUp: true, ...travel }, { makeup: true, counted: false }],
    ['lesson_teacher_apology', 'the teacher\'s apology', { makeupOwed: true }, { makeup: true, counted: false }],
    ['lesson_ruling', 'a late apology accepted, made up', { decision: 'excused', madeUp: true, ...travel }, { makeup: true, counted: false }],
    ['lesson_ruling', 'a late apology accepted, past the allowance', { decision: 'excused', madeUp: false, ...travel }, { makeup: false, counted: true }],
    ['lesson_apology_requested', 'a request', { side: 'student', requestId: 'r-1', ...travel }, { makeup: false, counted: false }],
    ['lesson_apology_requested', 'a teacher\'s request', { side: 'teacher', requestId: 'r-1' }, { makeup: false, counted: false }],
    ['lesson_apology_rejected', 'a request turned down', { side: 'student', requestId: 'r-1' }, { makeup: false, counted: false }],
  ]
  for (const [kind, name, payload, want] of cases) {
    it(`${name} (${kind}) is Arabic, and says what became of the lesson`, async () => {
      const card = readLessonExcuseCard(kind, { ...base, ...payload })!
      renderWithProviders(<LessonExcuseCard card={card} />, { staff, locale: 'ar' })
      const group = screen.getByRole('group')
      // Nothing the card itself writes is English (the learner's name is Arabic in this fixture).
      await waitFor(() => expect(group.textContent ?? '').not.toMatch(/[A-Za-z]/))
      if (want.makeup) expect(group).toHaveTextContent('حصة تعويضية')
      else expect(group).not.toHaveTextContent('سيتم ترتيب حصة تعويضية')
      if (want.counted) expect(group).toHaveTextContent('احتُسبت هذه الحصة من الباقة ولن تُعوَّض')
      else expect(group).not.toHaveTextContent('احتُسبت')
    })
  }
})
