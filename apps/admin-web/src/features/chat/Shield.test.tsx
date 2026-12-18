import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { ApiError } from '@/core/api/errors'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chatApi, type ChatMessage, type LessonLink } from './chatApi'
import { LessonLinkBar, LessonLinkDialog, ShieldPanel, ShieldText } from './ShieldParts'
import { shieldCopy, isLessonUrl } from './shieldCopy'

const staff = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })
const heldMsg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: 'm1', conversationId: 'c1', seq: '5', authorKind: 'parent', authorId: 'p1', authorDisplayName: 'Parent P', type: 'text',
  body: 'call me on 0000 now', visibility: 'customer', moderation: 'pending', clientMessageId: null, deletedForAll: false,
  createdAt: '2026-12-01T10:00:00Z', attachments: [],
  shield: { state: 'held', notice: 'x', holdId: 'h1', spans: [{ kind: 'phone', start: 11, end: 15 }] },
  ...over,
})

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.restoreAllMocks()
  tokenStore.clear()
})

const conflict = () =>
  new ApiError({ status: 409, code: 'COMM.SHIELD_DECIDED', messageEn: 'decided', messageAr: 'تم' })

describe('PD-80 held message', () => {
  it('marks the detected range with a marker, not colour alone', () => {
    const m = heldMsg()
    renderWithProviders(<ShieldText body={m.body!} spans={m.shield!.spans!} />, { staff, locale: 'ar' })
    const mark = screen.getByTestId('shield-span')
    expect(mark.textContent).toContain('0000')
    expect(mark.textContent).toContain('⚑')
    expect(mark.tagName).toBe('MARK')
  })

  it('shows the Arabic label and the three buttons', () => {
    renderWithProviders(<ShieldPanel message={heldMsg()} />, { staff, locale: 'ar' })
    expect(screen.getByText('رسالة محجوزة - بانتظار قرار الإدارة')).toBeInTheDocument()
    for (const name of ['إرسال', 'رفض', 'رفض مع تحذير']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  })

  it.each([
    ['إرسال', 'release', 'released', 'تم الإرسال'],
    ['رفض', 'reject', 'rejected', 'تم الرفض'],
    ['رفض مع تحذير', 'reject_warn', 'rejected_warned', 'تم الرفض مع تحذير'],
  ] as const)('%s calls the decision once and shows its status', async (name, decision, status, line) => {
    let resolve!: (v: { status: typeof status }) => void
    const spy = vi.spyOn(chatApi, 'shieldDecision').mockReturnValue(new Promise((r) => (resolve = r)))
    renderWithProviders(<ShieldPanel message={heldMsg()} />, { staff, locale: 'ar' })
    const btn = screen.getByRole('button', { name })
    fireEvent.click(btn)
    fireEvent.click(btn)
    // in flight: every button is disabled, no double submit
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('c1', 'm1', decision)
    resolve({ status })
    expect(await screen.findByText(line)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('on 409 says someone else decided and refetches the thread', async () => {
    vi.spyOn(chatApi, 'shieldDecision').mockRejectedValue(conflict())
    const { queryClient } = renderWithProviders(<ShieldPanel message={heldMsg()} />, { staff, locale: 'ar' })
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    fireEvent.click(screen.getByRole('button', { name: 'إرسال' }))
    expect(await screen.findByText(shieldCopy.ar.alreadyDecided)).toBeInTheDocument()
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['chat', 'messages', 'c1'] })
  })

  it('a decided message shows only its status line', () => {
    renderWithProviders(<ShieldPanel message={heldMsg({ shield: { state: 'rejected_warned', notice: 'x' } })} />, { staff, locale: 'ar' })
    expect(screen.getByText('تم الرفض مع تحذير')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('PD-80 lesson link', () => {
  const link: LessonLink = { url: 'https://example.test/lesson', label: 'x', overridden: false }

  it('pins the link with open and copy', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    renderWithProviders(<LessonLinkBar link={link} />, { staff, locale: 'ar' })
    expect(screen.getByText('رابط الحصة')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', link.url)
    fireEvent.click(screen.getByRole('button', { name: 'نسخ الرابط' }))
    expect(write).toHaveBeenCalledWith(link.url)
  })

  it('the override dialog validates, then PUTs the url', async () => {
    const put = vi.spyOn(chatApi, 'setLessonLink').mockResolvedValue({})
    const onClose = vi.fn()
    renderWithProviders(<LessonLinkDialog conversationId="c1" current={link} onClose={onClose} />, { staff, locale: 'ar' })
    const save = screen.getByRole('button', { name: 'حفظ' })
    expect(save).toBeDisabled()
    const input = screen.getByLabelText('الرابط الجديد')
    await userEvent.type(input, 'not a link')
    expect(screen.getByText('اكتب رابطًا صحيحًا يبدأ بـ https://')).toBeInTheDocument()
    expect(save).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, 'https://example.test/own')
    await userEvent.click(save)
    await waitFor(() => expect(put).toHaveBeenCalledWith('c1', 'https://example.test/own'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('isLessonUrl is a light check', () => {
    expect(isLessonUrl('https://example.test/lesson')).toBe(true)
    expect(isLessonUrl('javascript:alert(1)')).toBe(false)
    expect(isLessonUrl('example')).toBe(false)
  })
})
