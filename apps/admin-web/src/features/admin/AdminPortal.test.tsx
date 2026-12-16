import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { sessionApi, NOT_STAFF_CODE } from '@/core/api/endpoints'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ADMIN_GROUPS, ADMIN_SECTIONS, sectionsInGroup } from './sections'
import { effectiveState } from '@/features/stories/StoriesStudio'
import { chooseOption } from '@/test/select'

/**
 * The super admin's view of the portal.
 *
 * NAVIGATION IS NOT SECURITY, and these tests do not claim it is: every
 * `/admin/*` request is refused server-side for anyone but super_admin (API
 * integration suite `super-admin-bootstrap.spec.ts`). What is asserted here is
 * that the portal tells the truth: every planned section is reachable, an
 * unbuilt one says so instead of looking finished, and every figure on screen
 * came from the API.
 */

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Routes each `/admin/*` path to a body; anything else is a 404. */
function routeFetch(routes: Record<string, unknown>) {
  // `init` is unused here, but naming it types `mock.calls[n][1]` for the assertions.
  return vi.fn(async (url: string, _init?: RequestInit) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    for (const [suffix, body] of Object.entries(routes)) {
      if (path === suffix || path.split('?')[0] === suffix) return jsonResponse(body)
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: 'not found' } }, 404)
  })
}

const NOW = new Date().toISOString()
const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })

const OVERVIEW = {
  organization: { id: 'org', slug: 'qa', displayName: 'QA Academy' },
  accounts: { staff: { active: 2, inactive: 1 }, family: { active: 1, inactive: 0 } },
  staffByRole: { admin: 1, super_admin: 1 },
  teachers: 3,
  families: 7,
  contacts: 9,
  conversationsByType: { direct: 4, student_group: 1 },
  messages: 42,
  storiesByState: { draft: 2, published: 1 },
  generatedAt: NOW,
}

function conversation(over: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'direct',
    state: 'open',
    title: null,
    familyId: 'f1',
    familyName: 'Family One',
    liveMembers: 2,
    lastActivityAt: NOW,
    createdAt: NOW,
    archivedAt: null,
    ...over,
  }
}

const CONVERSATIONS = {
  truncated: false,
  conversations: [
    conversation(),
    conversation({ id: '22222222-2222-4222-8222-222222222222', familyName: 'Family Two', state: 'waiting_on_jawwid' }),
    conversation({ id: '33333333-3333-4333-8333-333333333333', familyName: 'Group Three', type: 'student_group', state: 'resolved', liveMembers: 5 }),
  ],
}

