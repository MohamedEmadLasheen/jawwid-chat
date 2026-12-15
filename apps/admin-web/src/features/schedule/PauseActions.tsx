import { useQuery } from '@tanstack/react-query'
import { ActionDialog } from '@/features/teachers/ActionDialog'
import { opsApi, type SuspensionDto } from '@/features/teachers/opsApi'
import { SUSPENSION_REASON } from '@/features/teachers/opsCopy'
import { useOp } from '@/features/teachers/opsHooks'
import { S, useScheduleText } from './copy'
import { academyToday } from './viewState'

/** The reasons a temporary pause is filed under (the rest of the list is for a permanent stop). */
const PAUSE_REASONS = ['other', 'travel', 'exams', 'health', 'holiday', 'teacher_emergency'] as const

/**
 * Pause one student from the calendar or the student page: the same POST /learners/:id/suspensions as the
 * Teachers desk and the chat panel, so the server decides who may (the Teachers department; a supervisor for
 * their own students), applies the pause to the lessons, and audits it. A refusal is shown as the server says it.
 */
export function PauseStudentDialog({ learner, onClose }: { learner: { id: string; name: string }; onClose: () => void }) {
  const tx = useScheduleText()
  const op = useOp((body: { reason: string; startsOn: string; returnOn: string; note?: string }) =>
    opsApi.suspend(learner.id, { kind: 'temporary', reason: body.reason as never, startsOn: body.startsOn, returnOn: body.returnOn, ...(body.note ? { note: body.note } : {}) }),
  )
  return (
    <ActionDialog
      title={tx(S.pauseStudentFor, { name: learner.name })}
      intro={tx(S.pauseHint)}
      submitLabel={tx(S.pauseSubmit)}
      fields={[
        { key: 'startsOn', label: S.pauseFromDate, type: 'date', required: true, initial: academyToday() },
        { key: 'returnOn', label: S.pauseReturnDate, type: 'date', required: true },
        { key: 'reason', label: S.pauseReasonLabel, type: 'select', initial: 'other', options: PAUSE_REASONS.map((r) => ({ value: r, label: SUSPENSION_REASON[r]! })) },
        { key: 'note', label: S.pauseNoteOptional, type: 'textarea' },
      ]}
      onSubmit={(v) => op.mutateAsync({ reason: v('reason'), startsOn: v('startsOn'), returnOn: v('returnOn'), note: v('note').trim() })}
      onClose={onClose}
    />
  )
}

/** End a pause today: POST /suspensions/:id/end (extend/end share the pause's scope and audit). */
export function ReturnNowDialog({ pauseId, name, onClose }: { pauseId: string; name: string; onClose: () => void }) {
  const tx = useScheduleText()
  const op = useOp(() => opsApi.endSuspension(pauseId))
  return (
    <ActionDialog
      title={tx(S.returnNowFor, { name })}
      intro={tx(S.returnNowHint)}
      submitLabel={tx(S.returnNowSubmit)}
      fields={[]}
      onSubmit={() => op.mutateAsync(undefined)}
      onClose={onClose}
    />
  )
}

/**
 * A student's active temporary pause, for the student page. Read from the pause list; a viewer the server does not
 * answer for sees no pause here and so no "Return now" (the buttons are still refused server-side).
 */
export function useActivePause(learnerId: string): { pause: SuspensionDto | null; ready: boolean } {
  const q = useQuery({
    queryKey: ['lessons-ops', 'suspensions', 'temporary', 'active'],
    queryFn: () => opsApi.suspensions({ kind: 'temporary', status: 'active' }),
    retry: false,
    staleTime: 30_000,
  })
  return { pause: q.data?.suspensions.find((x) => x.learner.id === learnerId) ?? null, ready: !!q.data }
}
