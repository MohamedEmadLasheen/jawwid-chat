import type { Tone } from '@/shared/components/Badge'
import { A } from './copy'

/** One label and tone per announcement status (scheduled, cancelled and skipped came with phase 4). */
export const STATUS_LABEL = {
  scheduled: A.statusScheduled,
  sending: A.statusSending,
  sent: A.statusSent,
  cancelled: A.statusCancelled,
  skipped: A.statusSkipped,
} as const

export const STATUS_TONE: Record<keyof typeof STATUS_LABEL, Tone> = {
  scheduled: 'info',
  sending: 'waiting',
  sent: 'ok',
  cancelled: 'neutral',
  skipped: 'warn',
}
