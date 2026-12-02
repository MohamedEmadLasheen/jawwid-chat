import { useSession } from '@/core/auth/SessionProvider'
import { useLessonAccess } from '@/features/teachers/hooks'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  payrollApi,
  payrollKeys,
  supervisionDirectoryApi,
  supervisionDirectoryKeys,
  supervisionTimelineApi,
  teacherFileApi,
  teacherFileKeys,
  timelineKeys,
  type NewAdjustment,
  type NewEntry,
  type NewTeacher,
  type PayoutDetails,
  type PayoutMethod,
  type PersonalPatch,
  type SalaryType,
} from './api'

export function useTeacherList(enabled = true) {
  return useQuery({ queryKey: teacherFileKeys.list, queryFn: teacherFileApi.list, enabled, staleTime: 30_000 })
}

/** PD-43: add a teacher; the list refreshes so the new teacher appears. */
export function useAddTeacher() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: NewTeacher) => teacherFileApi.addTeacher(body),
    // The answer holds a sign-in code: never kept once the dialog lets go of it.
    gcTime: 0,
    onSuccess: () => void qc.invalidateQueries({ queryKey: teacherFileKeys.list }),
  })
}

/** PD-43: Give sign-in -- a login, and its first code shown once, for a teacher who has none. */
export function useGiveSignIn(teacherId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (email: string) => teacherFileApi.giveSignIn(teacherId, email),
    gcTime: 0,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teacherFileKeys.detail(teacherId) })
      void qc.invalidateQueries({ queryKey: teacherFileKeys.list })
    },
  })
}

/** PD-43: a new sign-in e-mail; while the login waits, the answer carries a new code (for the Manager and the super admin). */
export function useChangeSignIn(teacherId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { email: string; reason: string }) => teacherFileApi.changeSignIn(teacherId, body),
    gcTime: 0,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teacherFileKeys.detail(teacherId) })
      void qc.invalidateQueries({ queryKey: teacherFileKeys.list })
    },
  })
}

/** PD-43: a new first sign-in code; the answer carries the code only for the Manager and the super admin. */
export function useReissueFirstLogin(teacherId: string) {
  return useMutation({ mutationFn: () => teacherFileApi.reissueFirstLogin(teacherId), gcTime: 0 })
}

/** PD-56 O-3: the teacher's account deletion request (the banner shows a pending one). */
export function useDeletionRequest(teacherId: string) {
  return useQuery({
    queryKey: [...teacherFileKeys.detail(teacherId), 'deletion-request'],
    queryFn: () => teacherFileApi.deletionRequest(teacherId),
    staleTime: 30_000,
    retry: false,
  })
}

/** "Close and delete account": the erasure runs; the file reloads as "Deleted user". */
export function useCompleteDeletionRequest(teacherId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => teacherFileApi.completeDeletionRequest(teacherId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: teacherFileKeys.all }),
  })
}

/** PD-43: what offboarding would meet. Read fresh each time the dialog opens. */
export function useOffboardPreview(teacherId: string) {
  return useQuery({
    queryKey: [...teacherFileKeys.detail(teacherId), 'offboard-preview'],
    queryFn: () => teacherFileApi.offboardPreview(teacherId),
    staleTime: 0,
    gcTime: 0,
  })
}

export function useOffboard(teacherId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { reason: string; cancelOpenLessons?: boolean }) => teacherFileApi.offboard(teacherId, body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: teacherFileKeys.all }),
  })
}

/** PD-43: the super admin brings a teacher back; the answer holds a new first sign-in code. */
export function useReactivate(teacherId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (reason: string) => teacherFileApi.reactivate(teacherId, reason),
    gcTime: 0,
    onSuccess: () => void qc.invalidateQueries({ queryKey: teacherFileKeys.all }),
  })
}

/** PD-43: the history card. Under the file's key, so a change that refreshes the file refreshes it too. */
export function useTeacherHistory(teacherId: string) {
  return useQuery({
    queryKey: [...teacherFileKeys.detail(teacherId), 'history'],
    queryFn: () => teacherFileApi.history(teacherId),
    staleTime: 15_000,
  })
}

export function useTeacherFile(teacherId: string) {
  return useQuery({
    queryKey: teacherFileKeys.detail(teacherId),
    queryFn: () => teacherFileApi.detail(teacherId),
    staleTime: 15_000,
  })
}

function useRefresh(teacherId: string) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: teacherFileKeys.detail(teacherId) })
    void qc.invalidateQueries({ queryKey: teacherFileKeys.list })
    // Complaints, comments and days off are on the timeline too.
    void qc.invalidateQueries({ queryKey: timelineKeys.timeline(teacherId) })
    // PD-26: the Supervision page lists complaints across teachers.
    void qc.invalidateQueries({ queryKey: ['teacher-supervision'] })
  }
}

