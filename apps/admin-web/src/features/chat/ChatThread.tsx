import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { useSession } from '@/core/auth/SessionProvider'
import { useRealtime } from '@/core/realtime/RealtimeProvider'
import { ApiError } from '@/core/api/errors'
import { dayLabel } from '@/features/admin/copy'
import { Avatar } from '@/shared/components/Avatar'
import { Badge } from '@/shared/components/Badge'
import { Icon } from '@/shared/components/Icon'
import { Menu, type MenuItem } from '@/shared/components/Menu'
import { LessonLinkBar, LessonLinkDialog, ShieldPanel, ShieldText, resetLessonLink } from './ShieldParts'
import { shieldCopyFor } from './shieldCopy'
import { EmptyState, ErrorState, LoadingState } from '@/shared/components/States'
import { EDIT_WINDOW_MS, bySeq, chatApi, chatKeys, type ChatAttachment, type ChatConversation, type ChatMessage, type SendMention, type UploadedAttachment } from './chatApi'
import { MentionBanner } from './MentionBanner'
import { MentionText } from './MentionText'
import { chatCopyFor, systemText, type ChatCopy } from './copy'
import { DraftStrip } from './DraftStrip'
import { useConversationDrafts } from './useDraftSync'
import { ChatComposer, type ComposerSend, type EditTarget, type ReplyTarget } from './ChatComposer'
import { PackageClosedBanner, PackageExtrasBanner } from '@/features/subscriptions/PackageClosedBanner'
import { PaymentLockBanner } from '@/features/subscriptions/PaymentLockBanner'
import { Dialog } from '@/shared/components/Dialog'
import { ForwardDialog } from './ForwardDialog'
import { MessageInfoDialog, Ticks } from './receipts'
import { useTypers } from './useTyping'
import { TypingBubble } from './TypingBubble'
import { usePresence } from './usePresence'
import { liveCopyFor } from './liveCopy'
import { LabelChip, LabelsDialog } from './LabelsDialog'
import { labelOwnerFor, useSupervisorTabs } from './supervisorTabs'
import { ExportDialog } from './ExportDialog'
import { ThemeDialog } from './ThemeDialog'
import { ThreadSearch } from './ThreadSearch'
import { Highlighted, searchable } from './search'
import { ConversationAvatar, callWhen, cardFallbackText, conversationName, isGroup, isMuted, isObserved, showsSenderNames, toneOfKind, westernDigits } from './chatView'
import { useConversationPreferences } from './useChatActions'
import { VoiceNotePlayer } from './VoiceRecorder'
import { stickerApi, stickerKeys } from './stickerApi'
import { stickerCopyFor } from './stickerCopy'
import { StickerClipPlayer } from './StickerClipPlayer'
import { stickerSendAttachments, type StickerClip } from './stickerVideo'
import { ContextMenu, menuPoint } from './StickerContextMenu'
import './sticker.css'
import { CallButton, CallHistoryDialog } from './ThreadCalls'
import { FamilyFact } from './FamilyContext'
import { useCallCapability } from '@/features/calls/useCallCapability'
import { ScheduleCallDialog } from '@/features/calls-page/ScheduleCallDialog'
import { TrialCardDialog, TrialGroupBar } from '@/features/trials/TrialCardDialog'
import { SeatBar } from './SeatParts'
import { TR } from '@/features/trials/copy'
import { useCallsCopy } from '@/features/calls-page/hooks'
import { useLessonCards } from '@/features/journey/LessonCardDialogs'
import { LessonRecordDialog } from '@/features/journey/LessonRecordDialog'
import { LESSON_CARD_KINDS } from '@/features/journey/api'
import { LessonMovedCard, readLessonMovedCard } from '@/features/journey/LessonMovedCard'
import { LessonExcuseCard, readLessonExcuseCard } from '@/features/journey/LessonExcuseCard'
import { LessonNowNote, TIMED_CARD_KINDS } from '@/features/journey/LessonNowNote'
import { journeyCopyFor } from '@/features/journey/journeyCopyFor'
import {
  SCHEDULED_CALL_CARD_KINDS,
  ScheduledCallCard,
  readScheduledCallCard,
} from '@/features/calls-page/ScheduledCallCard'
import { TrialBadge, isTrialGroup } from '@/shared/components/TrialBadge'
import { FullRecordSheet } from './FullRecordSheet'
import { CaseEscalatedCard, readCaseEscalatedCard } from '@/features/cases/CaseEscalatedCard'

export { callWhen } from './chatView'

/** A booked trial's card, reduced to what is drawn; null when it does not carry its instant (then its words are shown). */
export function readTrialBookedCard(
  payload: Record<string, unknown> | null | undefined,
): { startsAt: string; who: string | null; students: string[]; minutes: number | null; level: string | null } | null {
  const p = payload ?? {}
  if (typeof p.startsAt !== 'string' || Number.isNaN(new Date(p.startsAt).getTime())) return null
  const students = Array.isArray(p.students) ? p.students.filter((x): x is string => typeof x === 'string' && x !== '') : []
  return {
    startsAt: p.startsAt,
    // The server's own name for them where it gave one; else the students, joined when drawn.
    who: typeof p.prospectName === 'string' && p.prospectName !== '' ? p.prospectName : null,
    students,
    minutes: typeof p.durationMinutes === 'number' ? p.durationMinutes : null,
    level: typeof p.level === 'string' && p.level !== '' ? p.level : null,
  }
}

/**
 * A reference card's start edge: teal for what is simply so, gold for what
 * asks someone to act (join a call, answer a request), terracotta for what
 * reports a problem (an escalated case, an absence, paused lessons).
 */
export function cardEdge(kind: string | null | undefined): 'info' | 'act' | 'problem' {
  if (!kind) return 'info'
  if (kind === 'case_escalated' || /absent|absence|no_show|paused|locked|refus|failed/.test(kind)) return 'problem'
  if (kind === 'call_scheduled' || kind === 'call_link' || /request|apology|excuse|owed|pending/.test(kind)) return 'act'
  return 'info'
}

/** The quick reactions, the same six as the mobile app. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

interface PendingSend {
  clientMessageId: string
  body: string
  visibility: 'customer' | 'internal'
  files: File[]
  replyToMessageId?: string
  /** PD-36: the "@..." spans in `body`. */
  mentions?: SendMention[]
  /** PD-61: shown under the responsible supervisor's name, for this message only. */
  speakAs?: 'supervisor'
  /** PD-90: a sticker send (a ready one by id, or a new one whose WebP is in `files`). */
  sticker?: { id: string } | { create: true }
  /** PD-90 video stickers: the converted clip, sent after the poster WebP. */
  clip?: StickerClip
  /** Uploaded once; a retry re-sends the message without uploading again. */
  uploaded?: UploadedAttachment[]
  /** Files already uploaded, in order, while the rest still go: a retry resumes after them and orphans nothing. */
  parts?: UploadedAttachment[]
  status: 'sending' | 'failed'
  error?: unknown
}

type Side = 'in' | 'out' | 'internal' | 'system'

/**
 * WhatsApp's rule: the viewer's own messages on the right, everyone else's --
 * parents, teachers and colleagues alike -- on the left, each under their
 * picture and name.
 */
function sideOf(m: ChatMessage, selfId: string | undefined): Side {
  if (m.visibility === 'internal') return 'internal'
  // A card Jawwid posted itself (a teacher's absence, an accepted late apology,
  // a case escalated to a department's room, a booked trial, "lessons are
  // paused") is still a card to draw, not a one-line system note.
  if (m.authorKind === 'system' && m.type === 'card') return 'in'
  if (m.authorKind === 'system' || m.type === 'system') return 'system'
  return m.authorId === selfId ? 'out' : 'in'
}

/**
 * Who wrote it, shown at the start of each run of one sender's messages: the
 * picture beside the bubble and the name inside it ('lead'); later messages of
 * the run keep the picture's space so they stay aligned ('follow'). Never on
 * the viewer's own messages, and not in a 1:1 the viewer is part of, where the
 * other person is the header.
 */
type Identity = 'lead' | 'follow' | 'none'

const SIDE_CLASS: Record<Side, string> = {
  in: 'bubble-row--contact',
  out: 'bubble-row--staff',
  internal: 'bubble-row--internal',
  system: 'bubble-row--system',
}

function errorText(error: unknown, locale: 'ar' | 'en', fallback: string): string {
  return error instanceof ApiError ? error.localized(locale) : fallback
}

/** A failed message action, worded here for the codes the server words only in English. */
function actionErrorText(error: unknown, locale: 'ar' | 'en', copy: ChatCopy): string {
  if (error instanceof ApiError) {
    if (error.code === 'COMM.EDIT_WINDOW_EXPIRED') return copy.editWindowExpired
    if (error.code === 'COMM.MESSAGE_NOT_EDITABLE') return copy.notEditable
  }
  return errorText(error, locale, copy.actionFailed)
}

function authorName(m: ChatMessage, copy: ChatCopy): string {
  return m.authorDisplayName || (copy.role[m.authorKind] ?? m.authorKind)
}

function bodyPreview(m: ChatMessage, copy: ChatCopy): string {
  if (m.deletedForAll) return copy.deleted
  if (m.sticker) return copy.preview.sticker ?? copy.attachment
  if (m.body) return m.body
  const kind = m.attachments[0]?.kind ?? m.type
  return copy.preview[kind] ?? copy.attachment
}

/**
 * One conversation. Mounted with `key={conversationId}`, so switching threads
 * starts from a clean state -- no older pages, pending sends or read watermark
 * of one conversation can leak into the next.
 */
