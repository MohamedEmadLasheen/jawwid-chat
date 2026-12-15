import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ActionDialog } from '@/features/teachers/ActionDialog'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { trialsApi } from '@/features/trials/api'
import { BookTrialDialog } from '@/features/trials/TrialsPage'
import { calendarKeys } from './api'
import { S, useScheduleText } from './copy'

/**
 * A trial lesson from the calendar: the same POST /trials/:id/cancel and /reschedule as the Trials page, so the
 * server decides who may (Sales and its Manager, Operations, the Teachers department, the super admin), validates the
 * time and audits it. Sales changes trials only -- never a paid lesson.
 */
export function CancelTrialDialog({ lessonId, name, onClose }: { lessonId: string; name: string; onClose: () => void }) {
  const tx = useScheduleText()
  const qc = useQueryClient()
  return (
    <ActionDialog
      title={tx(S.cancelTrialFor, { name })}
      submitLabel={tx(S.cancelTrialSubmit)}
      fields={[{ key: 'reason', label: S.cancelTrialReason, type: 'textarea', required: true }]}
      onSubmit={async (v) => {
        await trialsApi.cancel(lessonId, v('reason').trim())
        await qc.invalidateQueries({ queryKey: calendarKeys.all })
        await qc.invalidateQueries({ queryKey: ['trials'] })
      }}
      onClose={onClose}
    />
  )
}

export function MoveTrialDialog({ lessonId, onClose }: { lessonId: string; onClose: () => void }) {
  const tx = useScheduleText()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['trials', 'one', lessonId], queryFn: () => trialsApi.get(lessonId), retry: false })
  const close = () => {
    void qc.invalidateQueries({ queryKey: calendarKeys.all })
    onClose()
  }
  if (q.data) return <BookTrialDialog editing={q.data} onClose={close} />
  return (
    <Dialog title={tx(S.moveTrial)} onClose={onClose}>
      <QueryBoundary isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()}>
        <span />
      </QueryBoundary>
    </Dialog>
  )
}
