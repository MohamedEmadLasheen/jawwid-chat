import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption, listOf } from '@/test/select'
import type { ChatConversation } from './chatApi'

/** Staff groups: flag, creation, and management. The API is mocked to the contract; synthetic people only. */

const fakeSocket = {
  connected: true,
  on() {},
  off() {},
  emit() {},
  timeout() {
    return { emitWithAck: async () => ({ ok: true }) }
  },
}
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))
const { ChatPage } = await import('./ChatPage')
const { ConversationInfo } = await import('./ConversationInfo')

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const PEOPLE = [
  { actorId: 's-1', actorKind: 'staff', name: 'Finance Fatma', department: 'المالية', roleLabel: 'مشرف' },
  { actorId: 's-2', actorKind: 'staff', name: 'Ops Omar', department: 'العمليات', roleLabel: null },
  { actorId: 't-1', actorKind: 'teacher', name: 'Teacher Tariq', department: null, roleLabel: null },
]

let enabled = true
let fetchMock: ReturnType<typeof vi.fn>
const calls = (re: RegExp, method: string) =>
  fetchMock.mock.calls.filter(([u, i]) => re.test(String(u)) && ((i as RequestInit)?.method ?? 'GET').toUpperCase() === method)
const body = (c: unknown[]) => JSON.parse(String((c[1] as RequestInit).body))

const GROUP: ChatConversation = {
  id: 'g-1',
  type: 'staff_group',
  familyId: null,
  learnerId: null,
  title: 'Ops team',
  state: 'open',
  needsReply: false,
  lastSeq: '0',
  lastActivityAt: '2026-10-15T10:00:00Z',
  archivedAt: null,
  members: [
    { actorId: 'me', actorKind: 'staff', memberRole: 'admin', isSilent: false, displayName: 'Me Admin', isGroupAdmin: true },
    { actorId: 's-2', actorKind: 'staff', memberRole: 'admin', isSilent: false, displayName: 'Ops Omar', isGroupAdmin: false },
  ],
}

