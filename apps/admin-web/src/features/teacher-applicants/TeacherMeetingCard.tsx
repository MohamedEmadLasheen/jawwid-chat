import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/core/api/errors'
import { applicantApi, applicantKeys, type ApplicantDetail } from './api'

/**
 * PD-96 part 6: the optional لقاء الإدارة of a teacher's application. The owner holds it or assigns someone else; the move on to
 * probation (or skipping the meeting) is the Teachers manager's, as before. Shown only while the application is at that stage.
 */
export function TeacherMeetingCard({ detail }: { detail: ApplicantDetail }) {
  const qc = useQueryClient()
  const meeting = detail.meeting
  const [note, setNote] = useState(meeting?.note ?? '')
  const set = (d: ApplicantDetail) => qc.setQueryData(applicantKeys.detail(detail.id), d)
  const assignees = useQuery({ queryKey: ['teacher-applications', 'assignees'], queryFn: applicantApi.assignees, enabled: meeting?.canAssign === true, staleTime: 60_000 })
  const assign = useMutation({ mutationFn: (s: string | null) => applicantApi.assignMeeting(detail.id, s), onSuccess: set })
  const save = useMutation({ mutationFn: (n: string) => applicantApi.meetingNote(detail.id, n), onSuccess: set })
  if (!meeting || (!meeting.held && !meeting.note)) return null
  const err = assign.error ?? save.error
  return (
    <section className="sheet tap-card" aria-label="لقاء الإدارة">
      <h3 className="tap-step__title">لقاء الإدارة</h3>
      <p className="tap-muted">يعقده: {meeting.assigneeName ?? 'المالك'}</p>
      {meeting.canAssign && (
        <label className="field">
          <span className="field__label">تكليف شخص آخر بإجراء اللقاء</span>
          <select className="input" value={meeting.assigneeId ?? ''} disabled={assign.isPending} onChange={(e) => assign.mutate(e.target.value || null)}>
            <option value="">المالك بنفسه</option>
            {(assignees.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      {meeting.canNote ? (
        <>
          <label className="field">
            <span className="field__label">ملاحظة اللقاء</span>
            <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className="btn btn--sm btn--primary" disabled={!note.trim() || save.isPending} onClick={() => save.mutate(note.trim())}>حفظ الملاحظة</button>
        </>
      ) : meeting.note ? <p className="tap-muted">{meeting.note}</p> : null}
      {err != null && <span className="field__error" role="alert">{err instanceof ApiError && err.message ? err.message : 'تعذّر الحفظ'}</span>}
    </section>
  )
}
