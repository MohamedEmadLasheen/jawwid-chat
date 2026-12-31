import { api, download } from '@/core/api/client'
import type { PackageClosure, PackageExtras, PaymentLock } from '@/features/subscriptions/api'

/**
 * The conversation API Admin Web chats through -- the SAME routes the parent
 * and teacher apps use (`/conversations`, `/conversations/:id/messages`). There
 * is no admin-only copy of a conversation: a parent, a teacher and an admin
 * reading one conversation read one set of rows, and the server decides, per
 * request, what each of them may see and do (staff scope, BR-1, moderation).
 *
 * Shapes mirror apps/api/src/communication/contracts/dto.ts.
 */

export interface ChatMember {
  actorId: string
  actorKind: 'contact' | 'teacher' | 'staff' | string
  memberRole: string
  isSilent: boolean
  displayName: string
  /** Whether the VIEWER may open a 1:1 with this member (server-decided, advisory). */
  canOpenDirect?: boolean
  /** Their profile photo: a signed link for this viewer in this conversation, or null. */
  avatarUrl?: string | null
  /** Staff groups: this member administers the group (rename, add, remove). */
  isGroupAdmin?: boolean
}

/** The viewer's own preferences for a conversation (POST /:id/preferences). */
export interface ChatViewerState {
  pinned: boolean
  /** In the viewer's own Favorites list. Absent from servers that predate it. */
  favorite?: boolean
  /** The viewer's own "mark as unread" (a plain dot); cleared by opening the chat. Absent from servers that predate it. */
  markedUnread?: boolean
  archived: boolean
  mutedUntil: string | null
  /** The viewer's OWN background preset for this chat; null/absent = default. */
  theme?: ChatTheme | null
  /** The viewer's OWN wallpaper photo, signed for them; null/absent = none. */
  wallpaperUrl?: string | null
  /**
   * PD-36: the viewer's own open or unseen mention here. An unseen `summons`
   * puts the row at the very top ("Mentioned"); a `member` mention is an "@"
   * on the row until the chat is opened.
   */
  mention?: ChatViewerMention | null
  /** PD-35, staff: the viewer's open visible seat here (joined by choice); null/absent = none. */
  seat?: { reason: string; joinedAt: string; effective: boolean } | null
}

/** PD-36: the viewer was mentioned here. */
export interface ChatViewerMention {
  mentionId: string
  /** 'summons': asked to step in while not a member. 'member': a highlight and a ping. */
  kind: 'member' | 'summons'
  /** 'pending' (a summons waiting for an answer) or 'notified' (a member's). */
  state: string
  mentionedById: string
  at: string
  seen: boolean
  expiresAt: string | null
}

/** PD-36: someone asked in who is not a member -- the top of Group Info. */
export interface ChatSummoned {
  mentionId: string
  actorId: string
  displayName: string
  staffRole: string
  /** 'pending': asked in and waiting. */
  state: string
  mentionedById: string
  mentionedByName: string | null
  at: string
  expiresAt: string | null
}

/** PD-36: an "@..." chip in a message, by UTF-16 offset into `body`. */
export interface ChatMention {
  start: number
  length: number
  actorId: string | null
  role: 'supervisor' | 'admin' | null
}

/** PD-36: who the @ picker offers -- exactly who a send would accept. */
export interface MentionCandidates {
  people: Array<{ actorId: string; actorKind: string; displayName: string; staffRole: string | null; isMember: boolean }>
  roles: Array<'supervisor' | 'admin'>
}


/** PD-35: a group of one of the viewer's teachers that they may join. Never its messages. */
export interface SeatCandidate {
  conversationId: string
  type: string
  title: string | null
  teacher: { id: string; name: string }
  learners: string[]
  lastActivityAt: string | null
  /** 'none' = may join; 'seated' = joined (may leave); 'member' = a member in their own right. */
  membership: 'none' | 'seated' | 'member'
}

/** The eight background presets (the server's CHAT_THEMES). */
export const CHAT_THEMES = ['lagoon', 'sand', 'rose', 'sky', 'lilac', 'olive', 'slate', 'dusk'] as const
export type ChatTheme = (typeof CHAT_THEMES)[number]

/** A list-row preview; `text` is null for media, system events and deletions. */
export interface ChatLastMessage {
  seq: string | null
  type: string
  text: string | null
  systemKind: string | null
  /** A card's kind ('call_scheduled', 'lesson_moved', ...); absent on other messages and from older servers. */
  cardKind?: string | null
  authorKind: string
  authorId: string | null
  deleted: boolean
  createdAt: string
  /** PD-80, staff only: the newest message is held by the contact shield; `text` is null. */
  held?: true
  /** PD-90: the newest message is a sticker: the row says "Sticker". */
  sticker?: boolean
}

