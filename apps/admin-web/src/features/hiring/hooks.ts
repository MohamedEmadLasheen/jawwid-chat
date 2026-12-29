import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/core/auth/SessionProvider'
import { hiringApi, hiringKeys, type Audience, type HiringDetail, type HiringMoveBody } from './api'

/** Who may open the pages: the server's answer (never the role), asked once per sign-in. */
export function useHiringAccess() {
  const { staff } = useSession()
  return useQuery({ queryKey: hiringKeys.access, queryFn: hiringApi.access, enabled: Boolean(staff), staleTime: 5 * 60_000, retry: false })
}
export function useHiringList(f: { stage: string; job: string; q: string }) {
  return useQuery({
    queryKey: hiringKeys.list(f),
    queryFn: () => hiringApi.list({ stage: f.stage || undefined, job: f.job || undefined, q: f.q || undefined }),
    staleTime: 15_000,
    placeholderData: (p) => p,
  })
}
export const useHiringDetail = (id: string) => useQuery({ queryKey: hiringKeys.detail(id), queryFn: () => hiringApi.detail(id), staleTime: 10_000 })

function useSet(id: string) {
  const qc = useQueryClient()
  return (d: HiringDetail) => {
    qc.setQueryData(hiringKeys.detail(id), d)
    void qc.invalidateQueries({ queryKey: ['hiring', 'list'] })
  }
}
export function useHiringMutations(id: string) {
  const set = useSet(id)
  return {
    move: useMutation({ mutationFn: (b: HiringMoveBody) => hiringApi.move(id, b), onSuccess: (d) => { const { emailed: _e, ...view } = d; void _e; set(view) } }),
    note: useMutation({ mutationFn: (b: string) => hiringApi.addNote(id, b), onSuccess: set }),
    addTask: useMutation({ mutationFn: (b: { taskId?: string; body?: string; dueAt?: string }) => hiringApi.addTask(id, b), onSuccess: set }),
    editMessage: useMutation({ mutationFn: (v: { body: string; sendEmail: boolean }) => hiringApi.editMessage(id, v.body, v.sendEmail), onSuccess: set }),
    resend: useMutation({ mutationFn: () => hiringApi.resend(id), onSuccess: set }),
    evaluate: useMutation({ mutationFn: (b: { opinion?: string; trainingRating?: number | null; trainingNote?: string }) => hiringApi.saveEvaluation(id, b), onSuccess: set }),
    assign: useMutation({ mutationFn: (s: string | null) => hiringApi.assignMeeting(id, s), onSuccess: set }),
    meetingNote: useMutation({ mutationFn: (n: string) => hiringApi.meetingNote(id, n), onSuccess: set }),
  }
}
export const useJobs = () => useQuery({ queryKey: hiringKeys.jobs, queryFn: hiringApi.jobs, staleTime: 15_000 })
export function useSetJobOpen() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (v: { id: string; open: boolean }) => hiringApi.setJobOpen(v.id, v.open), onSuccess: (r) => qc.setQueryData(hiringKeys.jobs, r) })
}
export const useDepartments = () => useQuery({ queryKey: hiringKeys.departments, queryFn: hiringApi.departments, staleTime: 30_000 })
export function useLinkDepartment() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (v: { key: string; departmentId: string | null }) => hiringApi.linkDepartment(v.key, v.departmentId), onSuccess: () => void qc.invalidateQueries({ queryKey: hiringKeys.all }) })
}
export const useTasks = (jobId: string) => useQuery({ queryKey: hiringKeys.tasks(jobId), queryFn: () => hiringApi.tasks(jobId), enabled: Boolean(jobId) })
export function useTaskMutations(jobId: string) {
  const qc = useQueryClient()
  const done = () => void qc.invalidateQueries({ queryKey: hiringKeys.all })
  return {
    create: useMutation({ mutationFn: (b: { title?: string; body: string }) => hiringApi.createTask(jobId, b), onSuccess: done }),
    update: useMutation({ mutationFn: (v: { id: string; body: string; title?: string | null }) => hiringApi.updateTask(v.id, { body: v.body, title: v.title }), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: string) => hiringApi.removeTask(id), onSuccess: done }),
  }
}
export const useHiringForm = (a: Audience) => useQuery({ queryKey: hiringKeys.form(a), queryFn: () => hiringApi.form(a), staleTime: 30_000 })
export function useHiringFormMutations(a: Audience) {
  const qc = useQueryClient()
  const put = (r: unknown) => qc.setQueryData(hiringKeys.form(a), r)
  return {
    create: useMutation({ mutationFn: (b: Parameters<typeof hiringApi.createQuestion>[1]) => hiringApi.createQuestion(a, b), onSuccess: put }),
    update: useMutation({ mutationFn: (v: { id: string; body: Parameters<typeof hiringApi.updateQuestion>[1] }) => hiringApi.updateQuestion(v.id, v.body), onSuccess: put }),
    remove: useMutation({ mutationFn: (id: string) => hiringApi.removeQuestion(id), onSuccess: put }),
  }
}
export const useHiringTexts = () => useQuery({ queryKey: hiringKeys.texts, queryFn: hiringApi.texts, staleTime: 30_000 })
export function useSaveHiringText() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (v: { key: string; body: string }) => hiringApi.saveText(v.key, v.body), onSuccess: (r) => qc.setQueryData(hiringKeys.texts, r) })
}
export const useAssignees = (enabled: boolean) => useQuery({ queryKey: hiringKeys.assignees, queryFn: hiringApi.assignees, enabled, staleTime: 60_000 })
