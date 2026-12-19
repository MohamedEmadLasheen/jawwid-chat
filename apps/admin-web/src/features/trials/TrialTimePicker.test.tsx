import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from '@/test/utils'
import { TrialTimePicker, type TrialDayDto } from './TrialTimePicker'

/**
 * Owner, 2026-12-17: a teacher's lesson never closes a time for a trial. A time over one is marked, can still be
 * chosen, and the picker says "المعلم عنده حصة في نفس الوقت". Synthetic times only (fixed 2031 dates).
 */

const DAY: TrialDayDto = {
  date: '2031-03-03',
  dayOff: false,
  usualHours: [],
  busy: [{ startsAt: '2031-03-03T08:00:00Z', endsAt: '2031-03-03T08:30:00Z', kind: 'regular' }],
  times: [
    { startsAt: '2031-03-03T07:30:00Z', free: true },
    { startsAt: '2031-03-03T08:00:00Z', free: false },
  ],
}

function Harness({ onPick }: { onPick: (iso: string) => void }) {
  const [value, setValue] = useState<string | null>(null)
  return (
    <TrialTimePicker
      days={[DAY]}
      onFrom={() => {}}
      value={value}
      onChange={(iso) => { setValue(iso); onPick(iso) }}
      loading={false}
      duration={30}
      label="Free time"
    />
  )
}

describe('the trial time picker over a teacher\'s lesson', () => {
  it('a time with a lesson is not disabled; choosing it says the teacher has a lesson then, in Arabic', async () => {
    const onPick = vi.fn()
    renderWithProviders(<Harness onPick={onPick} />, { locale: 'ar' })
    const busy = document.querySelector<HTMLElement>('[data-slot="2031-03-03T08:00:00Z"]')!
    expect(busy).not.toBeDisabled()
    expect(screen.queryByTestId('teacher-busy-note')).not.toBeInTheDocument()
    await userEvent.click(document.querySelector<HTMLElement>('[data-slot="2031-03-03T07:30:00Z"]')!)
    expect(screen.queryByTestId('teacher-busy-note')).not.toBeInTheDocument()
    await userEvent.click(busy)
    expect(onPick).toHaveBeenLastCalledWith('2031-03-03T08:00:00Z')
    expect(await screen.findByTestId('teacher-busy-note')).toHaveTextContent('المعلم عنده حصة في نفس الوقت')
  })
})
