import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ArabMarkField, ArabMarkListButton, ArabMarkListDialog } from './ArabMark'

/** PD-92: the Arab mark of a student -- hidden from anyone the server refuses, a quick tick list for one teacher, no pay anywhere. */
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
      return json({ teacher: { id: 't-1', name: 'Teacher One' }, students: [
        { learnerId: 'l-1', name: 'Student One', isArab: marks['l-1'], courseCategory: 'quran' },
        { learnerId: 'l-2', name: 'Student Two', isArab: marks['l-2'], courseCategory: 'arabic_foundation' },
      ] })
    }
    if (/\/student-arab-marks\/learners\/l-1$/.test(url)) return json({ learnerId: 'l-1', isArab: marks['l-1'] })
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

describe('PD-92 the Arab mark', () => {
  it('the tick list shows the teacher\'s students and ticking one sends the mark; no pay is shown', async () => {
    renderWithProviders(<ArabMarkListDialog teacherId="t-1" onClose={() => {}} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    const one = await screen.findByRole('checkbox', { name: /Student One/ })
    const two = await screen.findByRole('checkbox', { name: /Student Two/ })
    expect(one).toBeChecked()
    expect(two).not.toBeChecked()
    await userEvent.click(two)
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ learnerId: 'l-2', isArab: true }))
    expect(document.body.textContent).not.toMatch(/جنيه|EGP|ساعة/)
  })

  it('unticking clears the mark (null), it does not say "not Arab"', async () => {
    renderWithProviders(<ArabMarkListDialog teacherId="t-1" onClose={() => {}} />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await userEvent.click(await screen.findByRole('checkbox', { name: /Student One/ }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ learnerId: 'l-1', isArab: null }))
  })

  it('the single-student field has three plain choices and sets one', async () => {
    renderWithProviders(<ArabMarkField learnerId="l-1" />, { staff: makeStaff({ role: 'manager' }), locale: 'ar' })
    await screen.findByTestId('arab-mark-field')
    await userEvent.click(await screen.findByRole('button', { name: 'غير عربي' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ learnerId: 'l-1', isArab: false }))
  })

  it('nothing is shown to someone the server would refuse', async () => {
    canSet = false
    renderWithProviders(<><ArabMarkField learnerId="l-1" /><ArabMarkListButton teacherId="t-1" onOpen={() => {}} /></>, { staff: makeStaff({ role: 'coverage' }), locale: 'ar' })
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/access'))).toBe(true))
    expect(screen.queryByTestId('arab-mark-field')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(calls.some((c) => /learners\/l-1/.test(c.url))).toBe(false)
  })
})
