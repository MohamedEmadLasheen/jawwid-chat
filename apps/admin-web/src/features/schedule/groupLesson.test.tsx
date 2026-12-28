import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { CalendarLesson, CalendarWindow, Totals } from './api'
import { groupLabel, KIND_LABEL } from './copy'
import { findIssues } from './issues'
import { PALETTE_KEYS } from './palette'
import { groupOf, isGroupLesson, lessonClasses, lessonName } from './Timeline'

/** PD-94: a group lesson is ONE block with its own shape and colour. Synthetic people only. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const totals: Totals = { shiftMinutes: 420, workMinutes: 0, leaveMinutes: 0, bookedMinutes: 60, pausedMinutes: 0, inShiftBookedMinutes: 60, inShiftPausedMinutes: 0, inShiftLeaveMinutes: 0, emptyMinutes: 360, freeMinutes: 0, outsideMinutes: 0 }

const group = (over: Partial<CalendarLesson> = {}): CalendarLesson =>
  ({
    id: 'g-1', teacherId: 't-1', startsAt: '2099-10-26T10:00:00Z', endsAt: '2099-10-26T11:00:00Z', kind: 'group', status: 'active',
    colorKey: 'sky', matches: true, outsideShift: false, learner: null, prospect: null, outcome: null, suspendedFor: null, movedFrom: null,
    group: { id: 'grp-1', name: 'فقه', studentCount: 6 }, ...over,
  }) as CalendarLesson
const priv = (over: Partial<CalendarLesson> = {}): CalendarLesson =>
  ({
    id: 'p-1', teacherId: 't-1', startsAt: '2099-10-26T12:00:00Z', endsAt: '2099-10-26T13:00:00Z', kind: 'regular', status: 'active', colorKey: 'sky',
    matches: true, outsideShift: false, learner: { id: 'k-1', name: 'Child Alpha' }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null, ...over,
  }) as CalendarLesson

const tx = ((p: { en: string; ar: string }) => p.ar) as unknown as Parameters<typeof lessonName>[1]
const txEn = ((p: { en: string; ar: string }) => p.en) as unknown as Parameters<typeof lessonName>[1]
const opts = { miss: false, past: false, clash: false, uncovered: false }

describe('the group block: label and class', () => {
  it('is named "name، N طلاب" and recognised as a group', () => {
    const l = group()
    expect(isGroupLesson(l)).toBe(true)
    expect(groupOf(l)).toEqual({ name: 'فقه', count: 6 })
    expect(lessonName(l, tx, 'ar')).toBe('فقه، 6 طلاب')
    expect(lessonName(l, txEn, 'en')).toBe('فقه, 6 students')
    expect(groupLabel('سيرة', 2, 'ar')).toBe('سيرة، طالبان')
    expect(groupLabel('سيرة', 12, 'ar')).toBe('سيرة، 12 طالبًا')
    expect(KIND_LABEL.group.ar).toBe('حصة جروب')
  })

  it('reads the flat block GET /calendar really sends (group: true, groupName, studentCount)', () => {
    const l = group({ group: true, groupId: 'grp-1', groupName: 'فقه', studentCount: 5 })
    expect(isGroupLesson(l)).toBe(true)
    expect(groupOf(l)).toEqual({ name: 'فقه', count: 5 })
    expect(lessonName(l, tx, 'ar')).toBe('فقه، 5 طلاب')
  })

  it('wears its own colour class: never a supervisor colour, red, orange, pause grey, return blue or the no-colour fill', () => {
    const cls = lessonClasses(group({ colorKey: 'sky' }), opts)
    expect(cls).toContain('sc-lesson--group')
    expect(cls).toContain('sc-c-group')
    for (const k of PALETTE_KEYS) expect(cls).not.toContain(`sc-c-${k}`)
    expect(cls).not.toContain('sc-c-none')
    expect(cls).not.toContain('sc-lesson--clash')
    expect(cls).not.toContain('sc-lesson--ghost')
    expect(cls).not.toContain('sc-lesson--paused')
    // A private lesson keeps its supervisor's colour and has no group class.
    const p = lessonClasses(priv(), opts)
    expect(p).toContain('sc-c-sky')
    expect(p).not.toContain('sc-lesson--group')
  })

  it('the group colour is not any palette colour, red, orange, pause grey or return blue (css)', async () => {
    const fs = await import('node:fs')
    const { PALETTE } = await import('./palette')
    const css = fs.readFileSync('src/features/schedule/schedule.css', 'utf8')
    const fills = [...css.matchAll(/sc-c-group[^{]*\{ --sc-fill: (#[0-9a-f]{6})/g)].map((m) => m[1]!.toLowerCase())
    expect(fills.length).toBe(3) // light, dark by the OS, dark pinned
    const used = new Set(PALETTE_KEYS.flatMap((k) => [PALETTE[k].light.fill, PALETTE[k].dark.fill].map((c) => c.toLowerCase())))
    for (const f of fills) {
      expect(used.has(f)).toBe(false)
      for (const bad of ['#d92d20', '#e8483b', '#e56a00', '#ff9a3d', '#cdd2d6', '#4a5258', '#1565c0', '#3b82e0', '#455a64', '#546e7a']) expect(f).not.toBe(bad)
    }
  })
})

describe('clashes of a group', () => {
  it('is one lesson of the teacher: it clashes with the teacher\'s other lesson, once', () => {
    const g = group()
    const p = priv({ startsAt: '2099-10-26T10:30:00Z', endsAt: '2099-10-26T11:30:00Z' })
    const f = findIssues({ days: [], lessons: [g, p] })
    expect(f.clashing.has(g.id)).toBe(true)
    expect(f.clashing.has(p.id)).toBe(true)
    expect(f.issues.filter((i) => i.kind === 'conflict')).toHaveLength(1)
  })
  it('is orange when a student of the group is busy elsewhere (studentClash), even alone', () => {
    const g = group({ studentClash: true } as Partial<CalendarLesson>)
    const f = findIssues({ days: [], lessons: [g] })
    expect(f.clashing.has(g.id)).toBe(true)
    expect(f.issues).toHaveLength(1)
    expect(f.issues[0]!.kind).toBe('conflict')
  })
  it('without a student clash a lone group lesson is quiet', () => {
    expect(findIssues({ days: [], lessons: [group()] }).clashing.size).toBe(0)
  })
})

const window = (lessons: CalendarLesson[]): CalendarWindow => ({
  zone: 'Africa/Cairo', from: '2099-10-26', to: '2099-10-27', lessonFilter: false,
  teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, category: 'full_shift', zone: 'Africa/Cairo', lessons: 2, matching: 2, totals, utilization: 0.2 }],
  days: [{ teacherId: 't-1', day: '2099-10-26', shift: [['2099-10-26T09:00:00+00:00', '2099-10-26T16:00:00+00:00']], work: [], leave: [], empty: [], free: [] }],
  lessons,
})

describe('the schedule with a group lesson', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      if (/\/lessons\/access$/.test(url)) return json({ lessonManager: true, calendar: true })
      if (/\/lessons\/roster$/.test(url)) return json({ teachers: [], learners: [] })
      if (/\/calendar\/options$/.test(url)) return json({ zone: 'Africa/Cairo', viewer: { staffId: 's', scope: 'academy', canEditShifts: true, canEditColors: true }, palette: [], teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, category: 'full_shift', timezone: 'Africa/Cairo' }], supervisors: [], learners: [] })
      if (/\/calendar\/stats\?/.test(url)) return json({ zone: 'Africa/Cairo', from: '2099-10-26', to: '2099-10-27', lessonFilter: false, teaching: { lessons: 2, bookedMinutes: 120, heldMinutes: 0 }, students: { distinct: 1, trial: 0, paused: 0 }, capacity: { shiftMinutes: 420, inShiftBookedMinutes: 120, inShiftPausedMinutes: 0, inShiftLeaveMinutes: 0, emptyMinutes: 300, outsideMinutes: 0, workMinutes: 0, freeMinutes: 0, utilization: 0.3 }, teachers: window([]).teachers })
      if (/\/calendar\?/.test(url)) return json(window([group(), priv()]))
      if (/\/lessons\/g-1\/group$/.test(url) && (init.method ?? 'GET') === 'GET')
        return json({ group: { id: 'grp-1', name: 'فقه' }, canManage: true, students: [{ learnerId: 'a', name: 'طالب ١', present: null }, { learnerId: 'b', name: 'طالب ٢', present: null, priceKind: 'grant' }] })
      return json({ error: { code: 'unrouted', message: url } }, 404)
    }))
    tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    tokenStore.clear()
  })

  it('a day: one group block with the group name and count, its own class; opening it lists the students and group actions only', async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ role: 'manager' }), locale: 'ar', route: '/schedule?view=day&date=2099-10-26' })
    const grid = await screen.findByRole('table', { name: /.+/ })
    const block = await within(grid).findByRole('button', { name: /فقه، 6 طلاب/ })
    expect(block).toHaveClass('sc-lesson--group', 'sc-c-group')
    expect(block).not.toHaveClass('sc-c-sky')
    expect(within(grid).getAllByRole('button', { name: /فقه/ })).toHaveLength(1)
    await userEvent.click(block)
    const dlg = await screen.findByRole('dialog', { name: /^فقه/ })
    expect(await within(dlg).findByText('طالب ١')).toBeInTheDocument()
    expect(within(dlg).getByText('طالب ٢')).toBeInTheDocument()
    expect(within(dlg).getByText('منحة')).toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: 'معلم بديل' })).toBeInTheDocument()
    expect(within(dlg).getByRole('button', { name: /تأجيل الحصة للجروب كله/ })).toBeInTheDocument()
    // Student-private actions never appear on a group lesson.
    expect(within(dlg).queryByRole('button', { name: /اعتذار|apolog/i })).toBeNull()
    expect(within(dlg).queryByRole('button', { name: /نقل هذه الحصة|Move this lesson/i })).toBeNull()
    expect(within(dlg).queryByRole('button', { name: /إيقاف|Pause/i })).toBeNull()
  })

  describe('on a phone', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: /max-width:\s*767px/.test(query), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    })
    it('the week is still the true grid (days by half-hours), the group a legible box in it', async () => {
      renderWithProviders(<AppRoutes />, { staff: makeStaff({ role: 'manager' }), locale: 'ar', route: '/schedule?view=week&date=2099-10-26' })
      const grid = await screen.findByRole('table', { name: /.+/ })
      expect(document.querySelector('.sc-agenda')).toBeNull()
      const box = await within(grid).findByRole('button', { name: /فقه، 6 طلاب/ })
      expect(box).toHaveClass('sc-lesson--group', 'sc-pwg__lesson')
      expect(box).toHaveTextContent('فقه')
      expect(box).toHaveTextContent('6')
      expect(grid.querySelectorAll('.sc-pwg__free, .sc-pwg__lesson').length).toBeGreaterThan(0)
    })
  })
})
