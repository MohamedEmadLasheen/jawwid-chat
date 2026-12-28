import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import type { TeacherMonthStats } from '@/features/payroll-engine/api'
import { TeacherStats } from './TeacherStats'

const base: TeacherMonthStats = {
  lessonsWithReport: 1, minutesWithReport: 30, trialsSubscribed: 0, trialsNotSubscribed: 0, absences: 0, lateness: 1, apologies: 0,
  disciplineDeductions: 0, disciplineDeductionMinor: 0,
}

describe('a decided deduction with no amount is said out loud in the pay', () => {
  it('shows a plain warning with the count instead of a silent zero', () => {
    renderWithProviders(<TeacherStats stats={{ ...base, disciplineUnpriced: 2 }} currency="EGP" />)
    expect(screen.getByTestId('fh-unpriced')).toHaveTextContent('2 decided deductions have no amount yet')
    expect(screen.getByTestId('fh-unpriced')).toHaveAttribute('role', 'alert')
  })

  it('says nothing when every decided deduction has its amount, or the server does not send the count', () => {
    const { rerender } = renderWithProviders(<TeacherStats stats={{ ...base, disciplineUnpriced: 0 }} currency="EGP" />)
    expect(screen.queryByTestId('fh-unpriced')).not.toBeInTheDocument()
    rerender(<TeacherStats stats={base} currency="EGP" />)
    expect(screen.queryByTestId('fh-unpriced')).not.toBeInTheDocument()
  })
})