/** PD-80: the lesson link pinned in a family or lesson chat; `overridden` = this chat has its own. */
export interface LessonLink {
  url: string
  label: string
  overridden: boolean
}

export interface ChatConversation {
  /** PD-80: the pinned lesson link, for every member; null / absent when the academy has none. */
  lessonLink?: LessonLink | null
  id: string
  type: 'direct' | 'student_group' | 'class_group' | 'family_group' | string
  familyId: string | null
  learnerId: string | null
  title: string | null
  state: string
  needsReply: boolean
  lastSeq: string
  lastActivityAt: string
  archivedAt: string | null
  members?: ChatMember[]
  /** DEC-25: live members. Sender names show only above two; absent means "not sent" and the old rule applies. */
  memberCount?: number
  learner?: { id: string; name: string; avatarUrl?: string | null } | null
  unreadCount?: number
  /** PD-80, staff only: held messages in this chat that nobody has decided yet (absent at zero). */
  shieldHeld?: number
  viewerState?: ChatViewerState
  /**
   * PD-14: the author kinds ('teacher' | 'contact' | 'staff') whose sent
   * messages this viewer may edit or delete for everyone. Detail route only; a
   * hint for the menu -- the server decides again.
   */
  viewerModerates?: string[]
  lastMessage?: ChatLastMessage | null
  /** A group's picture: its own photo, else its one child's, signed for this viewer; null otherwise. */
  avatarUrl?: string | null
  /** Detail route, staff: set when the chat is in the archive; the delete option lives inside the open chat. */
  archiveKind?: 'dead' | 'idle' | null
  viewerMayDeleteArchived?: boolean
  /** PD-71, detail route, groups: this viewer may set or remove the group's own photo (the API decides again on every write). */
  viewerMayChangePhoto?: boolean
  /** A family group, for staff: this viewer manages it and may rename it (the server decides again on save). */
  viewerMayRename?: boolean
  /** PD-71: with `viewerMayChangePhoto`, the group has a photo of its OWN (so Remove means something). */
  hasOwnPhoto?: boolean
  /** The viewer's OWN private labels on this chat (staff only). */
  labels?: ChatLabel[]
  /** PD-33: the supervisor here is away and this backup covers (no date); null when nobody covers. */
  cover?: ChatCover | null
  /** PD-61: the responsible supervisor this viewer may choose to be shown as, per message; absent = no choice. */
  speakAs?: { supervisorId: string; supervisorName: string } | null
  /** On a private chat the viewer is not a member of: may they write in it? Absent = the server did not say (older API). */
  viewerMayWrite?: boolean
  /** Whose chat this is: the supervisor who runs the group / holds the private chat with a parent (staff viewers). */
  supervisor?: { id: string; name: string } | null
  /** PD-97: the subject of this student group, only for a student with added subjects (the primary subject's chat too). */
  subject?: { id: string | null; name: string } | null
  /** PD-36: people asked to step in who are not members (detail route). */
  summoned?: ChatSummoned[]
  /** PD-30: the group is locked for payment (detail route only); null otherwise. */
  paymentLock?: PaymentLock | null
  /** PD-63 stage 4: the group's package has no lessons left (detail route only); null otherwise. */
  packageClosure?: PackageClosure | null
  /** Group package lock: exceptional lessons running (detail route only, staff and the teacher). */
  packageExtras?: PackageExtras | null
}

export interface ChatCover {
  supervisorId: string
  supervisorName: string
  coverId: string
  coverName: string
}

/** A staff member's private label. `color` is a palette tone '1'..'8'. */
export interface ChatLabel {
  id: string
  name: string
  color: string
  /** The supervisor the label belongs to; a cover shares it with her. Older servers omit it (then it is the viewer's own). */
  ownerId?: string
  canEdit?: boolean
}

/** One supervisor tab at the top of the chat list. `canLabel`: the viewer may change this supervisor's labels. */
export interface SupervisorTab {
  id: string
  name: string
  canLabel: boolean
}

export interface QuickReply {
  id: string
  shortcut: string
  body: string
  /** 'team': the shared library anyone on staff may edit; 'mine': the viewer's own. */
  scope: 'team' | 'mine'
  updatedAt: string
}

