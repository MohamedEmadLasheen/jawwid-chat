import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { subscriptionKeys } from '@/features/subscriptions/api'
import { subjectKeys, subjectsApi, type NewSubject, type SubjectPackageBody } from './api'

/** The student's subjects. A refusal (not a billing reader, old server) simply yields no data and no section. */
export function useSubjects(learnerId: string, enabled = true) {
  return useQuery({
    queryKey: subjectKeys.learner(learnerId),
    queryFn: () => subjectsApi.list(learnerId),
    enabled: enabled && learnerId !== '',
    retry: false,
    staleTime: 30_000,
  })
}

/** A student who has added subjects: the pickers and names appear only then. */
export function hasAddedSubjects(subjects: readonly { isPrimary: boolean }[] | undefined): boolean {
  return !!subjects && subjects.some((s) => !s.isPrimary)
}

/** Every write re-reads the subjects, the child's subscription and the caches a lock change reaches. */
function useWrite<A>(learnerId: string, fn: (a: A) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: subjectKeys.learner(learnerId) })
      void qc.invalidateQueries({ queryKey: subscriptionKeys.learner(learnerId) })
    },
  })
}

export const useAddSubject = (learnerId: string) => useWrite(learnerId, (b: NewSubject) => subjectsApi.add(learnerId, b))
export const useUpdateSubject = (learnerId: string) =>
  useWrite(learnerId, ({ id, ...body }: { id: string; teacherId?: string; supervisorId?: string | null }) => subjectsApi.update(id, body))
export const useAddSubjectPackage = (learnerId: string) =>
  useWrite(learnerId, ({ id, ...body }: { id: string } & SubjectPackageBody) => subjectsApi.addPackage(id, body))

/** Extra lessons reopen a chat: re-read everything, as the student-level grant does. */
export function useGrantSubjectExtra(learnerId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; lessons: number; reason: string }) => subjectsApi.extraLessons(id, body),
    onSuccess: () => {
      void qc.invalidateQueries()
      void qc.invalidateQueries({ queryKey: subjectKeys.learner(learnerId) })
    },
  })
}
