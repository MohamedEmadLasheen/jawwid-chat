import { api } from '@/core/api/client'
import type { AudienceFacts, SegmentFilter } from '@/features/stories/api'

/**
 * The Announcements API (docs/communication/announcements-contract.md).
 *
 * The console states an AUDIENCE and a MESSAGE; the server resolves who that
 * is and emits the inbox items and pushes. Nothing here names a recipient, an
 * actor or a URL: a link is a typed screen kind.
 */

export type PayType = 'shift' | 'hourly'

/** The Stories filter plus the phase-2 teachers pay type (super admin only; read only to pick the audience). */
export type Audience = SegmentFilter & { payType?: PayType }

export type LinkKind = 'none' | 'open_payments' | 'view_lesson' | 'open_stories' | 'open_calls'
export const LINK_KINDS: readonly LinkKind[] = ['none', 'open_payments', 'view_lesson', 'open_stories', 'open_calls']

export const TITLE_MAX = 80
export const BODY_MAX = 300

export interface Bilingual {
  ar: string
  en: string
}

/** What is sent: a language may be left out (at least one is written). A stored campaign has both keys, '' for a language left out. */
export interface AnnouncementMessage {
  title: Partial<Bilingual>
  body: Partial<Bilingual>
  link?: { kind: LinkKind }
}

export type ScheduleMode = 'now' | 'at' | 'local'

/** The schedule sent to estimate / create / edit (contract, phase 4). Absent = send now. */
export interface ScheduleInput {
  mode: ScheduleMode
  /** mode 'at': ISO with offset. */
  at?: string
  /** mode 'local': date and 24 h time in each recipient's own zone. */
  localDate?: string
  localTime?: string
  acceptQuietShift?: boolean
}

export interface SchedulePreview {
  mode: ScheduleMode
  fireAt: string
  quietShiftNeedsAccept: boolean
  quietHours: { start: string; end: string }
  perZone: Array<{ zone: string; recipients: number; fallback: number }>
  fallbackToCairo: number
  quietShifted: number
  firstDeliveryAt: string | null
  lastDeliveryAt: string | null
}

/** The schedule a stored campaign carries. */
export interface CampaignSchedule {
  mode: ScheduleMode
  at?: string | null
  localDate?: string | null
  localTime?: string | null
  acceptQuietShift?: boolean
  fireAt?: string | null
  firedAt?: string | null
  cancelledAt?: string | null
  cancelledBy?: { id: string; name: string } | string | null
}

export type CampaignStatus = 'scheduled' | 'sending' | 'sent' | 'cancelled' | 'skipped'

export interface AudienceEstimate {
  matched: number
  reachable: number
  optedIn: number
  willReceive: number
  inboxOnly: number
  excluded: { noDevice: number; optedOut: number; unknownCountry?: number; unknownPlan?: number; unknownPayType?: number }
  families: number
  /** Supervisor scope only: families left out because they already got the per-family maximum (3 in 24h). */
  skippedRateLimited?: number
  /** Present when the estimate was asked with a schedule of mode at / local. */
  schedule?: SchedulePreview
}

/** Which authority the server applied: the whole organization (super admin) or the caller's own students' families. */
export type SendScope = 'org' | 'supervisor' | 'operations_manager' | 'teachers_manager'
/** payTypes: super admin only, counts of active teachers by current pay type. */
export type AnnouncementFacts = AudienceFacts & { scope: SendScope; payTypes?: { shift: number; hourly: number; unknown: number } }

export type LogScope = 'org' | 'department' | 'own'
export type LogKind = 'announcement' | 'story'

export interface LogSender {
  id: string
  name: string
}

/** One line of the sent log: an announcement or a published story (docs/communication/announcements-contract.md). */
export interface LogEntry {
  kind: LogKind
  id: string
  at: string
  sender: LogSender
  audience: { targeted: number; families: number | null }
  text: { title: Bilingual; body: Bilingual; storyBody: string | null; mediaKind: string | null }
  counts: Campaign['counts']
  status: CampaignStatus | 'published' | 'expired' | 'deleted'
  /** ISO for a scheduled campaign, else null. */
  sendAt?: string | null
  /** A skipped campaign's reason code, when the server supplies one. */
  reason?: string | null
}

export interface LogPage {
  scope: LogScope
  nextCursor: string | null
  entries: LogEntry[]
}

export const LOG_PAGE = 20

