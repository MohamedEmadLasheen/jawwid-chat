import { useQuery } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { ACADEMY_ZONE } from '@/core/time/academyTime'
import type { FollowupAccess, MonthSummary, TeacherFollowup } from './types'

export const followupApi = {
  access: () => api.get<FollowupAccess>('/teacher-followup/access'),
  month: (month: string) => api.get<MonthSummary>('/teacher-followup/month', { month }),
  teacher: (teacherId: string, month: string) =>
    api.get<TeacherFollowup>(`/teacher-followup/teachers/${encodeURIComponent(teacherId)}`, { month }),
}

const keys = {
  access: ['teacher-followup', 'access'] as const,
  month: (m: string) => ['teacher-followup', 'month', m] as const,
  teacher: (id: string, m: string) => ['teacher-followup', 'teacher', id, m] as const,
}

/** The flag and who may see every teacher. A refusal or an unknown route reads as "off". */
export function useFollowupAccess() {
  const q = useQuery({ queryKey: keys.access, queryFn: followupApi.access, retry: false, staleTime: 5 * 60_000 })
  return {
    isLoading: q.isLoading,
    enabled: q.data?.enabled === true,
    canViewAll: q.data?.enabled === true && q.data.canViewAll === true,
  }
}

export function useMonthSummary(month: string, enabled: boolean) {
  return useQuery({ queryKey: keys.month(month), queryFn: () => followupApi.month(month), enabled, staleTime: 15_000 })
}

export function useTeacherFollowup(teacherId: string, month: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.teacher(teacherId, month),
    queryFn: () => followupApi.teacher(teacherId, month),
    enabled: enabled && !!teacherId,
    staleTime: 15_000,
  })
}

/** The current month in Cairo time (the academy's clock), `YYYY-MM`. */
export function cairoMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: ACADEMY_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}`
}