export function ChatThread({
  conversationId,
  backTo,
  infoShown,
  onToggleInfo,
  focusMessageId,
  onFocused,
}: {
  conversationId: string
  backTo: string
  infoShown: boolean
  onToggleInfo: () => void
  /** Open at this message (a search hit, a star): older history is loaded until it is on screen. */
  focusMessageId?: string | null
  onFocused?: () => void
}) {
  const { locale, dateTime } = useI18n()
  const copy = chatCopyFor(locale)
  const { staff } = useSession()
  const queryClient = useQueryClient()
  const prefs = useConversationPreferences()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const details = useQuery({
    queryKey: chatKeys.conversation(conversationId),
    queryFn: () => chatApi.get(conversationId),
  })
  // The newest page is the live part: every realtime event re-reads it, so a
  // new message, an edit or a deletion all arrive the same way.
  const latest = useQuery({
    queryKey: chatKeys.messages(conversationId),
    queryFn: () => chatApi.messages(conversationId),
    // Safety net: a socket emit has no acknowledgement, and a delivery the
    // server refuses to risk is dropped rather than sent unchecked. The next
    // event heals it; this bounds how long it can stay unhealed without one.
    refetchInterval: 60_000,
  })
  // PD-14: whose messages this admin may edit or delete after they were sent.
  const moderates = useMemo(() => new Set(details.data?.viewerModerates ?? []), [details.data?.viewerModerates])
  const refreshThread = () => {
    void queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationId) })
    void queryClient.invalidateQueries({ queryKey: chatKeys.pins(conversationId) })
    void queryClient.invalidateQueries({ queryKey: chatKeys.starred })
  }
  const [older, setOlder] = useState<ChatMessage[]>([])
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [pending, setPending] = useState<PendingSend[]>([])
  const [reply, setReply] = useState<ReplyTarget | null>(null)
  // PD-95: colleagues' drafts in this chat (the server lists only what this viewer may see).
  const chatDrafts = useConversationDrafts(conversationId)
  const colleagueDrafts = useMemo(() => (chatDrafts.data ?? []).filter((d) => !d.mine), [chatDrafts.data])
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const [actionError, setActionError] = useState<unknown>(null)
  // Select mode: a set of message ids, and the bulk actions over them.
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [forwarding, setForwarding] = useState<string[] | null>(null)
  // PD-37: the message whose Message info is open.
  const [infoOf, setInfoOf] = useState<string | null>(null)
  const [labeling, setLabeling] = useState(false)
  const supTabsQuery = useSupervisorTabs(!!staff && ['admin', 'coverage', 'manager', 'super_admin'].includes(staff.role))
  const [linkDialog, setLinkDialog] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [fullRecord, setFullRecord] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  // A trial group's "+ -> Trial" card (trial journey).
  const [trialCard, setTrialCard] = useState(false)
  const [theming, setTheming] = useState(false)
  const [callHistory, setCallHistory] = useState(false)
  // PD-15: the supervisor's lesson cards under "+", and a lesson card's record.
  const lessonGroup = details.data?.type === 'student_group' || details.data?.type === 'family_group'
  const lessonCards = useLessonCards(conversationId, lessonGroup)
  const [recordOf, setRecordOf] = useState<string | null>(null)
  const callsCopy = useCallsCopy()
  // Schedule call rides the SAME advisory answer (and cache) as the call
  // button: absent, not disabled, when this viewer may not start a call here.
  const { canCall: canSchedule } = useCallCapability(conversationId)
  const [searching, setSearching] = useState(false)
  const [searchQ, setSearchQ] = useState('')
  const [target, setTarget] = useState<string | null>(null)
  const revealRun = useRef(0)
  const [notice, setNotice] = useState<string | null>(null)
  const stopSelecting = () => {
    setSelecting(false)
    setSelected([])
  }
  // Escape leaves select mode first; only then does it go back to the list (useWorkspaceKeys).
  useEffect(() => {
    if (!selecting) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      setSelecting(false)
      setSelected([])
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selecting])
  const flash = (text: string) => {
    setNotice(text)
    setTimeout(() => setNotice(null), 2500)
  }

  const messages = useMemo(() => {
    const byId = new Map<string, ChatMessage>()
    for (const m of older) byId.set(m.id, m)
    for (const m of latest.data?.messages ?? []) byId.set(m.id, m) // the newest read wins
    return [...byId.values()].sort(bySeq)
  }, [older, latest.data])
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  // PD-95: a saved draft names the message it answers; it goes back into the box as the reply.
  const byIdRef = useRef(byId)
  byIdRef.current = byId
  const selfIdRef = useRef(staff?.id)
  selfIdRef.current = staff?.id
  const restoreReply = useCallback(
    (id: string | null) => {
      if (!id) {
        setReply(null)
        return
      }
      const m = byIdRef.current.get(id)
      setReply({
        messageId: id,
        author: m ? (m.authorId === selfIdRef.current ? copy.you : authorName(m, copy)) : '',
        preview: m ? bodyPreview(m, copy) : copy.replyRestored,
      })
    },
    [copy],
  )

  // A card far up the thread changed (its make-up was booked, moved or
  // cancelled): the event names its seq and only that message is re-read --
  // the newest page re-reads itself on every event already.
  const { socket } = useRealtime()
  const olderIds = useRef(new Set<string>())
  olderIds.current = new Set(older.map((m) => m.id))
  useEffect(() => {
    if (!socket) return
    const onUpdated = (p: { conversationId?: unknown; messageId?: unknown; seq?: unknown } | undefined) => {
      if (p?.conversationId !== conversationId || typeof p.messageId !== 'string' || typeof p.seq !== 'string') return
      const id = p.messageId
      if (!olderIds.current.has(id) || !/^\d+$/.test(p.seq)) return
      chatApi
        .messages(conversationId, String(BigInt(p.seq) + BigInt(1)), 1)
        .then((page) => {
          const fresh = page.messages.find((m) => m.id === id)
          if (fresh) setOlder((all) => all.map((m) => (m.id === id ? fresh : m)))
        })
        .catch(() => {})
    }
    socket.on('message.updated', onUpdated)
    return () => {
      socket.off('message.updated', onUpdated)
    }
  }, [socket, conversationId])

  // Where the viewer had read up to when the chat was opened: a "New" rule sits
  // above the first message after it, for this visit. Fixed once, from the
  // unread count the server gave with the conversation; never moved by reading.
  const [firstNewId, setFirstNewId] = useState<string | null | undefined>(undefined)
  const [newCount, setNewCount] = useState(0)
  // The newest seq the reader has seen: what the jump-to-bottom button counts from.
  const [seenSeq, setSeenSeq] = useState<number | null>(null)
  const [away, setAway] = useState(false)
  const unreadAtOpen = details.data?.unreadCount
  useEffect(() => {
    if (firstNewId !== undefined || !latest.data) return
    // The conversation's own read failed: open at the newest message, as before.
    if (details.isError) {
      setFirstNewId(null)
      return
    }
    if (!details.data) return
    const n = Math.min(unreadAtOpen ?? 0, messages.length)
    const first = n > 0 ? messages[messages.length - n] : undefined
    const unread = first && first.authorId !== staff?.id ? first : undefined
    setNewCount(unread ? n : 0)
    if (unread) {
      const before = messages[messages.length - n - 1]
      setSeenSeq(before?.seq != null ? Number(before.seq) : 0)
    }
    setFirstNewId(unread ? unread.id : null)
  }, [firstNewId, details.data, details.isError, latest.data, messages, unreadAtOpen, staff?.id])

  // A pending send disappears once the server's copy (same clientMessageId) is
  // in the thread: one message, never an echo plus a copy.
  const delivered = useMemo(
    () => new Set(messages.map((m) => m.clientMessageId).filter((x): x is string => !!x)),
    [messages],
  )
  const shownPending = pending.filter((p) => !delivered.has(p.clientMessageId))

  // Messages from others newer than what the reader has seen (the button's count).
  const unseen = away && seenSeq !== null ? messages.filter((m) => m.seq != null && Number(m.seq) > seenSeq && m.authorId !== staff?.id).length : 0

  const cursor = olderCursor === undefined ? latest.data?.nextBefore ?? null : olderCursor

  async function loadOlder() {
    if (!cursor || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await chatApi.messages(conversationId, cursor)
      setOlder((prev) => [...page.messages, ...prev])
      setOlderCursor(page.nextBefore)
    } finally {
      setLoadingOlder(false)
    }
  }

  /**
   * Bring a message onto the screen: page back through older history until it
   * is loaded (bounded), then scroll to it once it renders. The history stays
   * contiguous, so "Load older" carries on from where this stopped.
   */
  async function reveal(messageId: string): Promise<boolean> {
    // Only the latest request acts: an older one still paging (a fast second
    // step, a new search) stops without touching the history.
    const run = ++revealRun.current
    atBottom.current = false
    if (!byId.has(messageId)) {
      let next = cursor
      const fetched: ChatMessage[] = []
      for (let i = 0; next && i < 40 && !fetched.some((m) => m.id === messageId); i += 1) {
        const page = await chatApi.messages(conversationId, next)
        if (run !== revealRun.current) return false
        fetched.push(...page.messages)
        next = page.nextBefore
      }
      if (fetched.length > 0) {
        setOlder((prev) => [...fetched, ...prev])
        setOlderCursor(next)
      }
      // Not within reach: leave no target behind to jump to later.
      if (!fetched.some((m) => m.id === messageId)) return false
    }
    setTarget(messageId)
    return true
  }
  // Quotes whose original is gone for good (a jump that found nothing in the whole history).
  const [goneQuotes, setGoneQuotes] = useState<Set<string>>(new Set())
  async function jumpToQuoted(id: string) {
    if (!(await reveal(id))) setGoneQuotes((all) => new Set(all).add(id))
  }
  useEffect(() => {
    if (!target) return
    const el = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-msg-id]') ?? [])].find((node) => node.dataset.msgId === target)
    if (!el) return
    el.scrollIntoView?.({ block: 'center' })
    el.classList.add('cw-msg--flash')
    setTimeout(() => el.classList.remove('cw-msg--flash'), 1200)
    setTarget(null)
  }, [target, messages])
  const loaded = latest.data !== undefined
  useEffect(() => {
    if (!focusMessageId || !loaded) return
    void reveal(focusMessageId).finally(() => onFocused?.())
    // Once per requested message, after the first page is in.
  }, [focusMessageId, loaded])

  // Read state: report the newest seq actually on screen, once per new seq --
  // and only while the page is visible AND the reader is at the bottom. A tab
  // in the background, or someone scrolled up into history, has not "read"
  // the newest message (PD-37: it would turn the author's ticks blue); each
  // reports when it comes back into view.
  const newestSeq = messages.length > 0 ? messages[messages.length - 1]!.seq : null
  const reported = useRef<string | null>(null)
  const reportRead = useRef<() => void>(() => undefined)
  // "Mark as unread" closes the chat: from then on this thread reports nothing (it would clear the mark at once), and a
  // read already on its way is awaited first so it cannot land after the mark.
  const readHeld = useRef(false)
  const readInFlight = useRef<Promise<unknown> | null>(null)
  reportRead.current = () => {
    if (readHeld.current) return
    if (!newestSeq || reported.current === newestSeq || firstNewId === undefined) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (!atBottom.current) return
    reported.current = newestSeq
    const sent = chatApi
      .markRead(conversationId, newestSeq)
      .then(() => queryClient.invalidateQueries({ queryKey: chatKeys.list }))
      .catch(() => {
        reported.current = null // try again on the next change
      })
    readInFlight.current = sent
    void sent
  }
  const markUnreadAndClose = async () => {
    readHeld.current = true
    try {
      await readInFlight.current
      await prefs.markUnread(conversationId, true)
      navigate(backTo)
    } catch {
      readHeld.current = false
    }
  }
  useEffect(() => {
    const report = () => reportRead.current()
    report()
    document.addEventListener('visibilitychange', report)
    return () => document.removeEventListener('visibilitychange', report)
  }, [conversationId, newestSeq, queryClient, firstNewId])

  // PD-36: opening the chat is seeing its mention -- the list's "Mentioned"
  // badge goes. An open summons stays until it is answered.
  const viewerMention = details.data?.viewerState?.mention ?? null
  useEffect(() => {
    if (!viewerMention || viewerMention.seen) return
    void chatApi
      .markMentionsSeen(conversationId)
      .then(() => queryClient.invalidateQueries({ queryKey: chatKeys.list }))
      .catch(() => undefined)
  }, [conversationId, viewerMention?.mentionId, viewerMention?.seen, queryClient])

  // Open at the newest message, and follow new ones while the reader is at the
  // bottom; someone scrolled up into history is left where they are.
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)
  const lastCount = useRef(0)
  useLayoutEffect(() => {
    const el = scroller.current
    // Not before we know where the reader left off: opening at the first unread
    // message (below) or at the bottom is decided once, not fought over.
    if (firstNewId === undefined && messages.length > 0) return
    const count = messages.length + shownPending.length
    if (el && count !== lastCount.current && (atBottom.current || lastCount.current === 0)) {
      const divider = lastCount.current === 0 && firstNewId ? el.querySelector<HTMLElement>('[data-new-divider]') : null
      if (divider) {
        // Opened with unread messages: the "new messages" bar is the top of the view.
        atBottom.current = false
        setAway(true)
        el.scrollTop = Math.max(0, divider.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8)
      } else {
        el.scrollTop = el.scrollHeight
      }
    }
    lastCount.current = count
  }, [messages.length, shownPending.length, firstNewId])
  // What renders late (a font, a photo, a card's live note) grows the thread
  // after it opened: a reader still at the bottom stays there.
  const hasThread = latest.data !== undefined
  useEffect(() => {
    const el = scroller.current
    const content = el?.firstElementChild
    if (!el || !content || typeof ResizeObserver === 'undefined') return
    const keep = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight
    })
    // The thread itself shrinks when the composer grows (a second line, a reply, a file).
    keep.observe(el)
    for (const child of Array.from(el.children)) keep.observe(child)
    return () => keep.disconnect()
  }, [hasThread, messages.length === 0])

  // One upload at a time per message, and the messages themselves in the order they were sent (a text sent right after
  // a slow file message must not overtake it).
  const sendChain = useRef<Promise<unknown>>(Promise.resolve())
  const aborters = useRef(new Map<string, AbortController>())
  const cancelled = useRef(new Set<string>())
  const send = useMutation({
    mutationFn: async (p: PendingSend) => {
      // Cancelled while it waited for the message before it, or between two files: it is never sent.
      if (cancelled.current.has(p.clientMessageId)) throw new DOMException('cancelled', 'AbortError')
      let uploaded = p.uploaded
      if (!uploaded && p.files.length > 0) {
        const controller = new AbortController()
        aborters.current.set(p.clientMessageId, controller)
        try {
          const parts = [...(p.parts ?? [])]
          for (let i = parts.length; i < p.files.length; i++) {
            if (cancelled.current.has(p.clientMessageId)) throw new DOMException('cancelled', 'AbortError')
            parts.push(await chatApi.upload(conversationId, p.files[i]!, p.visibility, controller.signal))
            setPending((all) => all.map((x) => (x.clientMessageId === p.clientMessageId ? { ...x, parts: [...parts] } : x)))
          }
          uploaded = parts
        } finally {
          aborters.current.delete(p.clientMessageId)
        }
        setPending((all) => all.map((x) => (x.clientMessageId === p.clientMessageId ? { ...x, uploaded } : x)))
      }
      return chatApi.send(conversationId, {
        body: p.body,
        clientMessageId: p.clientMessageId,
        visibility: p.visibility,
        replyToMessageId: p.replyToMessageId,
        attachments: stickerSendAttachments(uploaded, p.clip),
        mentions: p.mentions,
        speakAs: p.speakAs,
        sticker: p.sticker,
      })
    },
    onSuccess: async (saved, p) => {
      // PD-36: over a mention limit the message still went; say who was not pinged.
      if (saved.mentionsLimited) flash(copy.mentionsLimited)
      await queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationId) })
      // PD-90: a sticker sent changes Most used (and a new one lands in My stickers).
      if (p.sticker) void queryClient.invalidateQueries({ queryKey: stickerKeys.all })
      setPending((all) => all.filter((x) => x.clientMessageId !== p.clientMessageId))
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
    },
    onError: (error, p) => {
      // Cancelled by the admin: nothing was sent and nothing is left looking unsent.
      if (error instanceof DOMException && error.name === 'AbortError') {
        setPending((all) => all.filter((x) => x.clientMessageId !== p.clientMessageId))
        return
      }
      // Never left looking sent: it stays visibly failed with the server's
      // reason until the admin retries (same id, so no duplicate) or discards.
      setPending((all) =>
        all.map((x) => (x.clientMessageId === p.clientMessageId ? { ...x, status: 'failed', error } : x)),
      )
    },
  })

  /** Save an edit: the server decides whether it may still be edited, and its copy replaces ours. */
  async function saveEdit(target: EditTarget, body: string) {
    setEditing(null)
    if (body === target.body) return
    await act(async () => {
      const saved = await chatApi.editMessage(conversationId, target.messageId, body)
      setOlder((all) => all.map((x) => (x.id === saved.id ? { ...x, ...saved } : x)))
    })
    void queryClient.invalidateQueries({ queryKey: chatKeys.list })
  }

  function submit(input: ComposerSend) {
    const p: PendingSend = {
      clientMessageId: crypto.randomUUID(),
      body: input.body,
      visibility: input.visibility,
      files: input.files,
      replyToMessageId: reply?.messageId,
      mentions: input.mentions,
      speakAs: input.speakAs,
      sticker: input.sticker,
      clip: input.clip,
      status: 'sending',
    }
    setReply(null)
    setPending((all) => [...all, p])
    enqueueSend(p)
  }

  function retry(p: PendingSend) {
    const again = { ...p, status: 'sending' as const, error: undefined }
    setPending((all) => all.map((x) => (x.clientMessageId === p.clientMessageId ? again : x)))
    enqueueSend(again)
  }

  function enqueueSend(p: PendingSend) {
    sendChain.current = sendChain.current.then(() => send.mutateAsync(p)).catch(() => undefined)
  }

  /** Stop an upload that is still going: the message is never sent. */
  function cancelUpload(p: PendingSend) {
    cancelled.current.add(p.clientMessageId)
    aborters.current.get(p.clientMessageId)?.abort()
    setPending((all) => all.filter((x) => x.clientMessageId !== p.clientMessageId))
  }

  /** A message action that changes the thread: run it, then re-read the server's copy. */
  async function act(run: () => Promise<unknown>) {
    setActionError(null)
    try {
      await run()
    } catch (e) {
      setActionError(e)
    } finally {
      refreshThread()
    }
  }

  // PD-37 hooks: before the early returns, as every hook must be.
  const typers = useTypers(conversationId, staff?.id)
  const presence = usePresence(details.data?.members ?? [], staff?.id)

  if (latest.isLoading) return <LoadingState />
  if (latest.error) return <ErrorState error={latest.error} onRetry={() => void latest.refetch()} />

  const conv = details.data
  const group = conv ? isGroup(conv) : false
  const name = conv ? conversationName(conv, staff?.id, copy) : ''
  // PD-37: "Noura is typing…" (seated members only -- the server never sends
  // it to a reader without a seat), else, in a 1:1 with a colleague or a
  // teacher, their online / last seen as the server lets this viewer see it.
  const live = liveCopyFor(locale)
  const peer = !group ? (conv?.members ?? []).find((x) => x.actorId !== staff?.id) : undefined
  const peerState = peer ? presence.get(peer.actorId) : undefined
  const peerPresence = peerState
    ? peerState.online
      ? live.online
      : peerState.lastSeenAt
        ? live.lastSeen(dateTime(peerState.lastSeenAt))
        : null
    : null
  const muted = conv ? isMuted(conv) : false
  const pinned = !!conv?.viewerState?.pinned
  const archived = !!conv?.viewerState?.archived
  const favorite = !!conv?.viewerState?.favorite
  const memberCount = conv?.members?.length ?? 0
  const trialGroup = conv?.type === 'trial_group'
  const trialCopy = (p: { en: string; ar: string }) => (locale === 'ar' ? p.ar : p.en)
  // DEC-25: names only where more than two people talk (a chat of two says who it is in its header); someone only
  // overseeing a chat still sees them. The author is recorded either way.
  const showsSenders = showsSenderNames({
    isGroup: group,
    memberCount: conv?.memberCount,
    members: conv?.members,
    // A substitute or cover the server lets write here works this chat as much as a member does.
    viewerIsMember: (conv?.members ?? []).some((x) => x.actorId === staff?.id) || (conv?.type === 'direct' && conv.viewerMayWrite === true),
  })
  // PD-36: asked in while not a member -- the banner asks them to join (or step
  // into a 1:1) visibly; until then the composer waits (a client choice, PD-8 unchanged).
  const isMember = (conv?.members ?? []).some((x) => x.actorId === staff?.id)
  const summons =
    conv && viewerMention?.kind === 'summons' && !isMember && viewerMention.state === 'pending' ? viewerMention : null

  return (
    <>
      {/* One bar: who this is; the family's one urgent fact; ONE primary control (Call); the rest behind "more". */}
      <header className="thread-head">
        <Link to={backTo} className="btn btn--ghost btn--icon thread-head__back" aria-label={copy.back}>
          <Icon name="arrowBack" size={20} />
        </Link>
        {conv && (
          <button type="button" className="cw-head__who" onClick={onToggleInfo} aria-label={group ? copy.groupInfo : copy.contactInfo}>
            <ConversationAvatar c={conv} name={name} selfId={staff?.id} />
            <span className="thread-head__text">
              <span className="thread-head__name" dir="auto">
                {name} {isTrialGroup(conv) && <TrialBadge />}
              </span>
              <span className={peerState?.online ? 'thread-head__sub thread-head__sub--online' : 'thread-head__sub'}>
                {peerPresence ?? (
                  <>
                    <span className="thread-head__kind">
                      {copy.kind[conv.type] ?? conv.type}
                      {memberCount > 0 && copy.listSeparator.trimEnd()}
                    </span>
                    {memberCount > 0 && copy.membersCount(memberCount)}
                  </>
                )}
                {favorite && (
                  <span className="cw-row__mark cw-row__mark--favorite" title={copy.favoriteMark} aria-label={copy.favoriteMark}>
                    <Icon name="heart" size={14} />
                  </span>
                )}
                {muted && (
                  <span className="cw-row__mark" title={copy.mutedMark} aria-label={copy.mutedMark}>
                    <Icon name="bellOff" size={14} />
                  </span>
                )}
              </span>
              {conv.cover && (
                <span className="thread-head__cover" dir="auto">
                  {copy.coverLine(conv.cover)}
                </span>
              )}
              {(conv.labels ?? []).length > 0 && (
                <span className="cw-row__labels" aria-label={copy.labels}>
                  {conv.labels!.map((l) => (
                    <LabelChip key={l.id} label={l} />
                  ))}
                </span>
              )}
            </span>
          </button>
        )}
        {conv?.familyId && <FamilyFact familyId={conv.familyId} onOpen={infoShown ? undefined : onToggleInfo} />}
        <div className="cw-head__actions">
          {conv && <CallButton conversationId={conversationId} peerLabel={name} isGroup={group} />}
          {/* The context panel (the family's money, the conversation's details), shown or hidden: visible at every width. */}
          {conv && (
            <button
              type="button"
              className="btn btn--ghost btn--icon cw-head__panel"
              onClick={onToggleInfo}
              aria-pressed={infoShown}
              aria-label={copy.panelTabs}
              title={copy.panelTabs}
            >
              <Icon name="panel" size={20} />
            </button>
          )}
          {conv && (
            <Menu
              label={copy.chatActions}
              items={[
                { key: 'info', label: group ? copy.groupInfo : copy.contactInfo, icon: 'panel', onSelect: onToggleInfo },
                { key: 'unread', label: copy.markUnread, icon: 'eyeOff', onSelect: () => void markUnreadAndClose() },
                { key: 'search', label: copy.searchChat, icon: 'search', onSelect: () => setSearching(true) },
                { key: 'calls', label: copy.callHistory, icon: 'history', onSelect: () => setCallHistory(true) },
                { key: 'select', label: copy.select, icon: 'checkSquare', onSelect: () => setSelecting(true) },
                ...(canSchedule
                  ? [{ key: 'schedule', label: copy.scheduleCall, icon: 'calendar' as const, onSelect: () => setScheduling(true) }]
                  : []),
                ...(conv.lessonLink !== undefined
                  ? [
                      { key: 'lessonLink', label: shieldCopyFor(locale).changeLink, icon: 'link' as const, onSelect: () => setLinkDialog(true) },
                      ...(conv.lessonLink?.overridden
                        ? [{ key: 'lessonLinkReset', label: shieldCopyFor(locale).useAcademyLink, icon: 'refresh' as const, onSelect: () => void act(() => resetLessonLink(conversationId, queryClient)) }]
                        : []),
                    ]
                  : []),
                { key: 'labels', label: copy.labelsMenu, icon: 'tag', onSelect: () => setLabeling(true) },
                { key: 'theme', label: copy.chatTheme, icon: 'image', onSelect: () => setTheming(true) },
                { key: 'mute', label: muted ? copy.unmute : copy.mute, icon: muted ? 'notifications' : 'bellOff', onSelect: () => prefs.mute(conv.id, !muted) },
                { key: 'pin', label: pinned ? copy.unpin : copy.pin, icon: 'pin', onSelect: () => prefs.pin(conv.id, !pinned) },
                { key: 'favorite', label: favorite ? copy.unfavorite : copy.favorite, icon: 'heart', onSelect: () => prefs.favorite(conv.id, !favorite) },
                { key: 'archive', label: archived ? copy.unarchive : copy.archive, icon: 'archive', onSelect: () => prefs.archive(conv.id, !archived) },
                // Exporting copies family data out of the system: the super admin's alone (the server enforces it).
                ...(staff?.role === 'super_admin'
                  ? [{ key: 'export', label: copy.exportChat, icon: 'upload' as const, onSelect: () => setExporting(true) }]
                  : []),
                // What the inspection read holds that this thread does not show (the old "All conversations" page): the super admin's alone, and the server refuses it to anyone else.
                ...(staff?.role === 'super_admin'
                  ? [{ key: 'record', label: copy.fullRecord, icon: 'info' as const, onSelect: () => setFullRecord(true) }]
                  : []),
              ]}
            />
          )}
        </div>
      </header>

      {searching && (
        <ThreadSearch
          conversationId={conversationId}
          query={searchQ}
          onQuery={setSearchQ}
          onReveal={(id) => void reveal(id)}
          onClose={() => {
            setSearching(false)
            setSearchQ('')
          }}
        />
      )}

      {conv?.lessonLink && <LessonLinkBar link={conv.lessonLink} />}
      <PinnedBar conversationId={conversationId} scroller={scroller} />
      {linkDialog && <LessonLinkDialog conversationId={conversationId} current={conv?.lessonLink} onClose={() => setLinkDialog(false)} />}

      <div
        className={threadBackground(conv?.viewerState).className}
        style={threadBackground(conv?.viewerState).style}
        data-theme-key={conv?.viewerState?.theme ?? undefined}
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          const wasAtBottom = atBottom.current
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
          // Leaving the bottom: what is newest now is the last thing seen.
          if (wasAtBottom && !atBottom.current && newestSeq) setSeenSeq(Number(newestSeq))
          setAway(!atBottom.current)
          if (atBottom.current) {
            if (newestSeq) setSeenSeq(Number(newestSeq))
            reportRead.current()
          }
        }}
      >
        {cursor && (
          <div className="cw-older">
            <button type="button" className="btn btn--sm" onClick={() => void loadOlder()} disabled={loadingOlder}>
              {copy.loadOlder}
            </button>
          </div>
        )}
        {messages.length === 0 && shownPending.length === 0 ? (
          <EmptyState compact icon="conversations" title={copy.noMessages} />
        ) : (
          <ol className="athread" aria-live="polite">
            {messages.map((m, i) => {
              const prev = messages[i - 1]
              const newDay = !prev || dayLabel(prev.createdAt, locale) !== dayLabel(m.createdAt, locale)
              const side = sideOf(m, staff?.id)
              const runStart =
                newDay || !prev || prev.authorId !== m.authorId || sideOf(prev, staff?.id) !== side
              // A card Jawwid posted itself has no sender to picture or name.
              // The viewer's own internal note sits on their side, unnamed, like their messages.
              const ownNote = side === 'internal' && m.authorId === staff?.id
              const identity: Identity =
                side === 'out' || ownNote || side === 'system' || !showsSenders || m.authorKind === 'system' ? 'none' : runStart ? 'lead' : 'follow'
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <li className="athread__day">
                      <span>{dayLabel(m.createdAt, locale)}</span>
                    </li>
                  )}
                  {m.id === firstNewId && (
                    <li className="athread__new" role="separator" data-new-divider aria-label={copy.newDivider(newCount)}>
                      <span>{copy.newDivider(newCount)}</span>
                    </li>
                  )}
                  <MessageItem
                    m={m}
                    side={side}
                    identity={identity}
                    runStart={runStart}
                    selfId={staff?.id}
                    canModerate={staff?.role === 'manager'}
                    moderated={m.authorId !== staff?.id && moderates.has(m.authorKind)}
                    quoted={m.replyToMessageId ? byId.get(m.replyToMessageId) ?? null : undefined}
                    quotedGone={!!m.replyToMessageId && goneQuotes.has(m.replyToMessageId)}
                    onJumpToQuoted={m.replyToMessageId ? () => void jumpToQuoted(m.replyToMessageId!) : undefined}
                    onReply={() =>
                      setReply({ messageId: m.id, author: m.authorId === staff?.id ? copy.you : authorName(m, copy), preview: bodyPreview(m, copy) })
                    }
                    onReact={(emoji) => {
                      const mine = m.reactions?.find((r) => r.actorId === staff?.id)
                      void act(() =>
                        mine?.emoji === emoji ? chatApi.unreact(conversationId, m.id) : chatApi.react(conversationId, m.id, emoji),
                      )
                    }}
                    onStar={() => void act(() => (m.starred ? chatApi.unstar(conversationId, m.id) : chatApi.star(conversationId, m.id)))}
                    onForward={() => setForwarding([m.id])}
                    onSelectStart={() => {
                      setSelecting(true)
                      setSelected([m.id])
                    }}
                    selectMode={selecting}
                    isSelected={selected.includes(m.id)}
                    highlight={searching && searchable(searchQ) ? searchQ : undefined}
                    onToggleSelect={() => setSelected((all) => (all.includes(m.id) ? all.filter((x) => x !== m.id) : [...all, m.id]))}
                    onPin={() => void act(() => (m.pinned ? chatApi.unpin(conversationId, m.id) : chatApi.pin(conversationId, m.id)))}
                    onDeleteForMe={() => void act(() => chatApi.deleteForMe(conversationId, m.id))}
                    onDeleteForEveryone={() => void act(() => chatApi.deleteForEveryone(conversationId, m.id))}
                    onEdit={() => setEditing({ messageId: m.id, body: m.body ?? '' })}
                    onInfo={() => setInfoOf(m.id)}
                    onSaveSticker={() =>
                      void act(async () => {
                        await stickerApi.save(m.id)
                        void queryClient.invalidateQueries({ queryKey: stickerKeys.all })
                        flash(stickerCopyFor(locale).saved)
                      })
                    }
                    onOpenLesson={lessonIdOf(m) ? () => setRecordOf(lessonIdOf(m)) : undefined}
                  />
                </Fragment>
              )
            })}
            {shownPending.map((p) => (
              <li
                key={p.clientMessageId}
                className={`bubble-row ${p.visibility === 'internal' ? 'bubble-row--internal' : 'bubble-row--staff'}`}
                data-pending={p.status}
              >
                <div className="bubble" style={{ opacity: p.status === 'sending' ? 0.6 : 1 }}>
                  {p.sticker ? (
                    <span dir="auto">{copy.preview.sticker}</span>
                  ) : (
                    p.body && <span dir="auto">{p.body}</span>
                  )}
                  {!p.sticker && p.files.map((f, i) => (
                    <span key={i} className="bubble__attachment">
                      <Icon name="paperclip" size={14} />
                      <span dir="auto">{f.name}</span>
                    </span>
                  ))}
                  <span className="bubble__meta">
                    {p.status === 'sending' ? (p.files.length > 0 && !p.uploaded ? `${copy.uploading} ${(p.parts?.length ?? 0)}/${p.files.length}` : copy.sending) : null}
                  </span>
                  {p.status === 'sending' && p.files.length > 0 && !p.uploaded && (
                    <button type="button" className="btn btn--sm btn--ghost" onClick={() => cancelUpload(p)}>
                      {copy.cancelUpload}
                    </button>
                  )}
                </div>
                {p.status === 'failed' && (
                  <div className="cw-failed">
                    <Badge tone="danger">{copy.failed}</Badge>
                    <span role="alert">{errorText(p.error, locale, copy.offline)}</span>
                    <button type="button" className="btn btn--sm" onClick={() => retry(p)}>
                      {copy.retry}
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={() => setPending((all) => all.filter((x) => x.clientMessageId !== p.clientMessageId))}
                    >
                      {copy.discard}
                    </button>
                  </div>
                )}
              </li>
            ))}
            <TypingBubble typers={typers} showName={group} />
          </ol>
        )}
        {away && (
          <div className="cw-tobottom">
            <button
              type="button"
              className="cw-tobottom__btn"
              aria-label={unseen > 0 ? copy.toBottomUnread(unseen) : copy.toBottom}
              onClick={() => {
                const el = scroller.current
                if (!el) return
                atBottom.current = true
                el.scrollTo?.({ top: el.scrollHeight, behavior: 'smooth' })
                if (!el.scrollTo) el.scrollTop = el.scrollHeight
                setAway(false)
                if (newestSeq) setSeenSeq(Number(newestSeq))
                reportRead.current()
              }}
            >
              <Icon name="chevronDown" size={18} />
              {unseen > 0 && <span className="cw-tobottom__count">{unseen}</span>}
            </button>
          </div>
        )}
      </div>

      {actionError !== null && (
        <div className="banner banner--warn cw-action-error" role="alert">
          {actionErrorText(actionError, locale, copy)}
          <button type="button" className="btn btn--ghost btn--icon btn--sm" aria-label={copy.discard} onClick={() => setActionError(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {notice && (
        <div className="cw-notice" role="status">
          {notice}
        </div>
      )}

      {/* PD-30: which child is locked and why; the chat stays open (amendment 2026-11-06). */}
      <PaymentLockBanner lock={details.data?.paymentLock} />
      <PackageClosedBanner closure={details.data?.packageClosure} />
      <PackageExtrasBanner extras={details.data?.packageExtras} />

      {selecting ? (
        <div className="cw-select-bar" role="toolbar" aria-label={copy.selectedCount(selected.length)}>
          <button type="button" className="btn btn--ghost btn--icon" onClick={stopSelecting} aria-label={copy.cancelSelect} title={copy.cancelSelect}>
            <Icon name="close" size={18} />
          </button>
          <strong className="cw-select-bar__count">{copy.selectedCount(selected.length)}</strong>
          <div className="cw-select-bar__actions">
            <button type="button" className="btn btn--sm" disabled={selected.length === 0} onClick={() => setForwarding(selected)}>
              <Icon name="forward" size={14} />
              {copy.forward}
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={selected.length === 0}
              onClick={() =>
                void act(async () => {
                  for (const id of selected) await chatApi.star(conversationId, id)
                }).then(stopSelecting)
              }
            >
              <Icon name="star" size={14} />
              {copy.star}
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={selected.length === 0}
              onClick={() => {
                const text = messages
                  .filter((x) => selected.includes(x.id) && x.body && !x.deletedForAll)
                  .map((x) => x.body)
                  .join('\n')
                void navigator.clipboard?.writeText(text)
                flash(copy.copied)
                stopSelecting()
              }}
            >
              <Icon name="copy" size={14} />
              {copy.copy}
            </button>
            <button
              type="button"
              className="btn btn--sm"
              disabled={selected.length === 0}
              onClick={() =>
                void act(async () => {
                  for (const id of selected) await chatApi.deleteForMe(conversationId, id)
                }).then(stopSelecting)
              }
            >
              <Icon name="trash" size={14} />
              {copy.deleteForMe}
            </button>
          </div>
        </div>
      ) : (
        <>
        {summons && conv && <MentionBanner conversation={conv} mention={summons} onError={setActionError} />}
        {conv?.viewerState?.seat && !trialGroup && <SeatBar conversationId={conversationId} reason={conv.viewerState.seat.reason} />}
        {trialGroup && (
          <TrialGroupBar
            conversationId={conversationId}
            onChanged={() => void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(conversationId) })}
          />
        )}
        {/* Someone else's private chat that the viewer only reads: no composer, and it says so. Nothing sent from here
            could be attributed to either of its two members. */}
        {conv && isObserved(conv, staff?.id) && (
          <div className="banner banner--info" role="status" data-testid="observed-banner">
            {copy.observedBanner}
          </div>
        )}
        {/* A conversation the server says is closed to writing (an archived one): it opens read-only, with a small line. */}
        {conv && !isObserved(conv, staff?.id) && conv.viewerMayWrite === false && (
          <div className="banner banner--info" role="status" data-testid="read-only-line">
            {copy.readOnlyLine}
          </div>
        )}
        {!summons && !(conv && isObserved(conv, staff?.id)) && !(conv && conv.viewerMayWrite === false) && <DraftStrip conversationId={conversationId} drafts={colleagueDrafts} />}
        {!summons && !(conv && isObserved(conv, staff?.id)) && !(conv && conv.viewerMayWrite === false) && <ChatComposer
          onRestoreReply={restoreReply}
          onDraftSent={refreshThread}
          extraItems={[
            ...(trialGroup ? [{ key: 'trial', label: trialCopy(TR.cardLabel), icon: 'calendar' as const, onSelect: () => setTrialCard(true) }] : []),
            ...lessonCards.items,
          ]}
          onSend={submit}
          speakAsName={conv?.speakAs?.supervisorName ?? null}
          reply={reply}
          onCancelReply={() => setReply(null)}
          editing={editing}
          onSaveEdit={(body) => editing && void saveEdit(editing, body)}
          onCancelEdit={() => setEditing(null)}
          conversationId={conversationId}
          autoStartVoice={searchParams.get('voice') === '1'}
          onVoiceAutoStarted={() => setSearchParams({}, { replace: true })}
          onVoiceSent={() => void queryClient.invalidateQueries({ queryKey: chatKeys.messages(conversationId) })}
        />}
        </>
      )}
      {lessonCards.dialog}
      {recordOf && <LessonRecordDialog lessonId={recordOf} conversationId={conversationId} onClose={() => setRecordOf(null)} />}

      {trialCard && <TrialCardDialog conversationId={conversationId} onRecorded={refreshThread} onClose={() => setTrialCard(false)} />}

      {theming && conv && <ThemeDialog conversation={conv} onClose={() => setTheming(false)} />}
      {callHistory && <CallHistoryDialog conversationId={conversationId} onClose={() => setCallHistory(false)} />}

      {scheduling && conv && (
        <ScheduleCallDialog
          conversation={conv}
          onClose={() => setScheduling(false)}
          onScheduled={(chatName) => {
            setScheduling(false)
            flash(callsCopy.scheduled(chatName))
          }}
        />
      )}

      {infoOf && <MessageInfoDialog conversationId={conversationId} messageId={infoOf} onClose={() => setInfoOf(null)} />}

      {fullRecord && conv && <FullRecordSheet conversationId={conv.id} onClose={() => setFullRecord(false)} />}
      {exporting && (
        <ExportDialog
          conversationId={conversationId}
          onClose={() => setExporting(false)}
          onDone={() => {
            setExporting(false)
            flash(copy.exportDone)
          }}
        />
      )}

      {labeling && conv && (
        <LabelsDialog conversationId={conv.id} ownerId={labelOwnerFor(conv, supTabsQuery.data, staff?.id)} current={conv.labels ?? []} onClose={() => setLabeling(false)} />
      )}

      {forwarding && (
        <ForwardDialog
          conversationId={conversationId}
          messageIds={forwarding}
          onClose={() => setForwarding(null)}
          onDone={(n) => {
            setForwarding(null)
            stopSelecting()
            flash(copy.forwardDone(n))
          }}
        />
      )}
    </>
  )
}