export interface Campaign {
  id: string
  createdAt: string
  createdBy: { id: string; name: string }
  audience: Audience
  message: { title: Bilingual; body: Bilingual; link?: { kind: LinkKind } }
  linkKind: LinkKind
  status: CampaignStatus
  schedule?: CampaignSchedule | null
  preview?: SchedulePreview
  counts: {
    targeted: number
    pushScheduled: number
    pushSent: number
    /** The push provider accepted it; opened or tapped is phase 6. */
    pushDelivered: number
    pushFailed: number
    inboxCreated: number
    read: number
  }
}

export const HISTORY_PAGE = 50

export type SavedScope = 'org' | 'own'
interface SavedBase {
  id: string
  name: string
  scope: SavedScope
  createdBy: { id: string; name: string }
  createdAt: string
  updatedAt: string
}
export interface SavedSegment extends SavedBase {
  audience: Audience
}
export interface SavedTemplate extends SavedBase {
  message: { title: Bilingual; body: Bilingual; link?: { kind: LinkKind } }
  linkKind: LinkKind
}

/** Who the audience reaches now: names and kind only (never pay data, phones or emails). */
export interface RecipientEntry {
  id: string
  name: string
  kind: 'teacher' | 'contact'
}
export interface RecipientsPage {
  total: number
  nextCursor: string | null
  entries: RecipientEntry[]
}
export const RECIPIENTS_PAGE = 50

export const announcementsApi = {
  facts: () => api.get<AnnouncementFacts>('/announcements/audience/facts'),
  estimate: (audience: Audience, schedule?: ScheduleInput) =>
    api.post<AudienceEstimate>('/announcements/audience/estimate', schedule ? { audience, schedule } : { audience }),
  test: (message: AnnouncementMessage) =>
    api.post<{ sent: true; deliveries: number }>('/announcements/test', { message }),
  send: (input: { audience: Audience; message: AnnouncementMessage; idempotencyKey: string; schedule?: ScheduleInput }) =>
    api.post<Campaign>('/announcements', input),
  update: (p: { id: string; message?: AnnouncementMessage; audience?: Audience; schedule?: ScheduleInput }) => {
    const { id, ...body } = p
    return api.patch<Campaign>(`/announcements/${id}`, body)
  },
  cancel: (id: string) => api.post<Campaign>(`/announcements/${id}/cancel`, {}),
  list: () => api.get<Campaign[]>('/announcements', { limit: String(HISTORY_PAGE) }),
  scheduled: () => api.get<Campaign[]>('/announcements', { status: 'scheduled', limit: String(HISTORY_PAGE) }),
  log: (p: { senderId: string; kind: LogKind | ''; cursor?: string }) =>
    api.get<LogPage>('/announcements/log', {
      limit: LOG_PAGE,
      ...(p.senderId ? { senderId: p.senderId } : {}),
      ...(p.kind ? { kind: p.kind } : {}),
      ...(p.cursor ? { cursor: p.cursor } : {}),
    }),
  senders: () => api.get<{ scope: LogScope; senders: LogSender[] }>('/announcements/log/senders'),
  segments: () => api.get<SavedSegment[]>('/announcements/segments'),
  saveSegment: (input: { name: string; audience: Audience }) => api.post<SavedSegment>('/announcements/segments', input),
  renameSegment: (p: { id: string; name: string }) => api.patch<SavedSegment>(`/announcements/segments/${p.id}`, { name: p.name }),
  deleteSegment: (id: string) => api.delete<{ deleted: true }>(`/announcements/segments/${id}`),
  templates: () => api.get<SavedTemplate[]>('/announcements/templates'),
  saveTemplate: (input: { name: string; message: AnnouncementMessage }) => api.post<SavedTemplate>('/announcements/templates', input),
  renameTemplate: (p: { id: string; name: string }) => api.patch<SavedTemplate>(`/announcements/templates/${p.id}`, { name: p.name }),
  deleteTemplate: (id: string) => api.delete<{ deleted: true }>(`/announcements/templates/${id}`),
  recipients: (p: { audience: Audience; cursor?: string }) =>
    api.post<RecipientsPage>('/announcements/audience/recipients', {
      audience: p.audience,
      limit: RECIPIENTS_PAGE,
      ...(p.cursor ? { cursor: p.cursor } : {}),
    }),
  get: (id: string) => api.get<Campaign>(`/announcements/${id}`),
}