/** WhatsApp-style type filters of a message search (the server's `kind`). */
export type SearchKind = 'media' | 'files' | 'voice' | 'links'
/** `day` is a local calendar day, YYYY-MM-DD. */
export interface SearchFilter {
  kind?: SearchKind
  day?: string
}

/** The local day as two instants: the server compares them with message times. */
export function dayParams(day?: string): { since?: string; until?: string } {
  const m = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null
  if (!m) return {}
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const next = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1)
  return { since: start.toISOString(), until: next.toISOString() }
}

export interface ChatAttachment {
  id: string
  kind: string
  mimeType: string
  url: string | null
  thumbnailUrl?: string | null
  originalName?: string | null
  byteSize?: number
  durationMs?: number | null
}

export interface ChatMessage {
  id: string
  conversationId: string | null
  /** Stringified 64-bit server sequence: the ONLY ordering key. */
  seq: string | null
  authorKind: string
  authorId: string | null
  authorDisplayName: string | null
  type: string
  body: string | null
  visibility: 'customer' | 'internal' | string
  moderation: 'published' | 'pending' | 'rejected' | string
  clientMessageId: string | null
  deletedForAll: boolean
  createdAt: string
  /** When the author last edited it; `body` is already the edited wording. */
  editedAt?: string | null
  attachments: ChatAttachment[]
  replyToMessageId?: string | null
  /** The author's profile photo, signed for this viewer in this conversation; null when none. */
  authorAvatarUrl?: string | null
  /** One reaction per actor (server unique index). */
  reactions?: Array<{ actorId: string; emoji: string; /** Who reacted, by name (owner, 2026-12-22). Older servers omit it. */ actorName?: string }>
  /**
   * Present only when `type` is `card`: what the server recorded, for the
   * client to draw (PD-11 lessons, PD-13 scheduled calls). `body` still carries
   * a plain-text rendering for a card this client does not know.
   */
  card?: { kind: string; payload: Record<string, unknown> } | null
  /** A copy forwarded by its author; shown as "Forwarded" (the source is never named). */
  forwarded?: boolean
  /** PD-90: a sticker (type is `image`, one WebP attachment, `body` is its words): drawn without a bubble. */
  sticker?: boolean
  /** PD-90 video stickers: the clip of a video sticker (`attachments` then holds only its still poster). Older servers omit it. */
  stickerVideo?: (ChatAttachment & { hasAudio?: boolean }) | null
  /** The viewer's private bookmark. */
  starred?: boolean
  /** Pinned for everyone in this conversation (at most three). */
  pinned?: boolean
  /**
   * PD-21: an administrator sent it in a support session, acting as its
   * author. Shown to everyone as "Sent by support".
   */
  sentBySupport?: boolean
  /**
   * PD-61: who REALLY wrote it, when someone substituted for the named author. Staff only: the server sends it
   * to no parent or teacher. The author fields name the covered supervisor.
   */
  sentBy?: { id: string; name: string | null } | null
  /** DEC-26, staff only: who really wrote it and whether it went out under the supervisor's name. Never present for a parent. */
  attribution?: {
    sender: { id: string; name: string | null }
    shownAs: { id: string; name: string | null } | null
    viaCover: boolean
    mine: boolean
    underMyName: boolean
  }
  /** PD-36: the "@..." chips in `body`. */
  mentions?: ChatMention[]
  /** PD-36: this viewer is one of the people mentioned. */
  mentionsViewer?: boolean
  /** PD-36, send response only: some mentions went over a limit and stayed plain text. */
  mentionsLimited?: boolean
  /**
   * PD-37: the ticks on the VIEWER'S OWN message -- 'read' only when every
   * seated member read it. Null on anyone else's message, a deleted one, and in
   * a direct teacher<->parent chat. Who read it is Message info.
   */
  status?: 'sent' | 'delivered' | 'read' | null
  /** PD-80: the contact shield's state on this message (the sender and staff only; absent otherwise). */
  shield?: ShieldInfo
}

/** PD-80: what the contact shield says about a message. `spans` are offsets into `body` and reach staff only. */
export interface ShieldInfo {
  state: 'held' | 'rejected' | 'rejected_warned'
  notice: string
  holdId?: string
  spans?: Array<{ kind: string; start: number; end: number }>
}

/** PD-37: one person in Message info. */
export interface MessageInfoEntry {
  actorId: string
  actorKind: string
  displayName: string | null
  avatarUrl: string | null
  at: string | null
}

/** PD-37: who read a message, who has it, who does not yet (seated members only). */
export interface MessageInfo {
  messageId: string
  status: 'sent' | 'delivered' | 'read'
  readBy: MessageInfoEntry[]
  deliveredTo: MessageInfoEntry[]
  pending: MessageInfoEntry[]
}

