import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { calendarKeys } from '@/features/schedule/api'
import { groupKeys, groupsApi, type AddMember, type CreateGroup, type GroupDetail, type GroupSlot, type MoveBody, type TeacherRate, type UpdateGroup } from './api'

export function useGroups() {
  return useQuery({ queryKey: groupKeys.list({}), queryFn: () => groupsApi.list(), staleTime: 15_000 })
}

export function useGroup(id: string) {
  return useQuery({ queryKey: groupKeys.detail(id), queryFn: () => groupsApi.get(id), staleTime: 10_000 })
}

export function useLearnerOptions() {
  return useQuery({ queryKey: groupKeys.learners, queryFn: groupsApi.learners, staleTime: 60_000 })
}

export function useTeacherOptions() {
  return useQuery({ queryKey: groupKeys.teachers, queryFn: groupsApi.teachers, staleTime: 60_000 })
}

/**
 * The teacher's hourly rate for the group. A 403 means this viewer may not set it: the panel is then not drawn at all
 * (Operations and Sales never see the pay), so the failure is not retried.
 */
export function useTeacherRate(id: string) {
  return useQuery({ queryKey: groupKeys.rate(id), queryFn: () => groupsApi.rate(id), retry: false, staleTime: 60_000 })
}

/** The late-join calculation, read BEFORE the student is added. */
export function useJoinPreview(id: string, learnerId: string, joinOn: string) {
  return useQuery({
    queryKey: groupKeys.joinPreview(id, learnerId, joinOn),
    queryFn: () => groupsApi.joinPreview(id, learnerId, joinOn || undefined),
    enabled: !!learnerId,
    retry: false,
    staleTime: 0,
  })
}

function useRefresh() {
  const qc = useQueryClient()
  return (detail?: GroupDetail) => {
    if (detail?.id) qc.setQueryData(groupKeys.detail(detail.id), detail)
    void qc.invalidateQueries({ queryKey: groupKeys.all })
    // A change of students or times moves blocks on the schedule.
    void qc.invalidateQueries({ queryKey: calendarKeys.all })
  }
}

export function useCreateGroup() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: CreateGroup) => groupsApi.create(b), onSuccess: refresh })
}
export function useUpdateGroup(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: UpdateGroup) => groupsApi.update(id, b), onSuccess: refresh })
}
export function useSetSlots(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (s: GroupSlot[]) => groupsApi.setSlots(id, s), onSuccess: refresh })
}
export function useAddMember(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: AddMember) => groupsApi.addMember(id, b), onSuccess: refresh })
}
export function useRemoveMember(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (learnerId: string) => groupsApi.removeMember(id, learnerId), onSuccess: refresh })
}
export function usePaymentRequest(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: { learnerId: string; lessons?: number }) => groupsApi.paymentRequest(id, b), onSuccess: () => refresh() })
}
export function useMovePreview() {
  return useMutation({ mutationFn: (b: MoveBody) => groupsApi.movePreview(b) })
}
export function useConfirmMove() {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: MoveBody & { extraLessons?: number }) => groupsApi.move(b), onSuccess: () => refresh() })
}
export function useSetRate(id: string) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (b: TeacherRate) => groupsApi.setRate(id, b), onSuccess: () => qc.invalidateQueries({ queryKey: groupKeys.rate(id) }) })
}
export function useAddSubject(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (b: { subject: string; teacherId: string; substituteTeacherId?: string | null; slots: GroupSlot[] }) => groupsApi.addSubject(id, b), onSuccess: refresh })
}
export function useUpdateSubject(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (a: { subjectId: string; body: { subject?: string; teacherId?: string; substituteTeacherId?: string | null; slots?: GroupSlot[] } }) => groupsApi.updateSubject(id, a.subjectId, a.body), onSuccess: refresh })
}
export function useRemoveSubject(id: string) {
  const refresh = useRefresh()
  return useMutation({ mutationFn: (subjectId: string) => groupsApi.removeSubject(id, subjectId), onSuccess: refresh })
}

export function useGroupLessonStudents(lessonId: string) {
  return useQuery({ queryKey: groupKeys.lesson(lessonId), queryFn: () => groupsApi.lessonStudents(lessonId), retry: false })
}
export function useGroupLessonActions(lessonId: string) {
  const refresh = useRefresh()
  const postpone = useMutation({ mutationFn: () => groupsApi.postpone(lessonId), onSuccess: () => refresh() })
  const substitute = useMutation({ mutationFn: (b: { teacherId: string; reason?: string }) => groupsApi.substitute(lessonId, b), onSuccess: () => refresh() })
  return { postpone, substitute }
}