function user(over: Record<string, unknown> = {}) {
  return {
    principalKind: 'staff',
    id: 'owner_o',
    displayName: 'Owner O',
    staffRole: 'super_admin',
    familyId: null,
    isActive: true,
    hasLogin: true,
    accountStatus: 'active',
    lastLoginAt: null,
    createdAt: NOW,
    ...over,
  }
}

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Admin Portal registry and navigation', () => {
  it('registers exactly the twenty-one planned sections, each in a group', () => {
    expect(ADMIN_SECTIONS.map((s) => s.key).sort()).toEqual(
      [
        'academy', 'approvals', 'audit', 'calls', 'conversations', 'dashboard', 'forms', 'instalments', 'integrations',
        'notifications', 'parents', 'payments', 'quality', 'reports', 'settings', 'stories', 'tasks', 'teachers', 'teams', 'users', 'whatsapp',
      ].sort(),
    )
    // Every one has both languages, a purpose and a stated backend status.
    for (const s of ADMIN_SECTIONS) {
      for (const b of [s.label, s.purpose, s.note]) {
        expect(b.en.length).toBeGreaterThan(0)
        expect(b.ar.length).toBeGreaterThan(0)
      }
    }
    expect(ADMIN_GROUPS.flatMap((g) => sectionsInGroup(g.key))).toHaveLength(21)
    // Only the sections with a real endpoint claim to be built: five read-only
    // views -- Reports is the PD-11 teacher statistics (2026-10-19), Instalments
    // lists the instalments recorded in Chat (PD-12 S3, PD-17) -- and those
    // whose controls act: Organization (PD-8), Stories (2026-10-17: the
    // super admin publishes), Calls (PD-13: start, schedule, join),
    // Parents (PD-17: contact information and payments) and Payments (PD-27:
    // receipts to verify, payment settings).
    expect(ADMIN_SECTIONS.filter((s) => s.status === 'read_only').map((s) => s.key).sort()).toEqual(
      ['conversations', 'dashboard', 'instalments', 'reports', 'users'],
    )
    expect(ADMIN_SECTIONS.filter((s) => s.status === 'managed').map((s) => s.key).sort()).toEqual(['calls', 'notifications', 'parents', 'payments', 'settings', 'stories', 'tasks', 'teachers', 'teams'])
  })

  it('every section is reachable from the navigation, and the unbuilt ones are marked', async () => {
    vi.stubGlobal('fetch', routeFetch({}))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/teams' })
    const nav = await screen.findByRole('navigation')

    // Five destinations hold all twenty-one sections plus Chat, (PD-21)
    // Accounts, (PD-29) Materials, (PD-38) the Schedule, (PD-11 T4, PD-16)
    // Trials & new students, Teacher credentials review and (PD-35 B5)
    // Escalations. Below desktop width the drawer lists every one of them, none
    // behind a toggle. (The desktop rail's menus are covered in
    // app/Navigation.test.tsx.)
    // PD-41: plus Certificates under People; PD-48: Lesson audio under More;
    // PD-52: the teacher-records page (Grants & testimonials are its tabs now), under People.
    // PD-59: plus the Sales pipeline, first page of Sales. PD-60: plus Students under People.
    // Plus Team (the staff directory) under People. PD-74: plus Occasions under People.
    expect(within(nav).getAllByRole('link')).toHaveLength(31)
    // PD-57: plus the moderation queue (Reports) under More.
    const inDevelopment = ADMIN_SECTIONS.filter((s) => s.status === 'in_development').length
    expect(within(nav).getAllByText('In development')).toHaveLength(inDevelopment)
  })

  it('has no Dashboard or Tasks in the rail (they are tabs of Today); the academy overview keeps its address', async () => {
    vi.stubGlobal('fetch', routeFetch({}))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/dashboard' })
    const nav = await screen.findByRole('navigation')
    // Its URL still opens the overview; the rail has one Today entry and no Dashboard or Tasks.
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Tasks' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument()
  })

  it('an unbuilt section is an explicit placeholder that requests no data', async () => {
    const fetchMock = routeFetch({})
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/whatsapp' })
    const placeholder = await screen.findByTestId('development-placeholder')
    expect(placeholder).toHaveTextContent('This section is in development.')
    // No table, no figure, no action that could be mistaken for a working one.
    expect(within(placeholder).queryByRole('table')).not.toBeInTheDocument()
    expect(within(placeholder).queryByRole('button')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/admin/'))).toBe(false)
  })

  it('lands the super admin on Conversations', async () => {
    vi.stubGlobal('fetch', routeFetch({}))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Conversations' })).toBeInTheDocument()
  })

  it('no longer claims the account is read-only: it writes since PD-8, and publishes stories', async () => {
    vi.stubGlobal('fetch', routeFetch({}))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/users' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Directory' })).toBeInTheDocument()
    expect(screen.queryByText('Read-only access')).not.toBeInTheDocument()
  })

  // Regression: Sign out used to revoke the session and clear the tokens while
  // the signed-in shell stayed on screen.
  it('Sign out ends the server session, forgets the tokens, and shows the login form', async () => {
    const fetchMock = vi.fn(async (_url: string) => jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/teams' })
    // Sign out lives in the account menu, behind the avatar in the top bar.
    await userEvent.click(await screen.findByRole('button', { name: 'Account' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

    expect(await screen.findByLabelText('Password')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true)
    expect(tokenStore.hasSession()).toBe(false)
  })
})

describe('Dashboard', () => {
  it('shows only figures the API returned, and links what needs attention', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/overview': OVERVIEW, '/admin/conversations': CONVERSATIONS }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/dashboard' })

    expect(await screen.findByText('QA Academy')).toBeInTheDocument()
    expect(screen.getByText('9 family contacts')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    // 2 staff + 3 teachers + 9 contacts
    expect(screen.getByText('14')).toBeInTheDocument()

    const attention = screen.getByRole('region', { name: 'Conversations and stories' })
    const waiting = await within(attention).findByRole('link', { name: /waiting on a reply from us/ })
    expect(waiting).toHaveAttribute('href', '/admin/conversations?state=waiting_on_jawwid')
    expect(within(attention).getByRole('link', { name: /still in draft/ })).toHaveAttribute(
      'href',
      '/admin/stories?state=draft',
    )
  })

  it("shows the manager Dashboard's sections on the Today page, each tile a link, and the inventory stays on its own page (PD-44 PR-8)", async () => {
    vi.stubGlobal(
      'fetch',
      routeFetch({
        '/admin/overview': OVERVIEW,
        '/admin/conversations': CONVERSATIONS,
        '/dashboard/chats': { generatedAt: '2026-10-31T09:00:00.000Z', tiles: [{ key: 'chats.waiting', count: 5, oldestAt: null, capped: false }] },
      }),
    )
    const today = renderWithProviders(<AppRoutes />, { staff: { ...superAdmin, permissions: ['chat.use'] }, route: '/today' })
    const chats = await screen.findByRole('region', { name: 'Chats' })
    expect(await within(chats).findByRole('link', { name: /Chats waiting for our reply/ })).toHaveAttribute('href', '/chat?view=waiting')
    today.unmount()
    // The overview page no longer repeats them: it is the inventory alone.
    renderWithProviders(<AppRoutes />, { staff: { ...superAdmin, permissions: ['chat.use'] }, route: '/admin/dashboard' })
    expect(await screen.findByRole('region', { name: 'Conversations and stories' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Chats' })).not.toBeInTheDocument()
    expect(screen.getByText('QA Academy')).toBeInTheDocument()
  })

  it('says nothing needs attention when nothing does, rather than showing zeros', async () => {
    vi.stubGlobal(
      'fetch',
      routeFetch({
        '/admin/overview': { ...OVERVIEW, storiesByState: { published: 1 } },
        '/admin/conversations': { truncated: false, conversations: [conversation()] },
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/dashboard' })
    expect(await screen.findByText('Nothing needs attention right now.')).toBeInTheDocument()
  })
})

describe('Conversations', () => {
  it('lists conversations with localized type and state, never raw enum values', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/conversations': CONVERSATIONS }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/conversations' })
    expect(await screen.findByText('Family Two')).toBeInTheDocument()
    expect(screen.getAllByText('Waiting on us').length).toBeGreaterThan(0)
    expect(screen.getByText('Student group, 5 members')).toBeInTheDocument()
    expect(screen.queryByText('waiting_on_jawwid')).not.toBeInTheDocument()
    expect(screen.queryByText('direct')).not.toBeInTheDocument()
  })

  it('filters by status from the URL, as the dashboard links to it', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/conversations': CONVERSATIONS }))
    renderWithProviders(<AppRoutes />, {
      staff: superAdmin,
      route: '/admin/conversations?state=waiting_on_jawwid',
    })
    expect(await screen.findByText('Family Two')).toBeInTheDocument()
    expect(screen.queryByText('Family One')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Waiting on us/, pressed: true })).toBeInTheDocument()
  })

  it('searches by name', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/conversations': CONVERSATIONS }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/conversations' })
    await screen.findByText('Family One')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search by name' }), 'group')
    expect(screen.getByText('Group Three')).toBeInTheDocument()
    expect(screen.queryByText('Family One')).not.toBeInTheDocument()
  })

  it('opens a conversation read-only: messages, no composer, and a way to reply in Chat', async () => {
    const id = CONVERSATIONS.conversations[0]!.id
    const fetchMock = routeFetch({
      '/admin/conversations': CONVERSATIONS,
      [`/admin/conversations/${id}/messages`]: {
        messages: [
          {
            id: 'm1', seq: '1', authorKind: 'contact', authorName: 'Parent P', type: 'text',
            visibility: 'customer', moderation: 'published', body: 'Hello from the family',
            deleted: false, attachments: 0, createdAt: NOW,
          },
          {
            id: 'm2', seq: '2', authorKind: 'teacher', authorName: 'Teacher T', type: 'voice',
            visibility: 'customer', moderation: 'pending', body: null,
            deleted: false, attachments: 1, createdAt: NOW,
          },
          {
            id: 'm3', seq: '3', authorKind: 'staff', authorName: 'Admin A', type: 'text',
            visibility: 'customer', moderation: 'published', body: null,
            deleted: true, attachments: 0, createdAt: NOW,
          },
        ],
      },
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: `/admin/conversations?c=${id}` })

    expect(await screen.findByText('Hello from the family')).toBeInTheDocument()
    expect(screen.getByText('Voice message')).toBeInTheDocument()
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument()
    expect(screen.getByText('This message was deleted.')).toBeInTheDocument()
    expect(screen.getByText('This view is read-only.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    // PD-8: the reply happens in the Chat workspace, on the same conversation.
    expect(screen.getByRole('link', { name: 'Reply in Chat' })).toHaveAttribute('href', `/chat/${id}`)
    expect(fetchMock.mock.calls.every(([, init]) => !init || !init.method || init.method === 'GET')).toBe(true)
  })

  it('PD-68: a student group shows each child\'s package and lessons in its details, read-only; a direct chat shows none', async () => {
    const group = CONVERSATIONS.conversations.find((c) => c.type === 'student_group')!
    const direct = CONVERSATIONS.conversations[0]!
    const panel = {
      canAct: true,
      children: [{
        learner: { id: 'k-1', name: 'Child Alpha' },
        package: { lessonsIncluded: 8, lessonsUsed: 3, lessonsLeft: 5, startsOn: '2026-12-01', endsAt: null, endsOn: '2027-01-01', planMonths: 1, state: 'open' },
        apologies: { used: 1, allowance: 2, month: '2026-12' },
        lessons: [],
      }],
    }
    const fetchMock = routeFetch({
      '/admin/conversations': CONVERSATIONS,
      [`/admin/conversations/${group.id}/messages`]: { messages: [] },
      [`/admin/conversations/${direct.id}/messages`]: { messages: [] },
      [`/conversations/${group.id}/lesson-panel`]: panel,
    })
    vi.stubGlobal('fetch', fetchMock)
    const view = renderWithProviders(<AppRoutes />, { staff: superAdmin, route: `/admin/conversations?c=${group.id}` })
    await userEvent.click(await screen.findByRole('button', { name: 'Conversation details' }))
    expect(await screen.findByTestId('lesson-panel')).toBeInTheDocument()
    expect(screen.getByText('You can read this, but not change it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pause|Count it|Do not count it/ })).toBeNull()
    view.unmount()
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: `/admin/conversations?c=${direct.id}` })
    await userEvent.click(await screen.findByRole('button', { name: 'Conversation details' }))
    await screen.findAllByText('Conversation')
    expect(screen.queryByTestId('lesson-panel')).toBeNull()
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes(`${direct.id}/lesson-panel`))).toBe(false)
  })

  it('renders a system message from its { kind, ...facts } body, never the raw JSON', async () => {
    const id = CONVERSATIONS.conversations[0]!.id
    vi.stubGlobal('fetch', routeFetch({
      '/admin/conversations': CONVERSATIONS,
      [`/admin/conversations/${id}/messages`]: {
        messages: [
          {
            id: 's1', seq: '1', authorKind: 'system', authorName: null, type: 'system',
            visibility: 'customer', moderation: 'published', body: '{"kind":"group.created","learner":"Learner L"}',
            deleted: false, attachments: 0, createdAt: NOW,
          },
          {
            id: 's2', seq: '2', authorKind: 'system', authorName: null, type: 'system',
            visibility: 'customer', moderation: 'published', body: '{"kind":"some.future.kind"}',
            deleted: false, attachments: 0, createdAt: NOW,
          },
          // PD-30: a card the system posted carries its own words.
          {
            id: 's3', seq: '3', authorKind: 'system', authorName: null, type: 'card',
            visibility: 'customer', moderation: 'published', body: "⏸️ New lessons for Adam are paused for now. Lessons already booked go ahead, and this chat stays open.",
            deleted: false, attachments: 0, createdAt: NOW,
          },
        ],
      },
    }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: `/admin/conversations?c=${id}` })

    expect(await screen.findByText('Student Group created for Learner L')).toBeInTheDocument()
    expect(screen.getByText('System update')).toBeInTheDocument()
    expect(screen.getByText("⏸️ New lessons for Adam are paused for now. Lessons already booked go ahead, and this chat stays open.")).toBeInTheDocument()
    expect(screen.queryByText(/"kind"/)).not.toBeInTheDocument()
  })
})