/** PD-37: one person's online / last seen, as the server lets this viewer see it. */
export interface PresenceEntry {
  actorId: string
  online: boolean
  /** Null when either side hides last seen. */
  lastSeenAt: string | null
}

/** How long after sending the server lets an author edit (communication.edit_window_minutes). */
export const EDIT_WINDOW_MS = 15 * 60_000

export interface MessagePage {
  messages: ChatMessage[]
  nextBefore: string | null
}

/** An uploaded object, ready to be attached to a message. */
export interface UploadedAttachment {
  kind: 'image' | 'video' | 'voice' | 'file'
  objectKey: string
  mimeType: string
  byteSize: number
  originalName?: string
  /** A converted video sticker clip carries these (PD-90 video stickers). */
  durationMs?: number
  width?: number
  height?: number
}

export interface SendInput {
  body: string
  clientMessageId: string
  visibility: 'customer' | 'internal'
  replyToMessageId?: string
  attachments?: UploadedAttachment[]
  /** PD-36: the "@..." spans in `body`. */
  mentions?: SendMention[]
  /** PD-61: be shown under the responsible supervisor's name for this message (default: the sender's own). */
  speakAs?: 'supervisor'
  /** PD-90: a ready sticker by id, or a new one (`create`, with its one WebP in `attachments`). */
  sticker?: { id: string } | { create: true }
}

/** PD-36: one "@..." in the text being sent: a person, or (parents only) a role. */
export type SendMention =
  | { start: number; length: number; actorId: string }
  | { start: number; length: number; role: 'supervisor' | 'admin' }

/** POST /messages/attachments/authorize: a signed, single-use upload. */
export interface UploadGrant {
  objectKey: string
  uploadUrl: string
  method: string
  headers?: Record<string, string>
  expiresAt: string
}

/** The kind the server files a picked file under; anything else goes as a file. */
export function attachmentKind(mimeType: string): UploadedAttachment['kind'] {
  if (mimeType.startsWith('image/')) return 'image'
  if (mimeType.startsWith('video/')) return 'video'
  if (mimeType.startsWith('audio/')) return 'voice'
  return 'file'
}

/**
 * The headers for a signed PUT: exactly the grant's, plus a content type only
 * when the grant does not name one. Storage signs `content-type`, and spreading
 * the grant over our own `Content-Type` sent BOTH (different case, so `fetch`
 * joined them: "image/webp, image/webp") -- a value no signature or type check
 * accepts.
 */
export function signedPutHeaders(mimeType: string, grantHeaders: Record<string, string> | undefined): Headers {
  const headers = new Headers(grantHeaders ?? {})
  if (!headers.has('content-type')) headers.set('content-type', mimeType)
  return headers
}

/**
 * Authorize, then PUT the bytes to the signed URL. The PUT deliberately goes
 * through plain fetch, never `api`: the URL is self-authorizing and in
 * production addresses object storage, which must not receive the session
 * bearer.
 */
async function upload(conversationId: string, file: File, visibility: 'customer' | 'internal', signal?: AbortSignal): Promise<UploadedAttachment> {
  const kind = attachmentKind(file.type || 'application/octet-stream')
  const mimeType = file.type || 'application/octet-stream'
  const grant = await api.post<UploadGrant>(`${conv(conversationId)}/messages/attachments/authorize`, {
    kind,
    mimeType,
    byteSize: file.size,
    visibility,
  })
  const res = await fetch(grant.uploadUrl, {
    method: grant.method || 'PUT',
    headers: signedPutHeaders(mimeType, grant.headers),
    body: file,
    ...(signal ? { signal } : {}),
  })
  if (!res.ok) throw new Error(`upload failed (${res.status})`)
  return { kind, objectKey: grant.objectKey, mimeType, byteSize: file.size, originalName: file.name }
}

const conv = (id: string) => `/conversations/${encodeURIComponent(id)}`

/** A wallpaper: authorize, PUT the bytes (plain fetch, never the bearer), then commit. */
async function uploadWallpaper(conversationId: string, blob: Blob): Promise<{ wallpaperUrl: string }> {
  const grant = await api.post<UploadGrant>(`${conv(conversationId)}/wallpaper/upload`, { mimeType: blob.type, byteSize: blob.size })
  const res = await fetch(grant.uploadUrl, {
    method: grant.method || 'PUT',
    headers: signedPutHeaders(blob.type, grant.headers),
    body: blob,
  })
  if (!res.ok) throw new Error(`upload failed (${res.status})`)
  return api.post<{ wallpaperUrl: string }>(`${conv(conversationId)}/wallpaper`, { objectKey: grant.objectKey })
}