beforeEach(() => {
  enabled = true
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && /\/conversations\/staff-groups\/access$/.test(url)) return json({ enabled })
    if (method === 'GET' && /\/conversations\/staff-groups\/candidates$/.test(url)) return json({ people: PEOPLE })
    if (method === 'GET' && /\/conversations$/.test(url)) return json({ conversations: [{ ...GROUP, members: undefined }] })
    if (method === 'POST' && /\/conversations\/staff-group$/.test(url))
      return json({ ...GROUP, id: 'g-new', title: 'New one' }, 201)
    if (/\/conversations\/g-1\/(title|members|leave)$/.test(url)) return json({ ok: true })
    return json({ error: { code: 'unrouted', message: `${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const renderPage = () =>
  renderWithProviders(
    <Routes>
      <Route path="/chat" element={<ChatPage />} />
      <Route path="/chat/:conversationId" element={<ChatPage />} />
    </Routes>,
    { staff: makeStaff({ id: 'me', role: 'manager' }), route: '/chat' },
  )

const renderInfo = (role: 'manager' | 'super_admin' = 'manager', conv = GROUP) =>
  renderWithProviders(<ConversationInfo c={conv} />, { staff: makeStaff({ id: 'me', role }), route: '/chat/g-1' })

describe('the staff_groups flag', () => {
  it('off: no button, no dialog, and staff groups are not listed', async () => {
    enabled = false
    renderPage()
    await waitFor(() => expect(calls(/staff-groups\/access$/, 'GET').length).toBeGreaterThan(0))
    await waitFor(() => expect(calls(/\/conversations$/, 'GET').length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('new-staff-group')).not.toBeInTheDocument()
    expect(screen.queryByText('Ops team')).not.toBeInTheDocument()
  })

  it('off: the group info panel shows no management', async () => {
    enabled = false
    renderInfo()
    await waitFor(() => expect(calls(/staff-groups\/access$/, 'GET').length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByTestId('staff-group-manage')).not.toBeInTheDocument()
  })

  it('on: the button shows and the group is listed', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'New group' })).toBeInTheDocument()
    expect(await screen.findByText('Ops team')).toBeInTheDocument()
  })
})

describe('creating a staff group', () => {
  async function open() {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'New group' }))
    return screen.findByRole('dialog')
  }

  it('picks people grouped by department, never offers a parent, and posts the right body', async () => {
    const dialog = await open()
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Group name' }), 'Ops team 2')
    const picker = await within(dialog).findByRole('combobox')
    await userEvent.click(picker)
    const labels = within(listOf(picker)).getAllByRole('option').map((o) => o.dataset.value)
    expect(labels).toEqual(['staff:s-2', 'staff:s-1', 'teacher:t-1'])
    expect(within(listOf(picker)).getByText(/Teachers/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Parent|ولي أمر/)).not.toBeInTheDocument()
    await chooseOption(userEvent, picker, 'staff:s-1')
    await chooseOption(userEvent, picker, 'teacher:t-1')
    expect(within(dialog).getAllByTestId('sg-chip-group')).toHaveLength(2)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create group' }))
    await waitFor(() => expect(calls(/staff-group$/, 'POST')).toHaveLength(1))
    expect(body(calls(/staff-group$/, 'POST')[0]!)).toEqual({
      title: 'Ops team 2',
      members: [
        { actorId: 's-1', actorKind: 'staff' },
        { actorId: 't-1', actorKind: 'teacher' },
      ],
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('needs a name and a member', async () => {
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create group' }))
    expect(within(dialog).getByText('Enter a group name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose at least one member.')).toBeInTheDocument()
    expect(calls(/staff-group$/, 'POST')).toHaveLength(0)
  })
})

describe('managing a staff group', () => {
  it('a group admin renames', async () => {
    renderInfo()
    const input = await screen.findByRole('textbox', { name: 'Group name' })
    await userEvent.clear(input)
    await userEvent.type(input, 'Renamed')
    await userEvent.click(screen.getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(calls(/g-1\/title$/, 'PATCH')).toHaveLength(1))
    expect(body(calls(/g-1\/title$/, 'PATCH')[0]!)).toEqual({ title: 'Renamed' })
  })

  it('a group admin adds a member and removes one', async () => {
    renderInfo()
    await userEvent.click(await screen.findByRole('button', { name: 'Add member' }))
    const picker = await screen.findByRole('combobox')
    await userEvent.click(picker)
    // someone already in the group is not offered again
    expect(within(listOf(picker)).queryByText('Ops Omar')).not.toBeInTheDocument()
    await chooseOption(userEvent, picker, 'teacher:t-1')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(calls(/g-1\/members$/, 'POST')).toHaveLength(1))
    expect(body(calls(/g-1\/members$/, 'POST')[0]!)).toMatchObject({ action: 'add', actorId: 't-1', actorKind: 'teacher', memberRole: 'teacher' })
    expect(body(calls(/g-1\/members$/, 'POST')[0]!).reason).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Remove Ops Omar from the group' }))
    await waitFor(() => expect(calls(/g-1\/members$/, 'POST')).toHaveLength(2))
    expect(body(calls(/g-1\/members$/, 'POST')[1]!)).toMatchObject({ action: 'remove', actorId: 's-2', actorKind: 'staff', memberRole: 'admin' })
  })

  it('the super admin manages a group they are not in', async () => {
    renderInfo('super_admin', { ...GROUP, members: GROUP.members!.map((m) => ({ ...m, isGroupAdmin: false })) })
    expect(await screen.findByRole('textbox', { name: 'Group name' })).toBeInTheDocument()
  })

  it('a plain member cannot rename, add or remove, but can leave', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderInfo('manager', { ...GROUP, members: GROUP.members!.map((m) => (m.actorId === 'me' ? { ...m, isGroupAdmin: false } : m)) })
    await screen.findByRole('button', { name: 'Leave group' })
    expect(screen.queryByRole('textbox', { name: 'Group name' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add member' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Remove / })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Leave group' }))
    await waitFor(() => expect(calls(/g-1\/leave$/, 'POST')).toHaveLength(1))
  })
})
