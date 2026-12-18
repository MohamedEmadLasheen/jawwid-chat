import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { reasonsAnswer } from '@/test/reasons'
import { LessonPanel } from './LessonPanel'
import type { LengthOptions, PanelChild, PanelLesson, PanelResponse } from './api'

/**
 * PD-79: "تغيير مدة الحصة" in the supervisor's lesson panel. The server decides who may, which lessons, and what each option does;
 * these tests check that the screen shows its answer, the two options each carry their one line, the right body is sent, the
 * marker shows on a merged / extended lesson, and the undo is offered only where the server says so.
 */
const staff = makeStaff({ role: 'admin' })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const lesson = (over: Partial<PanelLesson> = {}): PanelLesson => ({
  id: 'l-1', kind: 'regular', startsAt: '2026-12-08T15:00:00Z', endsAt: '2026-12-08T15:30:00Z',
  teacher: { id: 't-1', name: 'Teacher One' }, outcome: 'held', state: 'counted', counts: true, absenceBasis: null, reason: null,
  decision: null, apologyPosition: null, weight: 1, minutes: 30, originalMinutes: null, lengthMarker: null, lengthChange: null,
  acts: { count: false, notCount: true, rewrite: true, changeLength: true, undoLength: false }, ...over,
})
const child = (lessons: PanelLesson[]): PanelChild => ({
  learner: { id: 'k-1', name: 'Child Alpha' },
  package: { lessonsIncluded: 20, lessonsUsed: 5, lessonsLeft: 15, startsOn: '2026-12-01', endsOn: '2027-01-01', planMonths: 1, state: 'open' },
  apologies: { used: 0, allowance: 2, month: '2026-12' },
  lessons,
})
const options = (over: Partial<LengthOptions> = {}): LengthOptions => ({
  lessonId: 'l-1', startsAt: '2026-12-08T15:00:00Z', endsAt: '2026-12-08T15:30:00Z', minutes: 30, weight: 1,
  limits: { minMinutes: 15, maxMinutes: 240 }, active: null,
  merge: { available: true, next: { id: 'l-2', startsAt: '2026-12-15T15:00:00Z', endsAt: '2026-12-15T15:30:00Z', minutes: 30 }, newMinutes: 60 },
  extend: { available: true, remainingInPackage: 6 }, ...over,
})

let panel: PanelResponse
let lengthOptions: LengthOptions
let posted: Array<{ url: string; body: unknown }>
let postAnswer: () => Response