/** The server's archive: chats nobody can answer (`dead`) or that were idle 30 days (`idle`). */
export interface ArchivedConversation extends ChatConversation {
  archiveKind: 'dead' | 'idle'
  viewerMayDeleteArchived: boolean
}

export interface StaffGroupMember {
  actorId: string
  actorKind: 'staff' | 'teacher'
}
export interface StaffGroupPerson extends StaffGroupMember {
  name: string
  department: string | null
  roleLabel: string | null
}

export const chatApi = {
  list: () => api.get<{ conversations: ChatConversation[] }>('/conversations').then((r) => r.conversations),
  get: (id: string) => api.get<ChatConversation>(conv(id)),
  /** The server's archive (same shape as `list`, plus archiveKind and viewerMayDeleteArchived). */
  archive: () => api.get<{ conversations: ArchivedConversation[] }>('/conversations/archive').then((r) => r.conversations),
  /** Deletes an archived chat for good, with every message and media. The server decides who may and refuses a blocked one (409). */
  deletePermanently: (id: string) => api.post<unknown>(`${conv(id)}/delete-permanently`, { confirm: true }),
  /** PD-71: a group's own photo -- a signed PUT grant, then the commit once the bytes are stored; the server decides who may. */
  authorizeGroupPhoto: (id: string, mimeType: string, byteSize: number) =>
    api.post<{ objectKey: string; uploadUrl: string; method: string; headers: Record<string, string> }>(`${conv(id)}/avatar/upload`, { mimeType, byteSize }),
  commitGroupPhoto: (id: string, objectKey: string) => api.post<{ avatarUrl: string | null }>(`${conv(id)}/avatar`, { objectKey }),
  removeGroupPhoto: (id: string) => api.delete<{ avatarUrl: null }>(`${conv(id)}/avatar`),
  /** Get or create the 1:1 with another actor; the server decides whether the pair may talk. */
  /** PD-61: who a live substitute supervisor may start a private chat with; empty for everyone else. */
  directCandidates: () => api.get<{ people: Array<{ id: string; kind: 'staff' | 'teacher'; displayName: string; staffRole: string | null }> }>('/conversations/direct-candidates'),
  /** Registered people (teachers, parents, colleagues) matching a name, whether or not a chat with them exists yet. */
  searchPeople: (q: string) => api.get<{ people: PersonHit[] }>('/conversations/people-search', { q }),
  openDirect: (withActorId: string) => api.post<ChatConversation>('/conversations/direct', { withActorId }),
  /** Newest page first (`before` walks back); never `after` here -- see useThread. */
  messages: (id: string, before?: string, limit = 50) =>
    api.get<MessagePage>(`${conv(id)}/messages`, { before, limit }),
  /**
   * `clientMessageId` makes a retry return the original message instead of a
   * second one (server-side unique index), so Retry is always safe.
   */
  send: (id: string, input: SendInput) => {
    const first = input.attachments?.[0]
    return api.post<ChatMessage>(`${conv(id)}/messages`, {
      type: input.sticker ? 'image' : first ? first.kind : 'text',
      ...(input.sticker ? { sticker: input.sticker } : {}),
      ...(input.body ? { body: input.body } : {}),
      visibility: input.visibility,
      clientMessageId: input.clientMessageId,
      ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      ...(input.mentions?.length ? { mentions: input.mentions } : {}),
      ...(input.speakAs ? { speakAs: input.speakAs } : {}),
    })
  },
  upload,
  /** PD-36: the @ picker -- members, plus the staff in charge who may be asked in. */
  mentionCandidates: (id: string, q: string) =>
    api.get<MentionCandidates>(`${conv(id)}/mention-candidates`, q ? { q } : undefined),
  /** PD-36: the viewer opened the chat; their "Mentioned" badges here go. */
  markMentionsSeen: (id: string) => api.post<void>(`${conv(id)}/mentions/seen`),
  /** PD-36: "Not for me" -- or, after stepping into a 1:1, step back out. */
  dismissMention: (mentionId: string) =>
    api.post<{ state: string }>(`/mentions/${encodeURIComponent(mentionId)}/dismiss`),
  /**
   * PD-36 -> PD-35: answer a mention by taking a VISIBLE seat -- a member seat in
   * a group ("Laila joined"), an effective seat in a family 1:1 (no third member).
   */
  joinOnMention: (id: string, mentionId: string) =>
    api.post<{ id: string }>(`${conv(id)}/join`, { reason: 'mention', sourceId: mentionId }),
  /**
   * Forward messages of conversation `id` into up to ten others. The server
   * checks each source is readable here and each destination writable; media
   * are copied into each destination.
   */
  forward: (id: string, messageIds: string[], toConversationIds: string[]) =>
    api.post<{ sent: ChatMessage[] }>(`${conv(id)}/messages/forward`, { messageIds, toConversationIds }),
  labels: () => api.get<{ labels: Array<ChatLabel & { conversationCount: number }> }>('/me/labels').then((r) => r.labels),
  supervisorTabs: () => api.get<{ tabs: SupervisorTab[] }>('/me/supervisor-tabs').then((r) => r.tabs),
  createLabel: (input: { name: string; color: string; ownerId?: string }) => api.post<ChatLabel>('/me/labels', input),
  updateLabel: (labelId: string, input: { name?: string; color?: string }) =>
    api.patch<ChatLabel>(`/me/labels/${encodeURIComponent(labelId)}`, input),
  deleteLabel: (labelId: string) => api.delete<{ ok: boolean }>(`/me/labels/${encodeURIComponent(labelId)}`),
  /** Replace the viewer's own labels on a chat. */
  setLabels: (id: string, labelIds: string[], ownerId?: string) =>
    api.put<{ labels: ChatLabel[] }>(`${conv(id)}/labels`, { labelIds, ...(ownerId ? { ownerId } : {}) }),
  quickReplies: () => api.get<{ team: QuickReply[]; mine: QuickReply[] }>('/quick-replies'),
  createQuickReply: (input: { shortcut: string; body: string; scope: 'team' | 'mine' }) =>
    api.post<QuickReply>('/quick-replies', input),
  updateQuickReply: (replyId: string, input: { shortcut?: string; body?: string }) =>
    api.patch<QuickReply>(`/quick-replies/${encodeURIComponent(replyId)}`, input),
  deleteQuickReply: (replyId: string) => api.delete<{ ok: boolean }>(`/quick-replies/${encodeURIComponent(replyId)}`),
  /** PD-80: a staff decision on a held message; 409 COMM.SHIELD_DECIDED when someone decided first. */
  shieldDecision: (id: string, messageId: string, decision: 'release' | 'reject' | 'reject_warn') =>
    api.post<{ status: 'released' | 'rejected' | 'rejected_warned' }>(
      `${conv(id)}/messages/${encodeURIComponent(messageId)}/shield-decision`,
      { decision },
    ),
  /** PD-80: a held message and the 10 before it, read-only, for a deciding manager who is not in the chat. */
  shieldView: (id: string, messageId: string) =>
    api.get<{ holdId: string; messages: ChatMessage[] }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/shield-view`),
  /** PD-80: this chat's own lesson link; null returns to the academy's. */
  setLessonLink: (id: string, url: string | null) => api.put<unknown>(`${conv(id)}/lesson-link`, { url }),
  star: (id: string, messageId: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/star`),
  unstar: (id: string, messageId: string) =>
    api.delete<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/star`),
  /** Anyone who may write here may pin; a fourth pin replaces the oldest (server-side). */
  pin: (id: string, messageId: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/pin`),
  unpin: (id: string, messageId: string) =>
    api.delete<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/pin`),
  /** The pinned messages this viewer may see, oldest first. */
  pins: (id: string) =>
    api.get<{ pins: Array<{ pinnedAt: string; pinnedBy: string; message: ChatMessage }> }>(`${conv(id)}/messages/pins`).then((r) => r.pins),
  /** The viewer's starred messages, newest star first, across conversations they can still read. */
  starred: (before?: string) =>
    api.get<{ items: Array<{ starredAt: string; conversationId: string; message: ChatMessage }>; nextBefore: string | null }>(
      '/me/starred',
      before ? { before } : undefined,
    ),
  /** The viewer's own background preset for a chat (null = default). */
  setTheme: (id: string, theme: ChatTheme | null) => api.put<{ theme: ChatTheme | null }>(`${conv(id)}/theme`, { theme }),
  uploadWallpaper,
  removeWallpaper: (id: string) => api.delete<{ wallpaperUrl: null }>(`${conv(id)}/wallpaper`),
  /** Search this chat's messages, newest first; only what this viewer may read. */
  search: (id: string, q: string, before?: string, filter: SearchFilter = {}) =>
    api.get<{ hits: ChatMessage[]; nextBefore: string | null }>(`${conv(id)}/messages/search`, {
      q: q || undefined,
      before,
      kind: filter.kind,
      ...dayParams(filter.day),
    }),
  /** "Jump to a date": the first message this viewer may see from that local day on (null when none). */
  firstFrom: (id: string, day: string) =>
    api.get<{ message: { id: string; seq: string | null; createdAt: string } | null }>(`${conv(id)}/messages/first-from`, {
      since: dayParams(day).since,
    }),
  /** PD-35: take a visible seat ("joined to support"). The server decides who may. */
  joinSeat: (id: string, reason: string) => api.post<{ seatId: string }>(`${conv(id)}/join`, { reason }),
  /** PD-35: leave one's own seat. */
  leaveSeat: (id: string) => api.post<{ left: true }>(`${conv(id)}/leave`),
  /** PD-35: the groups of the viewer's teachers they may join. */
  seatCandidates: (q?: string) =>
    api.get<{ groups: SeatCandidate[] }>('/seats/candidates', q ? { q } : undefined).then((r) => r.groups),
  /** Search message text across every chat in the viewer's list (newest matches). */
  searchAll: (q: string, filter: SearchFilter = {}) =>
    api.get<{ hits: Array<{ conversationId: string; message: ChatMessage }> }>('/me/search', {
      q: q || undefined,
      kind: filter.kind,
      ...dayParams(filter.day),
    }),
  /** The chat as a .zip (transcript + media). Super admin only; the server logs it. */
  exportChat: (id: string) => download(`${conv(id)}/export`),
  react: (id: string, messageId: string, emoji: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/reactions`, { emoji }),
  unreact: (id: string, messageId: string) =>
    api.delete<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/reactions`),
  deleteForMe: (id: string, messageId: string) =>
    api.delete<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/me`),
  /** Author within the window, or a manager; the server decides. */
  deleteForEveryone: (id: string, messageId: string) =>
    api.delete<{ ok: boolean }>(`${conv(id)}/messages/${encodeURIComponent(messageId)}`),
  /** The author rewrites their own text message; the server decides whether it still may. */
  editMessage: (id: string, messageId: string, body: string) =>
    api.patch<ChatMessage>(`${conv(id)}/messages/${encodeURIComponent(messageId)}`, { body }),
  /** Archive / pin / mute / favorite are the VIEWER's own preferences. */
  setPreferences: (
    id: string,
    prefs: { archived?: boolean; pinned?: boolean; mutedUntil?: string | null; favorite?: boolean },
  ) =>
    api.post<{ ok: boolean }>(`${conv(id)}/preferences`, prefs),
  /** Staff-only; every field is re-validated server-side and a reason is recorded. */
  addMember: (id: string, member: { actorId: string; actorKind: 'contact' | 'teacher' | 'staff'; memberRole: 'parent' | 'teacher' | 'admin' }, reason: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/members`, { action: 'add', ...member, reason }),
  /** Every staff member (any department) the caller may bring into this student or family group, minus those already in it. */
  addableStaff: (id: string) =>
    api.get<{ people: StaffGroupPerson[] }>(`${conv(id)}/staff-candidates`).then((r) => r.people),
  /** Staff groups (feature flag `staff_groups`): false hides every trace of the feature. */
  staffGroupsAccess: () => api.get<{ enabled: boolean }>('/conversations/staff-groups/access'),
  staffGroupCandidates: () =>
    api.get<{ people: StaffGroupPerson[] }>('/conversations/staff-groups/candidates').then((r) => r.people),
  createStaffGroup: (input: { title: string; members: StaffGroupMember[] }) =>
    api.post<ChatConversation>('/conversations/staff-group', input),
  renameStaffGroup: (id: string, title: string) => api.patch<{ ok: boolean }>(`${conv(id)}/title`, { title }),
  /** Group admin or super admin; the server re-checks. */
  changeStaffGroupMember: (id: string, action: 'add' | 'remove', m: StaffGroupMember) =>
    api.post<{ ok: boolean }>(`${conv(id)}/staff-group-members`, { action, actorId: m.actorId, actorKind: m.actorKind }),
  leaveStaffGroup: (id: string) => api.post<{ ok: boolean }>(`${conv(id)}/leave`),
  /** Step 1 of an attachment: the server checks membership, MIME and size, then signs. */
  authorizeAttachment: (
    id: string,
    input: { kind: string; mimeType: string; byteSize: number; visibility?: 'customer' | 'internal' },
  ) =>
    api.post<UploadGrant>(`${conv(id)}/messages/attachments/authorize`, input),
  /** Step 3 of a voice note, after the bytes are uploaded. Retry-safe like `send`. */
  sendVoice: (
    id: string,
    input: {
      clientMessageId: string
      visibility: 'customer' | 'internal'
      attachment: { objectKey: string; mimeType: string; byteSize: number; durationMs: number }
    },
  ) =>
    api.post<ChatMessage>(
      `${conv(id)}/messages`,
      {
        type: 'voice',
        body: '',
        visibility: input.visibility,
        clientMessageId: input.clientMessageId,
        attachments: [{ kind: 'voice', ...input.attachment }],
      },
      input.clientMessageId,
    ),
  /** The staff browser has the messages up to this seq: the author's ticks go to two grey. */
  markDelivered: (id: string, upToSeq: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/messages/delivered`, { upToSeq }),
  /** Mark as unread (true) or take the mark off and read the chat to its newest message (false). Personal; tells no one. */
  markUnread: (id: string, unread: boolean) => api.post<{ ok: boolean }>(`${conv(id)}/unread`, { unread }),
  markRead: (id: string, upToSeq: string) =>
    api.post<{ ok: boolean }>(`${conv(id)}/messages/read`, { upToSeq }),
  /** PD-37: Message info -- the author or staff only; the server decides. */
  messageInfo: (id: string, messageId: string) =>
    api.get<MessageInfo>(`${conv(id)}/messages/${encodeURIComponent(messageId)}/info`),
  /** PD-37: up to 100 people; anyone this viewer may not see is simply absent. */
  presence: (people: { staff: readonly string[]; teachers: readonly string[]; contacts?: readonly string[] }) =>
    api
      .get<{ presence: PresenceEntry[] }>('/presence', {
        ...(people.staff.length ? { staff: people.staff.join(',') } : {}),
        ...(people.teachers.length ? { teachers: people.teachers.join(',') } : {}),
        ...(people.contacts?.length ? { contacts: people.contacts.join(',') } : {}),
      })
      .then((r) => r.presence),
  presenceSettings: () => api.get<{ hideLastSeen: boolean }>('/me/presence'),
  setHideLastSeen: (hideLastSeen: boolean) => api.patch<{ hideLastSeen: boolean }>('/me/presence', { hideLastSeen }),
}