/**
 * The viewer's own background for this chat: a preset, a photo (dimmed in CSS),
 * or the default. Only the background behind the messages changes.
 */
function threadBackground(state: ChatConversation['viewerState']): { className: string; style?: CSSProperties } {
  const classes = ['thread-body']
  if (state?.theme) classes.push('cw-bg', `cw-bg--${state.theme}`)
  if (state?.wallpaperUrl) {
    classes.push('cw-bg--photo')
    return { className: classes.join(' '), style: { ['--cw-wall' as string]: `url("${state.wallpaperUrl}")` } }
  }
  return { className: classes.join(' ') }
}

function MessageItem({
  m,
  side,
  identity,
  runStart,
  selfId,
  canModerate,
  moderated,
  quoted,
  quotedGone,
  onJumpToQuoted,
  onReply,
  onReact,
  onStar,
  onForward,
  onSelectStart,
  selectMode,
  isSelected,
  highlight,
  onToggleSelect,
  onPin,
  onDeleteForMe,
  onDeleteForEveryone,
  onEdit,
  onInfo,
  onSaveSticker,
  onOpenLesson,
}: {
  m: ChatMessage
  side: Side
  identity: Identity
  runStart: boolean
  selfId: string | undefined
  canModerate: boolean
  /** PD-14: someone else's message this admin moderates here -- edit and delete at any time. */
  moderated: boolean
  /** The message this one replies to: the message, null when it is not loaded, undefined when it is no reply. */
  quoted: ChatMessage | null | undefined
  /** The original is deleted, or could not be found in the whole history. */
  quotedGone?: boolean
  onJumpToQuoted?: () => void
  onReply: () => void
  onReact: (emoji: string) => void
  onStar: () => void
  onForward: () => void
  onSelectStart: () => void
  selectMode: boolean
  isSelected: boolean
  /** While searching: the term to mark in the text. */
  highlight?: string
  onToggleSelect: () => void
  onPin: () => void
  onDeleteForMe: () => void
  onDeleteForEveryone: () => void
  onEdit: () => void
  /** PD-15: a lesson card opens its lesson's record (correct, edit, delete / resend). */
  onOpenLesson?: () => void
  /** PD-37: who read it, who has it (the server answers staff and the author). */
  onInfo: () => void
  /** PD-90: "حفظ الستيكر" -- keep this sticker in My stickers. */
  onSaveSticker: () => void
}) {
  const { locale, time } = useI18n()
  const copy = chatCopyFor(locale)
  const [who, setWho] = useState(false)
  const [stickerMenu, setStickerMenu] = useState<{ x: number; y: number } | null>(null)

  if (side === 'system') {
    return (
      <li className="bubble-row bubble-row--system">
        <span className="sys-pill">
          {systemText(m.body, copy)}
          <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
        </span>
      </li>
    )
  }

  const mine = m.authorId === selfId
  // A hint only: the server decides (the author within the window, or -- PD-14 --
  // an admin moderating it at any time; a published text either way).
  const editable =
    (moderated || (mine && Date.now() - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS)) &&
    !m.deletedForAll &&
    m.type === 'text' &&
    m.moderation === 'published' &&
    !!m.body
  const live = !m.deletedForAll
  // PD-90: a sticker is its picture alone, no bubble, no caption (its words are on the picture). One this client
  // cannot draw (no readable picture) falls back to the ordinary message below.
  const stickerImage = live && m.sticker === true && m.type !== 'card' ? m.attachments.find((a) => a.kind === 'image' && !!a.url) : undefined
  const isSticker = !!stickerImage
  // PD-13: a scheduled-call card is drawn with its Join button; any other card
  // (or one this client cannot read) keeps showing its plain-text body.
  const readCall =
    live && m.type === 'card' && m.card && SCHEDULED_CALL_CARD_KINDS.has(m.card.kind)
      ? readScheduledCallCard(m.card.payload)
      : null
  // The card's `when` is a sentence the server wrote once, in one language and
  // with its own digits. The instant itself is in the payload: it is set here,
  // on the academy's clock, in the UI language. Without the instant the
  // server's sentence stays, with its digits folded to Western ones (DD-09).
  const callCard = readCall && {
    ...readCall,
    when: readCall.startsAt ? callWhen(readCall.startsAt, locale) : readCall.when ? westernDigits(readCall.when) : null,
  }
  // PD-31: a moved lesson's card draws "previous → new" on the academy's clock.
  const movedCard = live && m.type === 'card' && m.card?.kind === 'lesson_moved' ? readLessonMovedCard(m.card.payload) : null
  // An excused lesson's reason and its make-up's time; a make-up's day, date and time.
  const excuseCard = live && m.type === 'card' && m.card ? readLessonExcuseCard(m.card.kind, m.card.payload) : null
  // CHATSCHED-002: a card that announced a time says where its lesson stands now.
  const nowCard = live && m.type === 'card' && m.card && TIMED_CARD_KINDS.has(m.card.kind) && typeof m.card.payload.lessonId === 'string'
    ? { lessonId: m.card.payload.lessonId, startsAt: typeof m.card.payload.startsAt === 'string' ? m.card.payload.startsAt : null }
    : null
  // PD-35 B6: a case escalated to this department, linked to Escalations.
  const caseCard = live && m.type === 'card' && m.card?.kind === 'case_escalated' ? readCaseEscalatedCard(m.card.payload) : null
  // A booked trial carries its instant: it is set here in the UI language, like a scheduled call.
  const trialCard = live && m.type === 'card' && m.card?.kind === 'trial_booked' ? readTrialBookedCard(m.card.payload) : null
  const reactions = summarize(m.reactions ?? [], selfId, copy.reactionsYou, copy.reactionsUnknown)
  // A card is a reference, not something somebody typed: it is drawn as a ruled card, not a bubble.
  const isCard = live && m.type === 'card'
  const edge = isCard ? cardEdge(m.card?.kind) : null
  const tone = toneOfKind(m.authorKind)
  // What used to be a one-line system note is drawn as a card now, and stays
  // what it was: a notice. It offers no message actions and is not selectable.
  // (A lesson's excuse card always was a message, and keeps its menu.)
  const notice = m.authorKind === 'system' && m.type === 'card' && !excuseCard
  const selectable = selectMode && !notice
  // A lesson report's card is changed only from its lesson record (PD-15).
  const reportCard = m.type === 'card' && m.card?.kind === 'lesson_report'
  const items: MenuItem[] = live
    ? [
        ...(onOpenLesson ? [{ key: 'lesson', label: journeyCopyFor(locale).openRecord, icon: 'academy' as const, onSelect: onOpenLesson }] : []),
        { key: 'reply', label: copy.reply, icon: 'reply', onSelect: onReply },
        ...(editable ? [{ key: 'edit', label: copy.edit, icon: 'pencil' as const, onSelect: onEdit }] : []),
        // Only what may leave its conversation; the server re-checks both ends.
        ...(m.moderation === 'published' && m.type !== 'card'
          ? [{ key: 'forward', label: copy.forward, icon: 'forward' as const, onSelect: onForward }]
          : []),
        ...(isSticker && m.moderation === 'published'
          ? [{ key: 'save-sticker', label: stickerCopyFor(locale).save, icon: 'download' as const, onSelect: onSaveSticker }]
          : []),
        { key: 'select', label: copy.select, icon: 'checkSquare' as const, onSelect: onSelectStart },
        { key: 'star', label: m.starred ? copy.unstar : copy.star, icon: 'star' as const, onSelect: onStar },
        // Only a published message can be pinned; the server decides who may write here.
        ...(m.moderation === 'published'
          ? [{ key: 'pin', label: m.pinned ? copy.unpinMessage : copy.pinMessage, icon: 'pin' as const, onSelect: onPin }]
          : []),
        ...(m.body
          ? [{ key: 'copy', label: copy.copy, icon: 'copy' as const, onSelect: () => void navigator.clipboard?.writeText(m.body ?? '') }]
          : []),
        // PD-37: Message info, for any published message -- Admin Web is staff,
        // and the server answers staff (and the author) only.
        ...(m.moderation === 'published'
          ? [{ key: 'info', label: liveCopyFor(locale).messageInfo, icon: 'info' as const, onSelect: onInfo }]
          : []),
        { key: 'delete-me', label: copy.deleteForMe, icon: 'trash', onSelect: onDeleteForMe },
        // The server allows it to the author within the window, a manager, or an
        // admin moderating it (PD-14); it answers anyone else.
        ...((mine || canModerate || moderated) && !reportCard
          ? [{ key: 'delete-all', label: copy.deleteForEveryone, icon: 'trash' as const, danger: true, onSelect: onDeleteForEveryone }]
          : []),
      ]
    : [{ key: 'delete-me', label: copy.deleteForMe, icon: 'trash', onSelect: onDeleteForMe }]

  return (
    <li
      className={`bubble-row ${SIDE_CLASS[side]} cw-msg${mine ? ' cw-msg--mine' : ''}${runStart ? ' cw-msg--run-start' : ''}${identity !== 'none' ? ' cw-msg--with-sender' : ''}${selectable ? ' cw-msg--selectable' : ''}${isSelected ? ' cw-msg--selected' : ''}${m.mentionsViewer && !m.deletedForAll ? ' cw-msg--mentions-me' : ''}${isCard ? ` cw-msg--card cw-msg--card-${edge}` : ''}${notice ? ' cw-msg--notice' : ''}`}
      data-seq={m.seq ?? undefined}
      data-msg-id={m.id}
      onClick={selectable ? onToggleSelect : undefined}
    >
      <div className="cw-msg__line">
        {selectable && (
          <input
            type="checkbox"
            className="cw-msg__check"
            checked={isSelected}
            onChange={onToggleSelect}
            onClick={(e) => e.stopPropagation()}
            aria-label={`${copy.select}: ${bodyPreview(m, copy)}`}
          />
        )}
        {identity === 'lead' && (
          <span className={`cw-msg__avatar cw-who cw-who--${tone}`} title={authorName(m, copy)}>
            <Avatar name={authorName(m, copy)} seed={m.authorId ?? m.authorKind} src={m.authorAvatarUrl} />
          </span>
        )}
        {identity === 'follow' && <span className="cw-msg__avatar" aria-hidden="true" />}
        <div className={isSticker ? 'bubble bubble--sticker' : 'bubble'}>
          {identity === 'lead' && (
            <span className="cw-sender">
              <span className={`cw-sender__name cw-sender__name--${tone}`} dir="auto">
                {authorName(m, copy)}
              </span>
              <span className={`kind-chip kind-chip--${m.authorKind}`}>{copy.role[m.authorKind] ?? m.authorKind}</span>
            </span>
          )}
          {m.forwarded && (
            <span className="cw-forwarded">
              <Icon name="forward" size={12} />
              {copy.forwarded}
            </span>
          )}
          {/* PD-21: an administrator wrote this in a support session, as its author. */}
          {m.sentBySupport && (
            <span className="cw-forwarded cw-support">
              <Icon name="info" size={12} />
              {copy.sentBySupport}
            </span>
          )}
          {/* A substitute wrote this under the primary's name: everyone inside sees who really did (the parent never does). */}
          {m.attribution?.viaCover ? (
            <span className="cw-forwarded cw-support" title={m.attribution.sender.name ?? undefined} data-attribution={m.attribution.mine ? 'mine-covering' : m.attribution.underMyName ? 'under-my-name' : 'covering'}>
              <Icon name="info" size={12} />
              {!m.attribution.shownAs?.name
                ? copy.sentByCovering(m.attribution.sender.name ?? m.authorDisplayName ?? '')
                : m.attribution.mine
                  ? copy.sentByYouCovering(m.attribution.shownAs.name)
                  : m.attribution.underMyName
                    ? copy.sentByForYou(m.attribution.sender.name ?? '')
                    : copy.sentBySubstitute(m.attribution.sender.name ?? '', m.attribution.shownAs.name)}
            </span>
          ) : (
            m.sentBy && (
              <span className="cw-forwarded cw-support" title={m.sentBy.name ?? undefined}>
                <Icon name="info" size={12} />
                {copy.sentBySubstitute(m.sentBy.name ?? '', m.authorDisplayName ?? '')}
              </span>
            )
          )}
          {side === 'internal' && (
            <span className="bubble__flag" title={copy.internal}>
              <Icon name="lock" size={14} />
              {copy.staffOnlyShort}
            </span>
          )}
          {quoted !== undefined && live && (
            <div
              className={`cw-quote cw-quote--inline${onJumpToQuoted && !quoted?.deletedForAll && !quotedGone ? ' cw-quote--tap' : ''}`}
              role={onJumpToQuoted && !quoted?.deletedForAll && !quotedGone ? 'button' : undefined}
              tabIndex={onJumpToQuoted && !quoted?.deletedForAll && !quotedGone ? 0 : undefined}
              onClick={quoted?.deletedForAll || quotedGone ? undefined : onJumpToQuoted}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !quoted?.deletedForAll && !quotedGone) {
                  e.preventDefault()
                  onJumpToQuoted?.()
                }
              }}
            >
              {quoted?.deletedForAll || quotedGone ? (
                <span className="cw-quote__text" dir="auto">{copy.quotedDeleted}</span>
              ) : (
                <>
                  <span className="cw-quote__author" dir="auto">
                    {quoted ? (quoted.authorId === selfId ? copy.you : authorName(quoted, copy)) : copy.quotedMissing}
                  </span>
                  {quoted && <span className="cw-quote__text" dir="auto">{bodyPreview(quoted, copy)}</span>}
                </>
              )}
            </div>
          )}
          {m.deletedForAll ? (
            <em className="bubble__deleted">{copy.deleted}</em>
          ) : callCard && m.card && m.conversationId ? (
            <ScheduledCallCard cardKind={m.card.kind} card={callCard} conversationId={m.conversationId} />
          ) : movedCard ? (
            <LessonMovedCard card={movedCard} />
          ) : excuseCard ? (
            <LessonExcuseCard card={excuseCard} />
          ) : caseCard ? (
            <CaseEscalatedCard payload={caseCard} />
          ) : trialCard ? (
            <PlainCard
              title={[copy.cardTrial, trialCard.who ?? trialCard.students.join(copy.listSeparator)].filter(Boolean).join(': ')}
              lines={[
                copy.cardWhen(callWhen(trialCard.startsAt, locale)),
                ...(trialCard.minutes !== null ? [copy.cardLength(trialCard.minutes)] : []),
                ...(trialCard.level ? [copy.cardLevel(trialCard.level)] : []),
              ]}
              highlight={highlight}
              tone="act"
            />
          ) : isSticker && stickerImage ? (
            <>
              {m.stickerVideo?.url ? (
                <span
                  data-testid="sticker-video-bubble"
                  onContextMenu={(e) => {
                    if (m.moderation !== 'published') return
                    e.preventDefault()
                    setStickerMenu(menuPoint(e))
                  }}
                >
                  <StickerClipPlayer
                    video={{ url: m.stickerVideo.url, durationMs: m.stickerVideo.durationMs ?? undefined, hasAudio: m.stickerVideo.hasAudio }}
                    poster={stickerImage.thumbnailUrl ?? stickerImage.url ?? undefined}
                    alt={m.body || copy.preview.sticker || ''}
                  />
                </span>
              ) : (
              <img
                className="stk-image"
                src={stickerImage.thumbnailUrl ?? stickerImage.url ?? undefined}
                alt={m.body || copy.preview.sticker || ''}
                loading="lazy"
                data-testid="sticker-image"
                onContextMenu={(e) => {
                  if (m.moderation !== 'published') return
                  e.preventDefault()
                  setStickerMenu(menuPoint(e))
                }}
              />
              )}
              {m.shield && m.body && <ShieldText body={m.body} spans={m.shield.spans ?? []} />}
              {m.shield && <ShieldPanel message={m} />}
              {stickerMenu && (
                <ContextMenu
                  at={stickerMenu}
                  label={stickerCopyFor(locale).sticker}
                  items={[{ key: 'save', label: stickerCopyFor(locale).save, onSelect: onSaveSticker }]}
                  onClose={() => setStickerMenu(null)}
                />
              )}
            </>
          ) : (
            <>
              {m.attachments.map((a) => (
                <AttachmentView key={a.id} a={a} copy={copy} />
              ))}
              {m.body &&
                (isCard ? (
                  // A card this client cannot draw: the server's own words for it, its first line as the card's title.
                  // What Jawwid wrote itself takes Western digits; a person's own words in a card are left as typed.
                  <FallbackCard
                    text={m.authorKind === 'system' ? westernDigits(cardFallbackText(m.body)) : cardFallbackText(m.body)}
                    highlight={highlight}
                    tone={edge ?? 'info'}
                  />
                ) : (
                  m.shield?.spans?.length && !highlight ? (
                    <ShieldText body={m.body} spans={m.shield.spans} />
                  ) : (
                    <span dir="auto">
                      {highlight ? <Highlighted text={m.body} query={highlight} /> : <MentionText body={m.body} mentions={m.mentions} selfId={selfId} />}
                    </span>
                  )
                ))}
              {m.shield && <ShieldPanel message={m} />}
            </>
          )}
          {nowCard && m.conversationId && (
            <LessonNowNote conversationId={m.conversationId} lessonId={nowCard.lessonId} shownStartsAt={nowCard.startsAt} />
          )}
          <span className="bubble__meta">
            {m.pinned && (
              <span className="cw-mark" title={copy.pinnedMessageMark} aria-label={copy.pinnedMessageMark}>
                <Icon name="pin" size={12} />
              </span>
            )}
            {m.starred && (
              <span className="cw-mark cw-mark--star" title={copy.starredMark} aria-label={copy.starredMark}>
                <Icon name="star" size={12} />
              </span>
            )}
            {m.moderation === 'pending' && <Badge tone="waiting">{copy.pending}</Badge>}
            {m.moderation === 'rejected' && <Badge tone="danger">{copy.rejected}</Badge>}
            {m.editedAt && !m.deletedForAll && (
              <span className="cw-edited" title={time(m.editedAt)}>
                {copy.edited}
              </span>
            )}
            <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
            {/* Delivery ticks tell the family's side; a note or a card has none to tell. */}
            {mine && side !== 'internal' && !isCard && <Ticks status={m.status} />}
          </span>
        </div>
        {!selectMode && !notice && <Menu
          label={copy.messageActions}
          className="cw-msg__menu"
          align={side === 'out' ? 'end' : 'start'}
          items={items}
          header={
            live
              ? (close) => (
                  <div className="cw-react-row" role="group" aria-label={copy.react}>
                    {QUICK_REACTIONS.map((e) => (
                      <button
                        key={e}
                        type="button"
                        className="cw-react-row__emoji"
                        aria-label={`${copy.react} ${e}`}
                        aria-pressed={reactions.find((r) => r.emoji === e)?.mine ?? false}
                        onClick={() => {
                          close()
                          onReact(e)
                        }}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                )
              : undefined
          }
        />}
      </div>
      {reactions.length > 0 && (
        <div className="cw-reactions">
          {reactions.map((r) => (
            <button
              key={r.emoji}
              type="button"
              className={r.mine ? 'cw-reaction cw-reaction--mine' : 'cw-reaction'}
              aria-pressed={r.mine}
              aria-label={`${r.emoji} ${r.count}: ${r.names.join('، ')}`}
              title={r.names.join('، ')}
              onClick={() => onReact(r.emoji)}
            >
              {r.emoji} {r.count > 1 && <span>{r.count}</span>}
            </button>
          ))}
          <button type="button" className="cw-reaction cw-reaction--who" onClick={() => setWho(true)}>
            {copy.reactionsWho}
          </button>
        </div>
      )}
      {who && <ReactionsWho reactions={reactions} onClose={() => setWho(false)} />}
    </li>
  )
}

/** A card drawn from its plain words: the first line is its title, the rest its facts. */
function FallbackCard({ text, highlight, tone }: { text: string; highlight?: string; tone: CardTone }) {
  const [title = '', ...lines] = text.split('\n').filter((line) => line.trim() !== '')
  return <PlainCard title={title} lines={lines} highlight={highlight} tone={tone} />
}

type CardTone = ReturnType<typeof cardEdge>
/** What a card is, said by its glyph's colour, never by a stripe: teal information, amber "asks someone to act", red a problem. */
const CARD_GLYPH: Record<CardTone, 'info' | 'clock' | 'alert'> = { info: 'info', act: 'clock', problem: 'alert' }

/** A reference card in words: its glyph, a title, then its facts line by line. */
function PlainCard({ title, lines, highlight, tone }: { title: string; lines: string[]; highlight?: string; tone: CardTone }) {
  const show = (line: string) => (highlight ? <Highlighted text={line} query={highlight} /> : line)
  return (
    <span className={`cw-card cw-card--${tone}`}>
      <span className="cw-card__glyph" aria-hidden="true">
        <Icon name={CARD_GLYPH[tone]} size={18} />
      </span>
      <span className="cw-card__text">
        <strong className="cw-card__title" dir="auto">
          {show(title)}
        </strong>
        {lines.map((line, i) => (
          <span key={i} className="cw-card__line" dir="auto">
            {show(line)}
          </span>
        ))}
      </span>
    </span>
  )
}

function summarize(reactions: Array<{ actorId: string; emoji: string; actorName?: string }>, selfId: string | undefined, you: string, unknown: string) {
  const out = new Map<string, { emoji: string; count: number; mine: boolean; names: string[] }>()
  for (const r of reactions) {
    const e = out.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, names: [] }
    e.count += 1
    if (r.actorId === selfId) e.mine = true
    e.names.push(r.actorId === selfId ? you : (r.actorName ?? unknown))
    out.set(r.emoji, e)
  }
  return [...out.values()]
}

