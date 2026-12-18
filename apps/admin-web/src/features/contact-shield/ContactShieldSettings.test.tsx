import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ContactShieldCard } from './ContactShieldSettings'
import { contactShieldApi, type ContactShieldSettings } from './api'

const admin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const data: ContactShieldSettings = {
  mode: 'off',
  allowlist: { emails: ['one@example.test'], phones: [] },
  lessonLink: null,
}

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.restoreAllMocks()
  tokenStore.clear()
})

describe('PD-80 settings card', () => {
  it('shows the three modes with a line each and saves the whole thing', async () => {
    const put = vi.spyOn(contactShieldApi, 'put').mockImplementation(async (v) => v)
    renderWithProviders(<ContactShieldCard data={data} />, { staff: admin, locale: 'ar' })
    expect(screen.getByRole('heading', { name: 'حماية بيانات التواصل' })).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(screen.getByText('تُفحص الرسائل وتُسجَّل، لكنها تصل دائمًا.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: /تطبيق/ }))
    await userEvent.type(screen.getByLabelText('أضف بريدًا إلكترونيًا'), 'two@example.test')
    await userEvent.click(screen.getAllByRole('button', { name: 'إضافة' })[0]!)
    await userEvent.type(screen.getByLabelText('أضف رقم هاتف'), '+000 000 0000')
    await userEvent.click(screen.getAllByRole('button', { name: 'إضافة' })[1]!)
    await userEvent.click(screen.getByRole('button', { name: 'حذف: one@example.test' }))
    await userEvent.type(screen.getByLabelText('رابط الحصة'), 'https://example.test/lesson')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith({
        mode: 'enforce',
        allowlist: { emails: ['two@example.test'], phones: ['+000 000 0000'] },
        lessonLink: 'https://example.test/lesson',
      }),
    )
    expect(await screen.findByText('تم الحفظ.')).toBeInTheDocument()
  })

  it('refuses a bad link and a bad e-mail on the client', async () => {
    const put = vi.spyOn(contactShieldApi, 'put').mockImplementation(async (v) => v)
    renderWithProviders(<ContactShieldCard data={data} />, { staff: admin, locale: 'ar' })
    await userEvent.type(screen.getByLabelText('رابط الحصة'), 'nonsense')
    expect(screen.getByText('اكتب رابطًا صحيحًا يبدأ بـ https://')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'حفظ' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('أضف بريدًا إلكترونيًا'), 'bad')
    await userEvent.click(screen.getAllByRole('button', { name: 'إضافة' })[0]!)
    expect(screen.getByText('اكتب بريدًا إلكترونيًا صحيحًا.')).toBeInTheDocument()
    expect(put).not.toHaveBeenCalled()
  })
})
