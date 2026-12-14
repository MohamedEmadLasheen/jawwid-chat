import { describe, expect, it } from 'vitest'
import { SOURCE_LABEL } from './copy'

/**
 * The database allows these sources for a subscription row
 * (chat.learner_subscription_source_check). The page looks the label up by the
 * server's value, so a source with no label used to crash the whole page.
 */
describe('subscription source labels', () => {
  it.each(['payment_request', 'instalment_plan', 'staff', 'backfill', 'carried_over'] as const)('%s has Arabic and English wording', (source) => {
    const label = SOURCE_LABEL[source]
    expect(label.en).toBeTruthy()
    expect(label.ar).toBeTruthy()
  })
})
