import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/core/auth/SessionProvider'
import { ApiError } from '@/core/api/errors'
import { applicantApi, applicantKeys, type ApplicantDetail, type MoveBody, type QuestionBody } from './api'

/** Who may open the page: the server's answer (never the role), asked once per sign-in. */
export function useApplicantAccess() {
  const { staff } = useSession()
  return useQuery({ queryKey: applicantKeys.access, queryFn: applicantApi.access, enabled: Boolean(staff), staleTime: 5 * 60_000, retry: false })
}

export function useApplicants(filter: { stage: string; subject: string; audience: string; q: string }) {
  return useQuery({
    queryKey: applicantKeys.list(filter.stage, filter.subject, filter.audience, filter.q),
    queryFn: () => applicantApi.list({ stage: filter.stage || undefined, subject: filter.subject || undefined, audience: filter.audience || undefined, q: filter.q || undefined }),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  })
}

export function useApplicant(id: string) {
  return useQuery({ queryKey: applicantKeys.detail(id), queryFn: () => applicantApi.detail(id), staleTime: 10_000 })
}

/** The applicant a teacher came from, for the Teacher File's card. 404 = none (no card, no retry). */
export function useApplicantOfTeacher(teacherId: string, enabled: boolean) {
  return useQuery({
    queryKey: applicantKeys.byTeacher(teacherId),
    queryFn: async () => {
      try {
        return await applicantApi.byTeacher(teacherId)
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      }
    },
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  })
}

function useSetDetail(id: string) {
  const qc = useQueryClient()
  return (d: ApplicantDetail) => {
    qc.setQueryData(applicantKeys.detail(id), d)
    void qc.invalidateQueries({ queryKey: ['teacher-applications', 'list'] })
  }
}

export function useMoveApplicant(id: string) {
  const set = useSetDetail(id)
  return useMutation({
    mutationFn: (b: MoveBody) => applicantApi.move(id, b),
    // The answer holds a first-login code: never kept once the dialog lets go of it.
    gcTime: 0,
    onSuccess: (d) => {
      const { account: _a, emailed: _e, ...view } = d
      void _a
      void _e
      set(view)
    },
  })
}

export function useAddNote(id: string) {
  const set = useSetDetail(id)
  return useMutation({ mutationFn: (body: string) => applicantApi.addNote(id, body), onSuccess: set })
}

export function useEditMessage(id: string) {
  const set = useSetDetail(id)
  return useMutation({ mutationFn: (v: { body: string; sendEmail: boolean }) => applicantApi.editMessage(id, v.body, v.sendEmail), onSuccess: set })
}

export function useResendMessage(id: string) {
  const set = useSetDetail(id)
  return useMutation({ mutationFn: () => applicantApi.resend(id), onSuccess: set })
}

export function useDisableAccount(id: string) {
  const set = useSetDetail(id)
  return useMutation({ mutationFn: () => applicantApi.disable(id), onSuccess: set })
}

export function useFormQuestions(subject?: string) {
  return useQuery({ queryKey: applicantKeys.form(subject), queryFn: () => applicantApi.form(subject), staleTime: 30_000 })
}

/** PD-98: the subjects with their direct links. */
export function useSubjectForms() {
  return useQuery({ queryKey: applicantKeys.subjectForms, queryFn: applicantApi.subjectForms, staleTime: 30_000 })
}

/** PD-99: add a subject (Arabic and English name); its link and form exist at once. */
export function useCreateSubject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { nameAr: string; nameEn: string }) => applicantApi.createSubject(b),
    onSuccess: (r) => {
      qc.setQueryData(applicantKeys.subjectForms, r)
      void qc.invalidateQueries({ queryKey: applicantKeys.all })
    },
  })
}

export function useFormMutations(subject?: string) {
  const qc = useQueryClient()
  const put = (r: { questions: unknown }) => {
    qc.setQueryData(applicantKeys.form(subject), r)
    void qc.invalidateQueries({ queryKey: applicantKeys.subjectForms })
  }
  return {
    create: useMutation({ mutationFn: (b: QuestionBody) => applicantApi.createQuestion(b, subject), onSuccess: put }),
    update: useMutation({ mutationFn: (v: { id: string; body: QuestionBody }) => applicantApi.updateQuestion(v.id, v.body), onSuccess: put }),
    remove: useMutation({ mutationFn: (id: string) => applicantApi.removeQuestion(id), onSuccess: put }),
    reorder: useMutation({ mutationFn: (order: Array<{ id: string; step: number }>) => applicantApi.reorder(order, subject), onSuccess: put }),
  }
}

export function useSavedTexts() {
  return useQuery({ queryKey: applicantKeys.texts, queryFn: applicantApi.texts, staleTime: 30_000 })
}

export function useSaveText() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { key: string; body: string }) => applicantApi.saveText(v.key, v.body),
    onSuccess: (r) => qc.setQueryData(applicantKeys.texts, r),
  })
}
