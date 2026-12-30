import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { arabMarkApi, arabMarkKeys } from './api'

export const useCanSetArabMark = () => useQuery({ queryKey: arabMarkKeys.access, queryFn: arabMarkApi.access, staleTime: 5 * 60_000 })
export const useArabMarkList = (teacherId: string, enabled = true) => useQuery({ queryKey: arabMarkKeys.teacher(teacherId), queryFn: () => arabMarkApi.forTeacher(teacherId), enabled })
export const useLearnerArabMark = (learnerId: string, enabled = true) => useQuery({ queryKey: arabMarkKeys.learner(learnerId), queryFn: () => arabMarkApi.ofLearner(learnerId), enabled })
export function useSetArabMark() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: arabMarkApi.set,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['arab-mark'] }),
  })
}

/** Several students at once from one teacher's list. */
export function useSetManyArabMarks() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: arabMarkApi.setMany,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['arab-mark'] }),
  })
}
