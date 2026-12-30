import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ArabMarkField, ArabMarkListButton, ArabMarkListDialog, ArabMarkSummary } from './ArabMark'

/** PD-93: the Arab mark of a student -- hidden from anyone the server refuses, a quick tick list for one teacher, no pay anywhere. */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let canSet: boolean
let marks: Record<string, boolean | null>
let calls: Array<{ method: string; url: string; body: unknown }>

beforeEach(() => {
  canSet = true
  marks = { 'l-1': true, 'l-2': null }
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (url.endsWith('/student-arab-marks/access')) return json({ canSet })
    if (/\/student-arab-marks\/teachers\/t-1$/.test(url)) {
      const students = [
        { learnerId: 'l-1', name: 'Student One', isArab: marks['l-1'], courseCategory: 'quran', byName: true },
        { learnerId: 'l-2', name: 'Student Two', isArab: marks['l-2'], courseCategory: 'arabic_foundation', byName: false },
        { learnerId: 'l-3', name: 'Student Three', isArab: marks['l-3'] ?? false, courseCategory: 'quran', byName: false },
      ]
      return json({ teacher: { id: 't-1', name: 'Teacher One' },
        summary: { total: students.length, arab: students.filter((x) => x.isArab === true).length, nonArab: students.filter((x) => x.isArab === false).length, unset: students.filter((x) => x.isArab === null).length, byName: students.filter((x) => x.byName).length },
        students })
    }
    if (/\/student-arab-marks\/learners\/l-1$/.test(url)) return json({ learnerId: 'l-1', isArab: marks['l-1'] })
    if (method === 'PUT' && url.endsWith('/student-arab-marks/bulk')) {
      const b = JSON.parse(String(init.body)) as { learnerIds: string[]; isArab: boolean | null }
      for (const id of b.learnerIds) marks[id] = b.isArab
      return json({ requested: b.learnerIds.length, changed: b.learnerIds.length })
    }
    if (method === 'PUT' && url.endsWith('/student-arab-marks')) {
      const b = JSON.parse(String(init.body)) as { learnerId: string; isArab: boolean | null }
      marks[b.learnerId] = b.isArab
      return json(b)
    }
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('PD-93 the Arab mark', () => {
  it('the list shows the teacher\'s students; choosing Arab for one sends that mark; no pay is shown', async () => {
    renderWithProviders(<ArabMarkListDialog teacherId="t-1" onClose={() => {}} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await screen.findByText('Student Two')
    const row = screen.getByText('Student Two').closest('li') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'عربي' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ learnerId: 'l-2', isArab: true }))
    expect(document.body.textContent).not.toMatch(/جنيه|EGP|ساعة/)
  })

  it('the numbers at a glance add up, and tapping one lists exactly those students', async () => {
    renderWithProviders(<ArabMarkListDialog teacherId="t-1" onClose={() => {}} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await screen.findByText('Student Two')
    const stat = (f: string) => document.querySelector(`[data-filter="${f}"] strong`)?.textContent
    expect([stat('all'), stat('arab'), stat('nonArab'), stat('unset'), stat('byName')]).toEqual(['3', '1', '1', '1', '1'])
    await userEvent.click(document.querySelector('[data-filter="unset"]') as HTMLElement)
    expect(screen.queryByText('Student One')).toBeNull()
    expect(screen.getByText('Student Two')).toBeInTheDocument()
    await userEvent.click(document.querySelector('[data-filter="byName"]') as HTMLElement)
    expect(screen.getByText('Student One')).toBeInTheDocument()
    expect(screen.queryByText('Student Two')).toBeNull()
  })

  it('select several (or all shown) then choose once: one bulk call with exactly those students', async () => {
    renderWithProviders(<ArabMarkListDialog teacherId="t-1" onClose={() => {}} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await userEvent.click(await screen.findByRole('checkbox', { name: /Student Two/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Student Three/ }))
    await userEvent.click(screen.getByRole('button', { name: 'تعليم المحدد أعجمي' }))
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/bulk'))?.body).toEqual({ teacherId: 't-1', learnerIds: ['l-2', 'l-3'], isArab: false }))
    await userEvent.click(screen.getByRole('button', { name: 'تحديد كل المعروض' }))
    await userEvent.click(screen.getByRole('button', { name: 'تعليم المحدد عربي' }))
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith('/bulk')).at(-1)?.body).toEqual({ teacherId: 't-1', learnerIds: ['l-1', 'l-2', 'l-3'], isArab: true }))
  })

  it('the summary on the teacher opens the list on the tapped filter and is hidden from anyone refused', async () => {
    const opened: string[] = []
    renderWithProviders(<ArabMarkSummary teacherId="t-1" onOpen={(f) => opened.push(f)} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await userEvent.click(await screen.findByRole('button', { name: /أعاجم/ }))
    expect(opened).toEqual(['nonArab'])
  })

  it('the single-student field has three plain choices and sets one', async () => {
    renderWithProviders(<ArabMarkField learnerId="l-1" />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await screen.findByTestId('arab-mark-field')
    await userEvent.click(await screen.findByRole('button', { name: 'أعجمي' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ learnerId: 'l-1', isArab: false }))
  })

  it('nothing is shown to someone the server would refuse', async () => {
    canSet = false
    renderWithProviders(<><ArabMarkField learnerId="l-1" /><ArabMarkListButton teacherId="t-1" onOpen={() => {}} /><ArabMarkSummary teacherId="t-1" onOpen={() => {}} /></>, { staff: makeStaff({ role: 'coverage' }), locale: 'ar' })
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/access'))).toBe(true))
    expect(screen.queryByTestId('arab-mark-field')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByTestId('arab-mark-summary')).toBeNull()
    expect(calls.some((c) => /learners\/l-1/.test(c.url))).toBe(false)
    expect(calls.some((c) => /teachers\/t-1/.test(c.url))).toBe(false)
  })
})
