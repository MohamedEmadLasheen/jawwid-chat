import { useQuery } from '@tanstack/react-query'
import { api } from '@/core/api/client'
import { ACADEMY_ZONE } from '@/core/time/academyTime'
import { OUTCOMES, type FollowupAccess, type FollowupItem, type LengthGroup, type MonthSummary, type TeacherFollowup } from './types'

/** The server's one teacher-month, as `GET /teacher-followup/teachers/:id` sends it. */
interface ServerItem {
  id: string
  date: string
  label: string
  status: string | null
  note: string | null
  author: { id: string; name: string } | null
  authorDeleted: boolean
}
interface ServerTeacherMonth {
  month: string
  lessons: Record<string, { groups: LengthGroup[]; total: { classes: number; totalMinutes: number } }>
  lateness: ServerItem[]
  apologies: ServerItem[]
  leaves: ServerItem[]
  complaints: ServerItem[]
  praise: ServerItem[]
  certificates: ServerItem[]
  missing: string[]
}

const item = (i: ServerItem): FollowupItem => ({
  id: i.id,
  date: i.date,
  label: i.label,
  ...(i.status ? { status: i.status } : {}),
  authorName: i.author?.name ?? null,
  authorDeleted: i.authorDeleted,
})

/** The server names the trial bucket `trial`; this page's columns say `trials`. Everything else is the same name. */
export function toTeacherFollowup(s: ServerTeacherMonth): TeacherFollowup {
  const groups = {} as TeacherFollowup['groups']
  for (const o of OUTCOMES) {
    const g = s.lessons[o === 'trials' ? 'trial' : o]
    groups[o] = { byLength: g?.groups ?? [], total: g?.total ?? { classes: 0, totalMinutes: 0 } }
  }
  return {
    month: s.month,
    groups,
    lateness: s.lateness.map(item),
    apologies: s.apologies.map(item),
    leaves: s.leaves.map(item),
    complaints: s.complaints.map(item),
    praise: s.praise.map(item),
    certificates: s.certificates.map(item),
    missing: s.missing,
  }
}

export const followupApi = {
  access: () => api.get<FollowupAccess>('/teacher-followup/access'),
  month: (month: string) => api.get<MonthSummary>('/teacher-followup/month', { month }),
  teacher: async (teacherId: string, month: string) =>
    toTeacherFollowup(await api.get<ServerTeacherMonth>(`/teacher-followup/teachers/${encodeURIComponent(teacherId)}`, { month })),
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
