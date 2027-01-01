import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { renderWithProviders } from '@/test/utils'
import type { StudentCountList } from '@/features/payroll-engine/api'
import { StudentCountDialog } from './StudentTiers'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
let saved: string[]

const notice = { pausedSince: null, closedSince: null, closedSubject: null, closedUnsureSince: null, closedUnsureSubject: null, lastLessonOn: '2027-01-12' }
const student = (id: string, over: Record<string, unknown> = {}) => ({ learnerId: id, name: id, days: 20, subjects: [], notice, ...over })
const view = (canEdit: boolean, previewing: string[] | null): StudentCountList => {
  const on = previewing ?? saved
  const arabicOn = on.includes('c-arabic')
  return {
    teacherId: 't-1', month: '2027-01-01', scope: 'arab', minDays: 15, applies: true, frozen: false, canEdit, canEditTiers: false,
    rateMinor: arabicOn ? 9000 : 8000, count: arabicOn ? 26 : 25,
    counted: [{ ...student('q-kid'), added: false, reason: null, notice: { ...notice, closedSince: '2027-01-16', closedSubject: 'Quran' } }],
    notCounted: [{ ...student('a-kid', { notice: { ...notice, pausedSince: '2027-01-20', lastLessonOn: null } }), why: 'other_course', reason: null }],
    subjects: [
      { courseId: 'c-quran', courseName: 'Quran', category: 'quran', counted: true, byCategory: true, students: 25, active: 25 },
      { courseId: 'c-arabic', courseName: 'Arabic', category: 'arabic_other', counted: arabicOn, byCategory: false, students: 1, active: 1 },
    ],
    optIns: on, previewing: previewing !== null,
  } as StudentCountList
}
let canEdit = true

beforeEach(() => {
  saved = []
  canEdit = true
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://x')
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && url.pathname.endsWith('/payroll-engine/student-count')) {
      const c = url.searchParams.get('courses')
      return json(view(canEdit, c === null ? null : c.split(',').filter(Boolean)))
    }
    if (method === 'PUT' && url.pathname.endsWith('/payroll-engine/student-count/subject')) {
      const b = JSON.parse(String(init.body)) as { courseId: string; counted: boolean }
      saved = b.counted ? [...saved, b.courseId] : saved.filter((x) => x !== b.courseId)
      return json(view(canEdit, null))
    }
    if (url.pathname.endsWith('/student-arab-marks/access')) return json({ canSet: false })
    return json({ error: { code: 'unrouted', message: url.pathname } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const open = () => renderWithProviders(<StudentCountDialog teacherId="t-1" month="2027-01-01" onClose={() => {}} />)

describe('the flexible student count', () => {
  it('shows the count by subject, and the notices beside the names (paused since, package ended and not renewed, last lesson)', async () => {
    open()
    const sub = await screen.findByTestId('subject-breakdown')
    expect(sub).toHaveTextContent('Quran')
    expect(sub).toHaveTextContent('Arabic')
    const notices = screen.getAllByTestId('student-notices').map((n) => n.textContent)
    expect(notices.join(' | ')).toMatch(/2027-01-16/)
    expect(notices.join(' | ')).toMatch(/2027-01-20/)
    expect(notices.join(' | ')).toMatch(/2027-01-12/)
  })

  it('switching a subject on shows the new total and tier BEFORE saving; saving sends the switch; undo goes back', async () => {
    const user = userEvent.setup()
    open()
    expect(await screen.findByTestId('count-head')).toHaveTextContent('25')
    await user.click(screen.getByRole('button', { name: /count it in|احسبها/i }))
    await waitFor(() => expect(screen.getByTestId('count-head')).toHaveTextContent('26'))
    expect(fetchMock.mock.calls.some(([u, i]) => /subject/.test(String(u)) && (i as RequestInit)?.method === 'PUT')).toBe(false)
    await user.click(screen.getByRole('button', { name: /undo|تراجع/i }))
    await waitFor(() => expect(screen.getByTestId('count-head')).toHaveTextContent('25'))
    await user.click(screen.getByRole('button', { name: /count it in|احسبها/i }))
    await waitFor(() => expect(screen.getByTestId('count-head')).toHaveTextContent('26'))
    await user.click(screen.getByRole('button', { name: /save the choice|حفظ الاختيار/i }))
    await waitFor(() => expect(saved).toEqual(['c-arabic']))
  })

  it('the Quran subject has no switch; a person who cannot change the count sees no buttons at all', async () => {
    canEdit = false
    open()
    await screen.findByTestId('subject-breakdown')
    expect(screen.queryByRole('button', { name: /count it in|احسبها/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /remove from the count|إزالة من العدد/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /add to the count|إضافة للعدد/i })).toBeNull()
  })

  it('a person who may change the count sees the switch only on the subject that does not count by itself, and add / remove beside the students', async () => {
    open()
    await screen.findByTestId('subject-breakdown')
    expect(screen.getAllByRole('button', { name: /count it in|احسبها/i })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /remove from the count|إزالة من العدد/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add to the count|إضافة للعدد/i })).toBeInTheDocument()
  })
})
