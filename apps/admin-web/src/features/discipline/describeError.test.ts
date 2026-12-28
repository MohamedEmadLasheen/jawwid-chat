import { describe, expect, it } from 'vitest'
import { ApiError } from '@/core/api/errors'
import { describeError } from './copy'

const state = (detail: unknown) =>
  new ApiError({ status: 409, code: 'COMM.DISCIPLINE_STATE', messageEn: 'this lesson already has that violation recorded', messageAr: 'this lesson already has that violation recorded', detail })

describe('discipline describeError', () => {
  it('shows the already-recorded refusal in Arabic, not the server\'s English sentence', () => {
    expect(describeError(state({ reason: 'already_recorded' }), 'ar')).toBe('هذه الحصة سُجّلت عليها هذه المخالفة من قبل.')
    expect(describeError(state({ reason: 'already_recorded' }), 'en')).toBe('This lesson already has that violation recorded.')
  })
  it('keeps the server sentence for a refusal it has no translation for', () => {
    expect(describeError(state(null), 'en')).toBe('this lesson already has that violation recorded')
  })
})
