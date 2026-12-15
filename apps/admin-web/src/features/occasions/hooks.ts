import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { occasionsApi, settingsApi, type OccasionKind, type OccasionSettings, type TemplateKey, type TemplateLocale, type PeopleQuery, type PersonPatch } from './api'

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

export function useOccasionSettings() {
  return useQuery({ queryKey: qk.occasionSettings, queryFn: settingsApi.get })
}

export function useSetGreetingsEnabled() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (enabled: boolean) => settingsApi.setEnabled(enabled),
    onSuccess: (res) =>
      client.setQueryData<OccasionSettings>(qk.occasionSettings, (old) => (old ? { ...old, enabled: res.enabled } : old)),
  })
}

export function useSaveTemplate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { key: TemplateKey; locale: TemplateLocale; title: string; body: string }) =>
      settingsApi.saveTemplate(v.key, v.locale, { title: v.title, body: v.body }),
    onSuccess: (saved) =>
      client.setQueryData<OccasionSettings>(qk.occasionSettings, (old) =>
        old
          ? { ...old, templates: old.templates.map((t) => (t.key === saved.key && t.locale === saved.locale ? saved : t)) }
          : old,
      ),
  })
}
