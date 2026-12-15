import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/core/auth/SessionProvider'
import { ApiError } from '@/core/api/errors'
import { qk } from '@/core/api/queryKeys'
import { useDebounced } from '@/shared/hooks/useDebounced'
import { announcementsApi, type Audience, type ScheduleInput, type LogKind, type LogScope, type RecipientsPage } from './api'

export function useAnnouncementFacts(enabled = true) {
  return useQuery({ queryKey: qk.announcementFacts, queryFn: announcementsApi.facts, staleTime: 60_000, enabled })
}

/** The filter options of the sent log; also the cheapest "may this account open the page" probe (200 only for a supervisor or a department manager). */
export function useLogSenders(enabled = true) {
  return useQuery({ queryKey: qk.announcementSenders, queryFn: announcementsApi.senders, enabled, staleTime: 60_000 })
}

/** Navigation probe: data is present only when the server lets this account into the page. UX only. */
export function useAnnouncementAccess(enabled: boolean) {
  return useQuery({ queryKey: qk.announcementSenders, queryFn: announcementsApi.senders, enabled, staleTime: 5 * 60_000, retry: false })
}

/**
 * What this account may do on the page. The SERVER decides: a supervisor is a fact in the database, not a role.
 * - org: the super admin (no probe, unchanged behaviour): compose + history + all sends.
 * - supervisor: GET /announcements/audience/facts answered `scope: 'supervisor'`: compose for her own students' families + her sends.
 * - operations_manager / teachers_manager: facts answered with that scope: the department manager composes for ALL families / ALL teachers (locked) and reads his department's log.
 * - viewer: facts refused (403) but the log opens: a manager of another department, who reads and never sends.
 * - none: both refused; the page shows the standard forbidden state.
 */
export type AnnouncementMode = 'org' | 'supervisor' | 'operations_manager' | 'teachers_manager' | 'viewer'
export function useAnnouncementMode(): { mode: AnnouncementMode | null; isLoading: boolean; error: unknown; retry: () => void } {
  const { staff } = useSession()
  const owner = staff?.role === 'super_admin'
  const facts = useAnnouncementFacts(!owner)
  const denied = facts.error instanceof ApiError && facts.error.status === 403
  const senders = useLogSenders(!owner && denied)
  if (owner) return { mode: 'org', isLoading: false, error: null, retry: () => undefined }
  const retry = () => void (denied ? senders.refetch() : facts.refetch())
  if (facts.data) return { mode: facts.data.scope === 'org' ? 'org' : facts.data.scope === 'operations_manager' || facts.data.scope === 'teachers_manager' ? facts.data.scope : 'supervisor', isLoading: false, error: null, retry }
  if (!denied) return { mode: null, isLoading: facts.isLoading, error: facts.error, retry }
  if (senders.data) return { mode: 'viewer', isLoading: false, error: null, retry }
  return { mode: null, isLoading: senders.isLoading, error: senders.error, retry }
}

/** Is the caller a supervisor, per the server? Used by the Stories composer to lock the audience. Never decides anything itself. */
export function useIsSupervisor(): boolean {
  const { staff } = useSession()
  const facts = useAnnouncementFacts(staff !== null && staff.role !== 'super_admin')
  return facts.data?.scope === 'supervisor'
}

/**
 * What the Stories composer may address, per the server's word (announcements facts `scope`), never decided here.
 * - all: super admin (no probe), or a manager of another department (facts refused 403, unchanged broadcast).
 * - supervisor / operations_manager: families only. teachers_manager: teachers only.
 * - limited: an admin or coverage account with no learners (facts refused 403): no broadcast audience at all;
 *   the server refuses it with COMM.STORY_AUDIENCE_INVALID too.
 */
export type StoryAudienceMode = 'all' | 'supervisor' | 'operations_manager' | 'teachers_manager' | 'limited' | 'pending'
export function useStoryAudienceMode(): StoryAudienceMode {
  const { staff } = useSession()
  const facts = useAnnouncementFacts(staff !== null && staff.role !== 'super_admin')
  if (!staff || staff.role === 'super_admin') return 'all'
  if (facts.data) return facts.data.scope === 'org' ? 'all' : facts.data.scope
  const denied = facts.error instanceof ApiError && facts.error.status === 403
  if (denied) return staff.role === 'admin' || staff.role === 'coverage' ? 'limited' : 'all'
  return facts.isLoading ? 'pending' : 'all'
}