export function useUpdatePersonal(teacherId: string) {
  const done = useRefresh(teacherId)
  return useMutation({ mutationFn: (body: PersonalPatch) => teacherFileApi.updatePersonal(teacherId, body), onSuccess: done })
}

export function useAddEntry(teacherId: string) {
  const done = useRefresh(teacherId)
  return useMutation({ mutationFn: (body: NewEntry) => teacherFileApi.addEntry(teacherId, body), onSuccess: done })
}

/** The same write, for a teacher chosen in the dialog (the Supervision page, PD-26). */
export function useAddEntryFor() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ teacherId, body }: { teacherId: string; body: NewEntry }) => teacherFileApi.addEntry(teacherId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: teacherFileKeys.all })
      void qc.invalidateQueries({ queryKey: ['teacher-supervision'] })
    },
  })
}

/** PD-11's supervision timeline. A refusal is an answer (the section then does not show), not retried. */
export function useSupervisionTimeline(teacherId: string) {
  return useQuery({
    queryKey: timelineKeys.timeline(teacherId),
    queryFn: () => supervisionTimelineApi.timeline(teacherId),
    staleTime: 15_000,
    retry: false,
  })
}

export function useAddNote(teacherId: string) {
  const done = useRefresh(teacherId)
  return useMutation({ mutationFn: (body: string) => supervisionTimelineApi.addNote(teacherId, body), onSuccess: done })
}

export function useRecordBonus(teacherId: string) {
  const done = useRefresh(teacherId)
  return useMutation({ mutationFn: (reason: string) => supervisionTimelineApi.bonus(teacherId, reason), onSuccess: done })
}

/** PD-18 payroll. Only asked for when the file says `canViewFinance`; never cached across months. */
export function useTeacherFinance(teacherId: string, month: string, enabled: boolean) {
  return useQuery({
    queryKey: payrollKeys.finance(teacherId, month),
    queryFn: () => payrollApi.finance(teacherId, month),
    enabled,
    staleTime: 15_000,
  })
}

function useFinanceRefresh(teacherId: string) {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: payrollKeys.all(teacherId) })
}

export function useSetTerms(teacherId: string) {
  const done = useFinanceRefresh(teacherId)
  return useMutation({
    mutationFn: (body: { effectiveMonth: string; salaryType: SalaryType; currency: string; monthlyAmount?: string; hourlyRate?: string; reason: string }) =>
      payrollApi.setTerms(teacherId, body),
    onSuccess: done,
  })
}

export function useSetPayoutAccount(teacherId: string) {
  const done = useFinanceRefresh(teacherId)
  return useMutation({
    mutationFn: (body: { method: PayoutMethod; details: PayoutDetails; reason: string }) => payrollApi.setPayoutAccount(teacherId, body),
    onSuccess: done,
  })
}

/** The details in clear live only in the mutation's result, in the dialog that asked -- never in the query cache. */
export function useRevealPayoutAccount(teacherId: string) {
  return useMutation({ mutationFn: (reason: string) => payrollApi.revealPayoutAccount(teacherId, reason) })
}

export function useAddAdjustment(teacherId: string) {
  const done = useFinanceRefresh(teacherId)
  return useMutation({ mutationFn: (body: NewAdjustment) => payrollApi.addAdjustment(teacherId, body), onSuccess: done })
}

/** PD-26 amendment: the page's teachers (the caller's) and complaint handlers. */
export function useSupervisionDirectory(enabled = true) {
  return useQuery({ queryKey: supervisionDirectoryKeys.directory, queryFn: supervisionDirectoryApi.directory, enabled, staleTime: 30_000 })
}

/** PD-26 amendment: one teacher's held lessons of the last two weeks, for recording lateness. */
export function useHeldLessons(teacherId: string, kind: 'regular' | 'trial') {
  return useQuery({
    queryKey: supervisionDirectoryKeys.held(teacherId, kind),
    queryFn: () => supervisionDirectoryApi.heldLessons(teacherId, kind),
    enabled: teacherId !== '',
  })
}

/**
 * Whether to LINK a teacher's name to their Teacher File: the super admin and
 * the Teachers department. An Operations supervisor on the Supervision page sees
 * the name only (PD-26 amendment); the server refuses the file either way.
 */
export function useOpensTeacherFiles(): boolean {
  const { staff } = useSession()
  const access = useLessonAccess(Boolean(staff) && staff?.role !== 'super_admin')
  // Until the server answers, no link: a name is never a link the viewer cannot follow.
  return staff?.role === 'super_admin' || access.data?.lessonManager === true
}


/** The super admin deletes (anonymises) a teacher's account now (owner 2026-12-02). */
export function useEraseTeacherAccount(teacherId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (reason: string) => teacherFileApi.eraseAccount(teacherId, reason),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: teacherFileKeys.all })
    },
  })
}
