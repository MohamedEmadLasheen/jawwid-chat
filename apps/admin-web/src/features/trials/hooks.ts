import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { trialKeys, trialsApi } from './api'

export function useTrials() {
  return useQuery({ queryKey: trialKeys.list, queryFn: () => trialsApi.list(), staleTime: 15_000 })
}

export function useProspects() {
  return useQuery({ queryKey: trialKeys.prospects, queryFn: trialsApi.prospects, staleTime: 30_000 })
}

export function useTrialTeachers(enabled: boolean) {
  return useQuery({ queryKey: trialKeys.teachers, queryFn: trialsApi.teachers, staleTime: 60_000, enabled })
}

/** `from` is the first day shown (YYYY-MM-DD); undefined means the academy's today. */
export function useTrialSlots(teacherId: string, duration: number, from?: string) {
  return useQuery({
    queryKey: trialKeys.slots(teacherId, duration, from ?? ''),
    queryFn: () => trialsApi.slots(teacherId, duration, from),
    enabled: teacherId !== '' && duration > 0,
  })
}

export function useTrialGroup(conversationId: string, enabled = true) {
  return useQuery({
    queryKey: trialKeys.group(conversationId),
    queryFn: () => trialsApi.groupContext(conversationId),
    enabled: enabled && conversationId !== '',
    staleTime: 10_000,
    retry: false,
  })
}

export function useNewStudents() {
  // PD-16: refreshed every 15 s, so a parent's sign-up code reaches the supervisor promptly.
  return useQuery({ queryKey: trialKeys.newStudents, queryFn: trialsApi.newStudents, staleTime: 15_000, refetchInterval: 15_000 })
}

/** The New Students numbers. An empty `from`/`to` is the academy's current month; an empty `supervisorId` is every supervisor. */
export function useNewStudentStats(from: string, to: string, supervisorId: string) {
  return useQuery({
    queryKey: trialKeys.newStudentStats(from, to, supervisorId),
    queryFn: () => trialsApi.newStudentStats({ from, to, supervisorId, months: 12 }),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  })
}

/** Every trial action can change the list, the free times and the New Students page: refresh all of them. */
export function useTrialOp<TArgs>(fn: (args: TArgs) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: trialKeys.all })
      void qc.invalidateQueries({ queryKey: ['stats'] })
    },
  })
}

/** PD-45: the booking's location, to pre-fill a NEW subscription form. Missing or refused is simply "no pre-fill". */
export function useSubscriptionPrefill(trialId: string | undefined) {
  return useQuery({
    queryKey: trialKeys.prefill(trialId ?? ''),
    queryFn: () => trialsApi.subscriptionPrefill(trialId!),
    enabled: !!trialId,
    staleTime: 30_000,
    retry: false,
  })
}
