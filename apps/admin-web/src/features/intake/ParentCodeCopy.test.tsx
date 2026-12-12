import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/utils'
import { ParentCodeCopy, parentCodeMessage } from './ParentCodeCopy'

describe('the parent sign-up code, ready to send on WhatsApp', () => {
  it('the message carries the code and points to "First time? Set up your account" in the app', () => {
    const message = parentCodeMessage('654321')
    expect(message).toContain('654321')
    expect(message).toContain('أول مرة؟ جهّز حسابك')
    expect(message).toContain('نفس البريد الإلكتروني')
  })

  it('copies it with one click', async () => {
    const write = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    renderWithProviders(<ParentCodeCopy code="654321" />)
    await userEvent.click(screen.getByRole('button', { name: 'Copy WhatsApp message' }))
    await waitFor(() => expect(write).toHaveBeenCalledWith(parentCodeMessage('654321')))
    expect(await screen.findByRole('button', { name: 'Message copied' })).toBeInTheDocument()
  })
})