/** WhatsApp-style: every person who reacted, with their emoji (owner, 2026-12-22). */
function ReactionsWho({ reactions, onClose }: { reactions: Array<{ emoji: string; names: string[] }>; onClose: () => void }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  return (
    <Dialog title={copy.reactionsWho} onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>{copy.close}</button>}>
      <ul className="cw-who">
        {reactions.flatMap((r) =>
          r.names.map((name, i) => (
            <li key={`${r.emoji}-${i}`} className="cw-who__row">
              <span className="cw-who__emoji" aria-hidden="true">{r.emoji}</span>
              <bdi className="cw-who__name">{name}</bdi>
            </li>
          )),
        )}
      </ul>
    </Dialog>
  )
}

function AttachmentView({ a, copy }: { a: ChatAttachment; copy: ChatCopy }) {
  if (!a.url) {
    return (
      <span className="bubble__attachment">
        <Icon name="paperclip" size={14} />
        {copy.preview[a.kind] ?? copy.attachment}
      </span>
    )
  }
  if (a.kind === 'image') {
    return (
      <a href={a.url} target="_blank" rel="noreferrer" className="cw-media">
        <img src={a.thumbnailUrl ?? a.url} alt={a.originalName ?? copy.preview.image ?? ''} loading="lazy" />
      </a>
    )
  }
  if (a.kind === 'video') return <video className="cw-media" src={a.url} controls preload="metadata" />
  if (a.kind === 'voice') return <VoiceNotePlayer url={a.url} durationMs={a.durationMs} copy={copy} />
  return (
    <a href={a.url} target="_blank" rel="noreferrer" className="bubble__attachment">
      <Icon name="paperclip" size={14} />
      <span dir="auto">{a.originalName ?? copy.attachment}</span>
    </a>
  )
}

