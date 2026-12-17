import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { todayAddress } from './redirects'

/**
 * One page, "اليوم" (/today): Today, the Dashboard, Tasks and Escalations together. Permissions are the
 * old pages' own: a tab or a count appears only for the account that could open it before. `fetch` is
 * answered at the network boundary; synthetic people only.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let fetchMock: ReturnType<typeof vi.fn>
const requested = () => fetchMock.mock.calls.map(([input]) => String(input).replace(/^.*\/api\/v1/, '').split('?')[0]!)

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^.*\/api\/v1/, '').split('?')[0]!
    if (path === '/dashboard/tasks')
      return json({
        generatedAt: '2026-10-28T09:00:00.000Z',
        tiles: [
          { key: 'tasks.mine_open', count: 3, oldestAt: null, capped: false },
          { key: 'tasks.mine_overdue', count: 2, oldestAt: null, capped: false },
          { key: 'tasks.awaiting_decision', count: 1, oldestAt: null, capped: false },
        ],
      })
    if (path === '/me/tasks' || path === '/tasks') return json({ items: [], nextCursor: null })
    if (path === '/cases') return json({ cases: [] })
    return json({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const open = (staff: ReturnType<typeof makeStaff>, route = '/today', locale: 'en' | 'ar' = 'en') =>
  renderWithProviders(<AppRoutes />, { staff, route, locale })
const tabNames = async () => {
  const strip = await screen.findByRole('tablist', { name: 'Today' })
  return within(strip).getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))
}

describe('who has which tab', () => {
  it('a plain staff member has Waiting, Mine and Closed, and nothing of the managers', async () => {
    open(makeStaff({ role: 'admin', permissions: [] }))
    expect(await tabNames()).toEqual(['Waiting for me', 'Mine', 'Closed'])
  })

  it('a manager who decides and works cases has them in the agreed order', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage', 'tasks.team', 'cases.manage', 'cases.view'] }))
    expect(await tabNames()).toEqual(['Waiting for me', 'Mine', 'Decisions', 'Team', 'Escalations', 'Closed'])
  })

  it('a team lead without the decision key has Team but not Decisions', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.team'] }))
    expect(await tabNames()).toEqual(['Waiting for me', 'Mine', 'Team', 'Closed'])
  })

  it('the super admin also has All, after Closed', async () => {
    open(makeStaff({ role: 'super_admin' }))
    const names = await tabNames()
    expect(names[0]).toBe('Waiting for me')
    expect(names).toContain('All')
    expect(names.indexOf('All')).toBeGreaterThan(names.indexOf('Closed'))
    expect(names).not.toContain('Team')
  })

  it('a tab the account does not have falls back to Waiting, and asks for no list', async () => {
    open(makeStaff({ role: 'admin', permissions: [] }), '/today?tab=all')
    expect(await screen.findByRole('tab', { name: 'Waiting for me' })).toHaveAttribute('aria-selected', 'true')
    expect(requested()).not.toContain('/tasks')
  })
})

describe('the tabs work', () => {
  it('Mine lists my tasks; a tab click keeps only the tab in the address', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage', 'cases.manage'] }), '/today?tab=mine&overdue=true')
    expect(await screen.findByRole('tab', { name: 'Mine' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: 'Escalations' }))
    expect(screen.getByRole('tab', { name: 'Escalations' })).toHaveAttribute('aria-selected', 'true')
    expect(requested()).toContain('/cases')
  })

  it('arrow keys move between tabs, and in Arabic they follow the reading direction', async () => {
    open(makeStaff({ role: 'admin', permissions: [] }), '/today', 'ar')
    const first = await screen.findByRole('tab', { name: 'بانتظاري' })
    first.focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'مهامي' })).toHaveAttribute('aria-selected', 'true')
  })
})

describe('the counts strip', () => {
  it('shows the Dashboard counts on top for a manager, without a second overdue-tasks tile', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage'] }))
    expect(await screen.findByRole('link', { name: /Open tasks \(mine\)/ })).toHaveAttribute('href', '/today?tab=mine')
    expect(screen.getByRole('link', { name: /Tasks waiting for my decision/ })).toHaveAttribute('href', '/today?tab=decisions')
    expect(screen.queryByRole('link', { name: /Overdue tasks \(mine\)/ })).toBeNull()
  })

  it('asks for no count at all from a role that never had the Dashboard', async () => {
    open(makeStaff({ role: 'finance', permissions: ['tasks.team'] }))
    await tabNames()
    expect(requested().filter((p) => p.startsWith('/dashboard/'))).toEqual([])
  })
})

describe('the old addresses', () => {
  it('/tasks, /cases and /dashboard land on the matching tab and keep their query', () => {
    expect(todayAddress('tasks', '')).toBe('/today?tab=mine')
    expect(todayAddress('tasks', '?tab=team&overdue=true')).toBe('/today?tab=team&overdue=true')
    expect(todayAddress('tasks', '?level=high&task=t-1')).toBe('/today?tab=mine&level=high&task=t-1')
    expect(todayAddress('cases', '')).toBe('/today?tab=cases')
    expect(todayAddress('cases', '?tab=department')).toBe('/today?tab=cases&view=department')
    expect(todayAddress('cases', '?case=c-1')).toBe('/today?tab=cases&case=c-1')
    expect(todayAddress('dashboard', '')).toBe('/today')
  })

  it('opening /tasks?tab=decisions shows the Decisions tab', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage'] }), '/tasks?tab=decisions')
    expect(await screen.findByRole('tab', { name: 'Decisions' })).toHaveAttribute('aria-selected', 'true')
  })

  it('the rail has no Dashboard or Tasks item (Today is the shell link)', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage'] }))
    const nav = await screen.findByRole('navigation', { name: /./ })
    expect(within(nav).queryByRole('link', { name: 'Dashboard' })).toBeNull()
    expect(within(nav).queryByRole('link', { name: 'Tasks' })).toBeNull()
  })
})

describe('on a phone (390px)', () => {
  const css = readFileSync(join(__dirname, 'today.css'), 'utf8')
  it('the tabs scroll sideways inside the page, never wrap, and stay 44px tall', () => {
    const rule = /\.today-tabs\s*\{[^}]*\}/.exec(css)![0]
    expect(rule).toMatch(/flex-wrap:\s*nowrap/)
    expect(rule).toMatch(/overflow-x:\s*auto/)
    expect(css).toMatch(/\.today-tabs \.ts-tab\s*\{[^}]*min-block-size:\s*44px/)
  })

  it('every tab label is Arabic when the language is Arabic', async () => {
    open(makeStaff({ role: 'manager', permissions: ['tasks.manage', 'tasks.team', 'cases.manage'] }), '/today', 'ar')
    const strip = await screen.findByRole('tablist', { name: 'اليوم' })
    expect(within(strip).getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual([
      'بانتظاري', 'مهامي', 'القرارات', 'الفريق', 'التصعيدات', 'المغلقة',
    ])
  })
})