describe('Users', () => {
  const USERS = {
    truncated: false,
    users: [
      user(),
      user({ principalKind: 'teacher', id: 't1', displayName: 'Teacher T', staffRole: null }),
      user({
        principalKind: 'contact', id: 'c1', displayName: 'Parent P', staffRole: null, familyId: 'f1',
        isActive: false, hasLogin: false, accountStatus: null,
      }),
    ],
  }

  it('reads the real /admin endpoint with the bearer token', async () => {
    const fetchMock = routeFetch({ '/admin/users': USERS })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/users' })
    expect(await screen.findByRole('button', { name: 'Owner O' })).toBeInTheDocument()
    const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/admin/users'))!
    expect((call[1]?.headers as Record<string, string>)['Authorization']).toBe('Bearer access-1')
  })

  it('filters by kind and status, and shows each user in a read-only sheet', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/users': USERS }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/users' })
    await screen.findByRole('button', { name: 'Owner O' })

    await userEvent.click(screen.getByRole('button', { name: /Teachers/ }))
    expect(screen.getByRole('button', { name: 'Teacher T' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Owner O' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^All/ }))
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'Status' }), 'inactive')
    expect(screen.getByRole('button', { name: 'Parent P' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Owner O' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Parent P' }))
    const sheet = await screen.findByRole('dialog', { name: 'Parent P' })
    expect(within(sheet).getByText('No login')).toBeInTheDocument()
    expect(within(sheet).queryByRole('textbox')).not.toBeInTheDocument()
  })
})