/**
 * The conversation's pinned messages (at most three), WhatsApp-style: one bar
 * under the header showing a pin; tapping it scrolls to that message and moves
 * the bar on to the next. Only pins this viewer could read are listed.
 */
function PinnedBar({ conversationId, scroller }: { conversationId: string; scroller: React.RefObject<HTMLDivElement | null> }) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const pins = useQuery({ queryKey: chatKeys.pins(conversationId), queryFn: () => chatApi.pins(conversationId) })
  const list = pins.data ?? []
  const [index, setIndex] = useState(0)
  if (list.length === 0) return null
  // Newest first, as WhatsApp shows it; the counter reads oldest = 1.
  const shown = list[list.length - 1 - (index % list.length)]!
  const position = list.length - (index % list.length)
  const m = shown.message

  return (
    <button
      type="button"
      className="cw-pinned"
      aria-label={`${copy.pinnedBar(position, list.length)}${list.length > 1 ? ` · ${copy.pinnedNext}` : ''}`}
      onClick={() => {
        setIndex((i) => i + 1)
        // Matched by value, not by building a selector from the id.
        const el = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-msg-id]') ?? [])].find(
          (node) => node.dataset.msgId === m.id,
        )
        el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
        el?.classList.add('cw-msg--flash')
        setTimeout(() => el?.classList.remove('cw-msg--flash'), 1200)
      }}
    >
      {list.length > 1 && (
        <span className="cw-pinned__ticks" aria-hidden="true">
          {list.map((p, i) => (
            <span key={p.message.id} className={i === position - 1 ? 'cw-pinned__tick cw-pinned__tick--on' : 'cw-pinned__tick'} />
          ))}
        </span>
      )}
      <Icon name="pin" size={16} />
      <span className="cw-pinned__text">
        <span className="cw-pinned__label">{copy.pinnedBar(position, list.length)}</span>
        <span className="cw-pinned__body" dir="auto">
          {m.sticker ? copy.preview.sticker : m.body || (copy.preview[m.attachments[0]?.kind ?? m.type] ?? copy.attachment)}
        </span>
      </span>
    </button>
  )
}

/** The lesson a lesson card is about (its payload's lessonId), or null. */
function lessonIdOf(m: ChatMessage): string | null {
  if (m.type !== 'card' || !m.card || !LESSON_CARD_KINDS.has(m.card.kind) || m.deletedForAll) return null
  const id = m.card.payload.lessonId
  return typeof id === 'string' ? id : null
}
