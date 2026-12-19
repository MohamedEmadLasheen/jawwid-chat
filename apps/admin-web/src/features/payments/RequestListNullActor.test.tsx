import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { renderWithProviders } from '@/test/utils'
import { RequestList } from './PaymentParts'
import type { PaymentRequest } from './api'

/**
 * Production, 2026-12-13: a family's Parent Profile was a blank page. Its
 * instalment had been paid by hand, so the system cancelled the pay link itself
 * and the API sent `cancelled.by: null` (the contract allows it). The page read
 * `cancelled.by.name` and crashed. Nobody is named; the line says it was automatic.
 */
const base: PaymentRequest = {
  id: 'r1',
  purpose: 'instalment',
  label: 'Instalment 1/2',
  status: 'cancelled',
  amountMinor: 20000,
  paidMinor: 0,
  remainingMinor: 20000,
  currency: 'AED',
  child: null,
  instalmentId: 'i1',
  planMonths: null,
  periodStart: null,
  periodEnd: null,
  expiresAt: '2026-12-10T00:00:00.000Z',
  createdAt: '2026-12-03T00:00:00.000Z',
  cancelled: { at: '2026-12-13T15:19:00.000Z', by: null, reason: 'paid by bank transfer' },
}

describe('a payment request the system cancelled', () => {
  it('shows who cancelled it when someone did', () => {
    renderWithProviders(
      <RequestList requests={[{ ...base, cancelled: { at: base.cancelled!.at, by: { id: 's1', name: 'Rehab' }, reason: 'asked' } }]} canCancel={false} onCancel={() => {}} />,
    )
    expect(screen.getByText(/Rehab/)).toBeInTheDocument()
  })

  it('does not crash when nobody did (cancelled.by is null) and says it was automatic', () => {
    renderWithProviders(<RequestList requests={[base]} canCancel={false} onCancel={() => {}} />)
    expect(screen.getByText(/paid by bank transfer/)).toBeInTheDocument()
  })
})