describe('Stories', () => {
  // 2026-10-17: the portal's Stories section is the publishing studio. It reads
  // the publisher's /stories API (the super admin is a publisher now), never the
  // read-only /admin/stories inspection list it replaced.
  it('reads /stories, offers a way to create one, and no longer claims to be read-only', async () => {
    const fetchMock = routeFetch({
      '/stories': {
        stories: [
          {
            id: 's1', kind: 'text', internalName: 'Story one', title: null, body: 'hello', background: 'teal',
            mediaKind: null, mediaUrl: null, mediaDurationMs: null, cta: null, state: 'draft', createdAt: NOW,
            publishedAt: null, expiresAt: null, deletedAt: null, createdBy: 'a', creatorName: 'admin_a',
            audiences: [{ kind: 'segment', refId: null, filter: { who: 'everyone' } }],
            recipientCount: 0, viewCount: 0, ctaTapCount: 0, ctaTapperCount: 0,
          },
        ],
      },
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/stories' })
    expect(await screen.findByRole('link', { name: 'Story one' })).toBeInTheDocument()
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0)
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((u) => /\/api\/v1\/stories\?/.test(u))).toBe(true)
    expect(urls.some((u) => u.includes('/admin/stories'))).toBe(false)
    expect(screen.queryByText(/unsupported for Super Admin by design/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New story' })).toHaveAttribute('href', '/admin/stories/new')
  })

  it('treats a published story past its expiry as expired, because viewers can no longer see it', () => {
    const past = new Date(Date.now() - 60_000).toISOString()
    const future = new Date(Date.now() + 60_000).toISOString()
    expect(effectiveState({ state: 'published', expiresAt: past })).toBe('expired')
    expect(effectiveState({ state: 'published', expiresAt: future })).toBe('published')
    // Since 2026-10-17 a story has no expiry and is live until deleted.
    expect(effectiveState({ state: 'published', expiresAt: null })).toBe('published')
    expect(effectiveState({ state: 'draft', expiresAt: null })).toBe('draft')
  })
})

describe('Arabic', () => {
  it('is the portal in Arabic, right to left, with Arabic plural forms', async () => {
    vi.stubGlobal('fetch', routeFetch({ '/admin/conversations': CONVERSATIONS }))
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/conversations', locale: 'ar' })
    expect(await screen.findByRole('heading', { level: 1, name: 'المحادثات' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
    // Two members is the Arabic dual, not "٢ عضو".
    expect((await screen.findAllByText('مباشرة، عضوان')).length).toBeGreaterThan(0)
    // The top bar speaks Arabic too (its read-only chip is gone since 2026-10-17).
    expect(screen.getAllByText('بوابة الإدارة').length).toBeGreaterThan(0)
    expect(screen.queryByText('وصول للقراءة فقط')).not.toBeInTheDocument()
  })
})

describe('Admin Portal for anyone else', () => {
  it('a manager reaching /admin/* gets the forbidden page, not the section', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({}, 404)))
    renderWithProviders(<AppRoutes />, {
      staff: makeStaff({ role: 'manager' }),
      route: '/admin/users',
    })
    expect(await screen.findByRole('alert')).toHaveTextContent("You don't have permission")
    expect(screen.queryByText('In development')).not.toBeInTheDocument()
    expect(screen.queryByText('Read-only access')).not.toBeInTheDocument()
  })

  it('a valid PARENT login is refused by Admin Web and its new session is ended', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) {
        return jsonResponse({
          tokenType: 'Bearer',
          accessToken: 'parent-access',
          expiresIn: 900,
          refreshToken: 'parent-refresh',
          actor: {
            actorId: 'contact_1',
            kind: 'contact',
            displayName: 'Parent',
            locale: 'ar',
            isActive: true,
            staffRole: null,
            organizationId: 'org',
          },
        })
      }
      return jsonResponse({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)
    tokenStore.clear()

    await expect(sessionApi.login('parent@qa.jawwid.test', 'pw')).rejects.toMatchObject({
      code: NOT_STAFF_CODE,
    })
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/auth/logout'))).toBe(true)
    await waitFor(() => expect(tokenStore.hasSession()).toBe(false))
  })
})