beforeEach(() => {
  posted = []
  postAnswer = () => json({ ok: true })
  lengthOptions = options()
  panel = { canAct: true, children: [child([lesson()])] }
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const reasons = reasonsAnswer(url)
    if (reasons) return json(reasons)
    if (init.method === 'POST') {
      posted.push({ url, body: JSON.parse(String(init.body ?? '{}')) })
      return postAnswer()
    }
    if (/\/conversations\/c-1\/lesson-panel$/.test(url)) return json(panel)
    if (/\/lessons\/l-1\/length$/.test(url)) return json(lengthOptions)
    return json({ error: { code: 'unrouted', message: url } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the action', () => {
  it('is offered only where the server says so', async () => {
    panel = { canAct: true, children: [child([lesson({ acts: { count: false, notCount: true, rewrite: true, changeLength: false } })])] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await screen.findByTestId('lesson-row-l-1')
    expect(screen.queryByTestId('length-open')).not.toBeInTheDocument()
  });

  it('is not offered to a reader who cannot act', async () => {
    panel = { canAct: false, children: [child([lesson()])] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await screen.findByTestId('lesson-row-l-1')
    expect(screen.queryByTestId('length-open')).not.toBeInTheDocument()
  })

  it('opens two options, each with its one line, in Arabic', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByRole('button', { name: 'تغيير مدة الحصة' }))
    expect(await screen.findByTestId('length-merge')).toHaveTextContent('دمج مع الحصة الجاية')
    expect(screen.getByTestId('length-merge-line')).toHaveTextContent('هيتخصم حصتين من الباقة، والحصة الجاية هتتشال من الجدول')
    expect(screen.getByTestId('length-extend')).toHaveTextContent('زيادة الوقت')
    expect(screen.getByTestId('length-extend-line')).toHaveTextContent('هيتخصم حصة واحدة، والمعلم هيتحسبله الوقت الجديد')
  })
})

describe('option 1: merge', () => {
  it('sends a merge, and nothing else', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    await userEvent.click(await screen.findByTestId('length-merge'))
    await userEvent.click(screen.getByRole('button', { name: 'تغيير المدة' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.url).toMatch(/\/lessons\/l-1\/length$/)
    expect(posted[0]!.body).toEqual({ mode: 'merge' })
  })

  it('says why it cannot merge when the server says there is no next lesson, and sends nothing', async () => {
    lengthOptions = options({ merge: { available: false, refusal: 'no_next_lesson' } })
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    expect(await screen.findByText('مفيش حصة جاية للطالب تتدمج معاها.')).toBeInTheDocument()
    expect(screen.getByTestId('length-merge')).toBeDisabled()
  })

  it('shows a refusal from the server in the reader\'s language, never a code', async () => {
    postAnswer = () => json({ error: { code: 'COMM.LESSON_STATE', message: 'the next lesson is not in the same package' } }, 409)
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    await userEvent.click(await screen.findByTestId('length-merge'))
    await userEvent.click(screen.getByRole('button', { name: 'تغيير المدة' }))
    expect(await screen.findByText('الحصة الجاية مش في نفس الباقة.')).toBeInTheDocument()
  })
})

describe('option 2: extend', () => {
  it('asks for the minutes, sends them with "this lesson only"', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    await userEvent.click(await screen.findByTestId('length-extend'))
    await userEvent.type(screen.getByLabelText('المدة الجديدة (بالدقائق)'), '60')
    await userEvent.click(screen.getByRole('button', { name: 'تغيير المدة' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.body).toEqual({ mode: 'extend', minutes: 60, scope: 'this' })
  })

  it('"all the remaining lessons in the package" sends scope rest, and names how many', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    await userEvent.click(await screen.findByTestId('length-extend'))
    await userEvent.type(screen.getByLabelText('المدة الجديدة (بالدقائق)'), '45')
    expect(screen.getByTestId('length-scope-rest')).toHaveTextContent('كل الحصص الباقية في الباقة')
    expect(screen.getByTestId('length-scope-rest')).toHaveTextContent('6 حصص كمان')
    await userEvent.click(screen.getByTestId('length-scope-rest'))
    await userEvent.click(screen.getByRole('button', { name: 'تغيير المدة' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.body).toEqual({ mode: 'extend', minutes: 45, scope: 'rest' })
  })

  it('refuses minutes outside the limits, or the same length, on the screen', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByTestId('length-open'))
    await userEvent.click(await screen.findByTestId('length-extend'))
    await userEvent.type(screen.getByLabelText('المدة الجديدة (بالدقائق)'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'تغيير المدة' }))
    expect(await screen.findByText(/اكتب عدد دقائق صحيح/)).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })
})

describe('what a changed lesson shows, and the undo', () => {
  it('a merged lesson: the label with the real numbers, the removed lesson, and the undo', async () => {
    panel = {
      canAct: true,
      children: [child([lesson({
        weight: 2, minutes: 60,
        lengthMarker: { kind: 'merged', weight: 2, minutes: 60, originalMinutes: null, numberFrom: 5, numberTo: 6, total: 20, labelAr: 'حصة مدموجة: الحصة 5 و6 من 20', labelEn: 'Merged lesson: lessons 5 and 6 of 20' },
        lengthChange: { kind: 'merge', scope: null, batchId: 'b-1', changedAt: '2026-12-08T10:00:00Z', mergedLesson: { id: 'l-2', startsAt: '2026-12-15T15:00:00Z' } },
        acts: { count: false, notCount: true, rewrite: true, changeLength: false, undoLength: true },
      })])],
    }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    expect(await screen.findByTestId('length-marker')).toHaveTextContent('حصة مدموجة: الحصة 5 و6 من 20')
    expect(screen.queryByTestId('length-open')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('length-undo'))
    expect(await screen.findByTestId('length-undo-hint')).toHaveTextContent('هترجع الحصة حصة واحدة، والحصة اللي اتدمجت هترجع للجدول.')
    await userEvent.click(screen.getByRole('button', { name: 'تراجع' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.url).toMatch(/\/lessons\/l-1\/length\/undo$/)
  })

  it('an extended lesson: "مدة الحصة: 60 دقيقة بدل 30"; a normal lesson has no label', async () => {
    panel = {
      canAct: true,
      children: [child([
        lesson({
          minutes: 60, originalMinutes: 30,
          lengthMarker: { kind: 'extended', weight: 1, minutes: 60, originalMinutes: 30, numberFrom: null, numberTo: null, total: null, labelAr: 'مدة الحصة: 60 دقيقة بدل 30', labelEn: 'Lesson length: 60 min instead of 30' },
          lengthChange: { kind: 'extend', scope: 'this', batchId: 'b-2', changedAt: '2026-12-08T10:00:00Z', mergedLesson: null },
          acts: { count: false, notCount: true, rewrite: true, changeLength: false, undoLength: true },
        }),
        lesson({ id: 'l-9' }),
      ])],
    }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    const marker = await screen.findByTestId('length-marker')
    expect(marker).toHaveTextContent('مدة الحصة: 60 دقيقة بدل 30')
    expect(screen.getAllByTestId('length-marker')).toHaveLength(1)
    expect(screen.getByTestId('lesson-row-l-9')).not.toHaveTextContent('مدة الحصة:')
  })
})