/** Query keys for the chat workspace; realtime events invalidate through them. */
/** A registered person found by name. `conversationId` is the existing 1:1 with them, when there is one. */
export interface PersonHit {
  id: string
  kind: 'staff' | 'teacher' | 'contact'
  displayName: string
  staffRole: string | null
  familyName: string | null
  conversationId: string | null
}

export const chatKeys = {
  all: ['chat'] as const,
  list: ['chat', 'conversations'] as const,
  archive: ['chat', 'archive'] as const,
  conversation: (id: string) => ['chat', 'conversation', id] as const,
  messages: (id: string) => ['chat', 'messages', id] as const,
  shieldView: (id: string, messageId: string) => ['chat', 'shield-view', id, messageId] as const,
  pins: (id: string) => ['chat', 'pins', id] as const,
  starred: ['chat', 'starred'] as const,
  labels: ['chat', 'labels'] as const,
  supervisorTabs: ['chat', 'supervisor-tabs'] as const,
  quickReplies: ['chat', 'quick-replies'] as const,
  search: (id: string, q: string, kind?: string) => ['chat', 'search', id, q, kind ?? ''] as const,
  searchAll: (q: string, kind?: string, day?: string) => ['chat', 'search-all', q, kind ?? '', day ?? ''] as const,
  people: (q: string) => ['chat', 'people', q] as const,
  mentionCandidates: (id: string, q: string) => ['chat', 'mention-candidates', id, q] as const,
  seatCandidates: (q: string) => ['chat', 'seat-candidates', q] as const,
  addableStaff: (id: string) => ['chat', 'addable-staff', id] as const,
  messageInfo: (id: string, messageId: string) => ['chat', 'message-info', id, messageId] as const,
  presence: (ids: string) => ['chat', 'presence', ids] as const,
  presenceSettings: ['chat', 'presence-settings'] as const,
}

/** Server order: by seq, numerically (a string compare would put "10" before "9"). */
export function bySeq(a: ChatMessage, b: ChatMessage): number {
  const x = a.seq === null ? Number.MAX_SAFE_INTEGER : Number(a.seq)
  const y = b.seq === null ? Number.MAX_SAFE_INTEGER : Number(b.seq)
  return x - y
}
