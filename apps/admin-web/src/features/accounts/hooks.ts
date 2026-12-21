import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { accountKeys, accountsApi, type TaskResolve, type TrialResolve } from './api'

export function useAccounts(q: string, kind: string) {
  return useQuery({ queryKey: accountKeys.list(q, kind), queryFn: () => accountsApi.list(q, kind) })
}

function useInvalidating<V, R>(fn: (v: V) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => client.invalidateQueries({ queryKey: accountKeys.all }),
  })
}

export function useIssueReset() {
  return useInvalidating((v: { id: string; reason: string; signOutEverywhere: boolean }) =>
    accountsApi.issueReset(v.id, v.reason, v.signOutEverywhere),
  )
}

export function useSuspend() {
  return useInvalidating((v: { id: string; reason: string }) => accountsApi.suspend(v.id, v.reason))
}

export function useReactivate() {
  return useInvalidating((v: { id: string; reason: string }) => accountsApi.reactivate(v.id, v.reason))
}

/** PD-73: the preview is read when the dialog opens, never cached across openings. */
export function usePurgePreview(id: string) {
  return useQuery({ queryKey: accountKeys.purge(id), queryFn: () => accountsApi.purgePreview(id), gcTime: 0, staleTime: 0, retry: false })
}

export function usePurge() {
  return useInvalidating((v: { id: string; reason: string; confirmName: string }) =>
    accountsApi.purge(v.id, { reason: v.reason, confirmName: v.confirmName }),
  )
}

/** PD-73: the people a task or a trial chat can be handed to; read once when the first row needs them. */
export function usePurgeTargets(id: string, enabled: boolean) {
  return useQuery({ queryKey: [...accountKeys.purge(id), 'targets'] as const, queryFn: () => accountsApi.purgeTargets(id), enabled, staleTime: 60_000 })
}

/** A resolve action changes what blocks the deletion: the preview is read again when it settles. */
export function useResolveTask(id: string) {
  return useInvalidating((v: TaskResolve) => accountsApi.resolveTask(id, v))
}

export function useResolveTrial(id: string) {
  return useInvalidating((v: TrialResolve) => accountsApi.resolveTrial(id, v))
}
