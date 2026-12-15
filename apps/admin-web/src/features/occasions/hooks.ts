import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { occasionsApi, type OccasionKind, type PeopleQuery, type PersonPatch } from './api'

export function useOccasionPeople(query: PeopleQuery) {
  return useInfiniteQuery({
    queryKey: qk.occasionPeople(query.kind, query.q, query.optedOut),
    queryFn: ({ pageParam }) => occasionsApi.people(query, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
  })
}

export function useUpdatePerson() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { kind: OccasionKind; id: string; patch: PersonPatch }) => occasionsApi.update(v.kind, v.id, v.patch),
    onSuccess: () => void client.invalidateQueries({ queryKey: qk.occasionsAll }),
  })
}

export function useUpdateFamily() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { familyId: string; optedOut: boolean; reason?: string }) =>
      occasionsApi.family(v.familyId, { optedOut: v.optedOut, ...(v.reason ? { reason: v.reason } : {}) }),
    onSuccess: () => void client.invalidateQueries({ queryKey: qk.occasionsAll }),
  })
}
