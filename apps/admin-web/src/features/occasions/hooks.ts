import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { occasionsApi, type OccasionKind, type PersonPatch } from './api'

export function useOccasionPerson(kind: OccasionKind, id: string) {
  return useQuery({ queryKey: qk.occasionPerson(kind, id), queryFn: () => occasionsApi.person(kind, id) })
}

export function useUpdateOccasionPerson(kind: OccasionKind, id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: PersonPatch) => occasionsApi.update(kind, id, patch),
    onSuccess: () => void client.invalidateQueries({ queryKey: qk.occasionsAll }),
  })
}
