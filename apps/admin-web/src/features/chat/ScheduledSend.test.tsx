import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/utils'

const create = vi.fn()
const edit = vi.fn()
const sendNow = vi.fn()
const cancel = vi.fn()
const list = vi.fn()
const upload = vi.fn()
vi.mock('./scheduledMessagesApi', async (orig) => ({
  ...(await orig<typeof import('./scheduledMessagesApi')>()),
  scheduledApi: { list: (...a: unknown[]) => list(...a), create: (...a: unknown[]) => create(...a), edit: (...a: unknown[]) => edit(...a), sendNow: (...a: unknown[]) => sendNow(...a), cancel: (...a: unknown[]) => cancel(...a) },
}))
vi.mock('./chatApi', async (orig) => ({
  ...(await orig<typeof import('./chatApi')>()),
  chatApi: { upload: (...a: unknown[]) => upload(...a) },
}))

const { ScheduleSendDialog, ScheduledListDialog } = await import('./ScheduledSend')

const row = (over: Record<string, unknown> = {}) => ({
  id: 's1', conversationId: 'c1', type: 'text', body: 'see you at five', attachments: [], replyToMessageId: null,
  // 2030-03-05 12:00 UTC = 14:00 in Cairo (UTC+2 in March, before the daylight-saving start).
  sendAt: '2030-03-05T12:00:00.000Z', dueAt: '2030-03-05T12:00:00.000Z', respectQuietHours: false,
  status: 'pending', failureCode: null, sentMessageId: null, createdAt: '2030-03-01T00:00:00.000Z', ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  list.mockResolvedValue([row()])
  create.mockResolvedValue(row())
})

describe('Send later dialog', () => {
  it('sends the chosen CAIRO time as a UTC instant, with the quiet-hours choice', async () => {
    const onScheduled = vi.fn()
    renderWithProviders(
      <ScheduleSendDialog conversationId="c1" draft={{ body: 'hello', files: [], visibility: 'customer', mentions: [] }} onClose={() => {}} onScheduled={onScheduled} />,
    )
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2030-03-05' } })
    fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: '14:00' } })
    await userEvent.click(screen.getByRole('checkbox'))
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))

    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'c1', body: 'hello', sendAt: '2030-03-05T12:00:00.000Z', respectQuietHours: true }))
    await waitFor(() => expect(onScheduled).toHaveBeenCalled())
  })

  it('uploads attachments first, and refuses an empty draft or a past time', async () => {
    upload.mockResolvedValue({ kind: 'image', objectKey: 'k', mimeType: 'image/png', byteSize: 1 })
    const file = new File(['x'], 'a.png', { type: 'image/png' })
    const { unmount } = renderWithProviders(
      <ScheduleSendDialog conversationId="c1" draft={{ body: '', files: [file], visibility: 'customer', mentions: [] }} onClose={() => {}} onScheduled={() => {}} />,
    )
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2030-03-05' } })
    fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: '14:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }))
    await waitFor(() => expect(create).toHaveBeenCalled())
    expect(upload).toHaveBeenCalledWith('c1', file, 'customer')
    expect(create.mock.calls[0]![0].attachments).toHaveLength(1)
    unmount()

    renderWithProviders(<ScheduleSendDialog conversationId="c1" draft={{ body: '  ', files: [], visibility: 'customer', mentions: [] }} onClose={() => {}} onScheduled={() => {}} />)
    expect(screen.getByRole('button', { name: 'Schedule' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2020-01-01' } })
    expect(screen.getByText('Pick a time in the future.')).toBeInTheDocument()
  })
})

describe('Scheduled messages list', () => {
  it('shows my waiting messages in Cairo time and offers edit, send now and cancel', async () => {
    sendNow.mockResolvedValue(row({ status: 'sent' }))
    cancel.mockResolvedValue(row({ status: 'cancelled' }))
    renderWithProviders(<ScheduledListDialog conversationId="c1" onClose={() => {}} />)

    expect(await screen.findByText('see you at five')).toBeInTheDocument()
    expect(screen.getByText(/14:00/)).toBeInTheDocument()
    expect(screen.getByText(/Cairo time/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(sendNow).toHaveBeenCalledWith('s1'))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel message' }))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('s1'))
  })

  it('edits the text and the time (Cairo wall clock back to UTC)', async () => {
    edit.mockResolvedValue(row())
    renderWithProviders(<ScheduledListDialog conversationId="c1" onClose={() => {}} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'changed' } })
    fireEvent.change(screen.getByLabelText(/^Time/), { target: { value: '15:30' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('s1', { body: 'changed', sendAt: '2030-03-05T13:30:00.000Z' }))
  })

  it('a failed one says why and can be dismissed, not sent', async () => {
    list.mockResolvedValue([row({ status: 'failed', failureCode: 'COMM.CONVERSATION_ARCHIVED' })])
    renderWithProviders(<ScheduledListDialog conversationId="c1" onClose={() => {}} />)
    expect(await screen.findByText(/Not sent/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument()
  })
})
