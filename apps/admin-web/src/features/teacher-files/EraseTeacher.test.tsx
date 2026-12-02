import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { EraseTeacherButton } from './EraseTeacher'
import { FirstLoginCodeDialog } from './AddTeacherDialog'

/**
 * Two teacher-side pieces of the people lifecycle: the super admin deletes (anonymises) a teacher's account, and the
 * first-login code sheet says WHERE a teacher types the code (the app's "I have a first-login code" link, never "Create
 * parent account") with a ready WhatsApp message. Synthetic people only.
 */
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
let fetchMock: ReturnType<typeof vi.fn>
let next: () => Response
beforeEach(() => {
  next = () => json({ deleted: true })
  fetchMock = vi.fn(async () => next())
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})
const owner = makeStaff({ id: 'owner', role: 'super_admin' })

describe('deleting a teacher\'s account', () => {
  it('is offered to the super admin only', () => {
    renderWithProviders(<EraseTeacherButton teacherId="t-1" name="Teacher One" />, { staff: makeStaff({ id: 'm', role: 'manager' }) })
    expect(screen.queryByRole('button', { name: /Delete account/ })).not.toBeInTheDocument()
  })

  it('needs a reason and the confirmation, then sends both', async () => {
    renderWithProviders(<EraseTeacherButton teacherId="t-1" name="Teacher One" />, { staff: owner })
    await userEvent.click(screen.getByRole('button', { name: 'Delete account (erase personal data)' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete Teacher One’s account' })
    const go = within(dialog).getByRole('button', { name: 'Delete account (erase personal data)' })
    expect(go).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason for the change'), 'left the academy')
    expect(go).toBeDisabled() // the confirmation is still missing
    await userEvent.click(within(dialog).getByRole('checkbox'))
    await userEvent.click(go)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0]!
    expect(String(url)).toMatch(/\/teacher-files\/t-1\/deletion-request\/erase$/)
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ reason: 'left the academy', confirm: true })
  })

  it('names each thing still open when the server refuses, and keeps the dialog', async () => {
    next = () => json({ error: { code: 'COMM.TEACHER_FILE_CONFLICT', message: 'x', detail: { blocked: ['future_lessons', 'assigned_learners'] } } }, 409)
    renderWithProviders(<EraseTeacherButton teacherId="t-1" name="Teacher One" />, { staff: owner })
    await userEvent.click(screen.getByRole('button', { name: 'Delete account (erase personal data)' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete Teacher One’s account' })
    await userEvent.type(within(dialog).getByLabelText('Reason for the change'), 'left the academy')
    await userEvent.click(within(dialog).getByRole('checkbox'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete account (erase personal data)' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('lessons ahead')
    expect(alert).toHaveTextContent('students assigned')
  })
})

describe('where a teacher enters the first-login code', () => {
  it('says it goes in the app on the first-login link, not on "Create parent account", and copies a WhatsApp message', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    renderWithProviders(
      <FirstLoginCodeDialog signIn="teacher@example.test" firstLogin={{ code: '123456', expiresAt: '2026-12-05T09:00:00Z', emailed: false }} onClose={() => undefined} />,
      { staff: owner },
    )
    const guide = screen.getByRole('region', { name: 'Where does the code go?' })
    expect(within(guide).getByText(/Jawwid app/)).toBeInTheDocument()
    expect(within(guide).getByText(/Not on “Create parent account”/)).toBeInTheDocument()
    await userEvent.click(within(guide).getByRole('button', { name: 'Copy WhatsApp message' }))
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
    const message = String(write.mock.calls[0]![0])
    expect(message).toContain('123456')
    expect(message).toContain('teacher@example.test')
    expect(message).toContain('تطبيق جَوِّد')
    expect(message).toContain('نسيت كلمة المرور؟ لديّ رمز الدخول الأول أو رمز إعادة التعيين')
    expect(message).not.toContain('http') // a teacher uses the app, not a web address
  })

  it('still says where, with no copy button, when the code went by e-mail only', () => {
    renderWithProviders(
      <FirstLoginCodeDialog signIn="teacher@example.test" firstLogin={{ expiresAt: '2026-12-05T09:00:00Z', emailed: true }} onClose={() => undefined} />,
      { staff: owner },
    )
    const guide = screen.getByRole('region', { name: 'Where does the code go?' })
    expect(within(guide).queryByRole('button', { name: 'Copy WhatsApp message' })).not.toBeInTheDocument()
  })
})