export function useSentLog(senderId: string, kind: LogKind | '') {
  return useInfiniteQuery({
    queryKey: qk.announcementLog(senderId, kind),
    queryFn: ({ pageParam }) => announcementsApi.log({ senderId, kind, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export type { LogScope }

/** The live count: debounced, keyed on the audience so a chip toggled back is instant. */
export function useAnnouncementEstimate(audience: Audience | null) {
  const key = useDebounced(JSON.stringify(audience), 250)
  const parsed = JSON.parse(key) as Audience | null
  return useQuery({
    queryKey: qk.announcementEstimate(key),
    queryFn: () => announcementsApi.estimate(parsed!),
    enabled: parsed !== null,
    placeholderData: (previous) => previous,
  })
}

/** The schedule preview: the estimate asked with a complete schedule. Debounced like the count. */
export function useSchedulePreview(audience: Audience | null, schedule: ScheduleInput | null) {
  const key = useDebounced(JSON.stringify({ audience, schedule }), 350)
  const parsed = JSON.parse(key) as { audience: Audience | null; schedule: ScheduleInput | null }
  const query = useQuery({
    queryKey: qk.announcementEstimate(`schedule:${key}`),
    queryFn: () => announcementsApi.estimate(parsed.audience!, parsed.schedule!),
    enabled: parsed.audience !== null && parsed.schedule !== null,
    placeholderData: (previous) => previous,
    retry: false,
  })
  // fresh: the data answers the inputs on screen right now (not a previous key, not mid-debounce).
  const fresh = key === JSON.stringify({ audience, schedule }) && parsed.schedule !== null && !query.isPlaceholderData && !query.isError && !query.isFetching
  return { ...query, fresh }
}

export function useScheduledCampaigns() {
  return useQuery({ queryKey: qk.announcementScheduled, queryFn: announcementsApi.scheduled })
}

function useInvalidateAnnouncements() {
  const client = useQueryClient()
  return () => {
    void client.invalidateQueries({ queryKey: qk.announcementList })
    void client.invalidateQueries({ queryKey: qk.announcementScheduled })
    void client.invalidateQueries({ queryKey: qk.announcementLogAll })
  }
}

export function useUpdateAnnouncement() {
  const done = useInvalidateAnnouncements()
  return useMutation({ mutationFn: announcementsApi.update, onSuccess: done })
}

export function useCancelAnnouncement() {
  const done = useInvalidateAnnouncements()
  return useMutation({ mutationFn: announcementsApi.cancel, onSuccess: done, onError: done })
}

export function useCampaigns() {
  return useQuery({ queryKey: qk.announcementList, queryFn: announcementsApi.list })
}

export function useCampaign(id: string | null) {
  return useQuery({
    queryKey: qk.announcement(id ?? 'none'),
    queryFn: () => announcementsApi.get(id!),
    enabled: id !== null,
  })
}

export function useSendTest() {
  return useMutation({ mutationFn: announcementsApi.test })
}

export function useSendAnnouncement() {
  const done = useInvalidateAnnouncements()
  return useMutation({ mutationFn: announcementsApi.send, onSuccess: done })
}

/** Saved audiences / templates: the server returns the caller's own list (shared for the super admin, private for a supervisor). */
export function useSavedSegments() {
  return useQuery({ queryKey: qk.announcementSegments, queryFn: announcementsApi.segments })
}
export function useSavedTemplates() {
  return useQuery({ queryKey: qk.announcementTemplates, queryFn: announcementsApi.templates })
}

function useListMutation<V, R>(key: readonly unknown[], fn: (v: V) => Promise<R>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => void client.invalidateQueries({ queryKey: key }) })
}
export const useSaveSegment = () => useListMutation(qk.announcementSegments, announcementsApi.saveSegment)
export const useRenameSegment = () => useListMutation(qk.announcementSegments, announcementsApi.renameSegment)
export const useDeleteSegment = () => useListMutation(qk.announcementSegments, announcementsApi.deleteSegment)
export const useSaveTemplate = () => useListMutation(qk.announcementTemplates, announcementsApi.saveTemplate)
export const useRenameTemplate = () => useListMutation(qk.announcementTemplates, announcementsApi.renameTemplate)
export const useDeleteTemplate = () => useListMutation(qk.announcementTemplates, announcementsApi.deleteTemplate)

/** Who the audience reaches now, paged. Not cached across openings (every request is an audited pay-type read). */
export function useAudienceRecipients(audience: Audience, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['announcements', 'audience', 'recipients', JSON.stringify(audience)],
    queryFn: ({ pageParam }): Promise<RecipientsPage> => announcementsApi.recipients({ audience, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
    gcTime: 0,
    staleTime: 0,
  })
}
