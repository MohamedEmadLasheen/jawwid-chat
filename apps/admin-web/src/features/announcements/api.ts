import { api } from '@/core/api/client'
import type { AudienceFacts, SegmentFilter } from '@/features/stories/api'

/**
 * The Announcements API (docs/communication/announcements-contract.md).
 *
 * The console states an AUDIENCE and a MESSAGE; the server resolves who that
 * is and emits the inbox items and pushes. Nothing here names a recipient, an
 * actor or a URL: a link is a typed screen kind.
 */

export type Audience = SegmentFilter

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

export interface AudienceEstimate {
  matched: number
  reachable: number
  optedIn: number
  willReceive: number
  inboxOnly: number
  excluded: { noDevice: number; optedOut: number; unknownCountry?: number; unknownPlan?: number }
  families: number
}

export interface Campaign {
  id: string
  createdAt: string
  createdBy: { id: string; name: string }
  audience: Audience
  message: { title: Bilingual; body: Bilingual; link?: { kind: LinkKind } }
  linkKind: LinkKind
  status: 'sending' | 'sent'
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

export const announcementsApi = {
  facts: () => api.get<AudienceFacts>('/announcements/audience/facts'),
  estimate: (audience: Audience) => api.post<AudienceEstimate>('/announcements/audience/estimate', { audience }),
  test: (message: AnnouncementMessage) =>
    api.post<{ sent: true; deliveries: number }>('/announcements/test', { message }),
  send: (input: { audience: Audience; message: AnnouncementMessage; idempotencyKey: string }) =>
    api.post<Campaign>('/announcements', input),
  list: () => api.get<Campaign[]>('/announcements', { limit: String(HISTORY_PAGE) }),
  get: (id: string) => api.get<Campaign>(`/announcements/${id}`),
}
