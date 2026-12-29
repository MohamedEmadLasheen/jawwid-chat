import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ROLE_LABEL } from '@/features/profile/copy'
import { Icon } from '@/shared/components/Icon'
import { Menu, type MenuItem } from '@/shared/components/Menu'
import { chatCopyFor } from './copy'
import { VoiceRecorder } from './VoiceRecorder'
import { matchQuickReplies, QuickRepliesDialog, useQuickReplies } from './QuickRepliesDialog'
import { chatApi, chatKeys, type MentionCandidates, type SendMention } from './chatApi'
import { activeMentionQuery, insertMention, spansFor, type PickedMention } from './mentions'
import { useTypingSignal } from './useTyping'
import { useDraftSync } from './useDraftSync'
import type { Adopted } from './draftSession'
import { HeldAttachments } from './DraftStrip'
import { ScheduleMenu } from './ScheduledSend'
import { StickerPanel, useStickerHome } from './StickerPanel'
import { EmojiButton, insertAtCaret } from '../emoji'
import { StickerMaker } from './StickerMaker'
import { videoStickerSend, type StickerClip } from './stickerVideo'
import { stickerCopyFor } from './stickerCopy'
import { MESSAGE_COUNTER_FROM, MESSAGE_MAX_CHARACTERS, messageLength, messageTooLong } from './messageLength'

export interface ComposerSend {
  body: string
  visibility: 'customer' | 'internal'
  files: File[]
  /** PD-36: the "@..." spans in `body`, found at send time. */
  mentions: SendMention[]
  /** PD-61: 'supervisor' = shown under the responsible supervisor's name, for this message only. */
  speakAs?: 'supervisor'
  /** PD-90: a ready sticker by id, or a new one (`create`, the one WebP is in `files`, its words in `body`). */
  sticker?: { id: string } | { create: true }
  /** PD-90 video stickers: the converted clip, sent next to the poster WebP in `files`. */
  clip?: StickerClip
}

/** One row of the @ list: a person, or (never for staff, but drawn if offered) a role. */
type MentionOption =
  | { kind: 'person'; person: MentionCandidates['people'][number] }
  | { kind: 'role'; role: 'supervisor' | 'admin' }

/** The viewer's own message being edited, and the wording it has now. */
export interface EditTarget {
  messageId: string
  body: string
}

export interface ReplyTarget {
  messageId: string
  author: string
  preview: string
}

const MAX_LINES_PX = 160
/** Below this the bar holds the short placeholder only. */
const HINT_MIN_WIDTH = 460

/**
 * The message box: one bar -- attach, the text, send -- like every messaging
 * app, with the Message / Internal note choice above it. Internal is staff-only
 * by construction (the server refuses it for parents and teachers), and while
 * it is on the whole composer turns gold paper, under the lock-note mark and
 * its words, so a note is never sent to a family by mistake.
 */
/** Plain Enter sends only on a device with a physical keyboard and fine pointer; touch keeps Enter as a new line.
 *  Decided by the device, not the key event (a phone's return key fires keydown Enter too). */
const enterSends = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
  !window.matchMedia('(pointer: coarse)').matches

export function ChatComposer({
  onSend,
  reply,
  onCancelReply,
  conversationId,
  autoStartVoice = false,
  onVoiceAutoStarted,
  onVoiceSent,
  editing = null,
  onSaveEdit,
  onCancelEdit,
  extraItems = [],
  speakAsName = null,
  onRestoreReply,
  onDraftSent,
}: {
  /** PD-95: a saved draft carries the message it replies to: the thread puts it back as the reply (null = none). */
  onRestoreReply?: (messageId: string | null) => void
  /** PD-95: the draft itself was sent (it held a photo or recording): the thread re-reads its messages. */
  onDraftSent?: () => void
  onSend: (input: ComposerSend) => void
  /** PD-61: the supervisor this viewer may choose to be shown as (management and supervisors); null = no choice. */
  speakAsName?: string | null
  /** Editing one of the viewer's messages: the box holds its text, Ctrl/Cmd+Enter saves. */
  editing?: EditTarget | null
  onSaveEdit?: (body: string) => void
  onCancelEdit?: () => void
  reply: ReplyTarget | null
  onCancelReply: () => void
  conversationId: string
  /** "Record voice message" from the call window opens the chat recording. */
  autoStartVoice?: boolean
  onVoiceAutoStarted?: () => void
  onVoiceSent?: () => void
  /**
   * More "+" actions this conversation offers: a trial group's "Trial" card, and
   * (PD-15) the lesson cards the server offers in a family's group.
   */
  extraItems?: MenuItem[]
}) {
  const { locale } = useI18n()
  const copy = chatCopyFor(locale)
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [visibility, setVisibility] = useState<'customer' | 'internal'>('customer')
  const isInternal = visibility === 'internal'
  // PD-61: per message, never sticky: every message starts under the sender's own name.
  const [asSupervisor, setAsSupervisor] = useState(false)
  // PD-37: "typing…" reaches every seated member -- the family too -- so an
  // internal note (staff only) and an edit announce nothing.
  const typing = useTypingSignal(conversationId)
  const stopTyping = typing.stop
  useEffect(() => {
    if (isInternal) stopTyping()
  }, [isInternal, stopTyping])
  const input = useRef<HTMLTextAreaElement>(null)
  // The placeholder says how to send only where the bar has room for the sentence;
  // on a phone or beside an open panel it would be cut under the buttons.
  const bar = useRef<HTMLDivElement>(null)
  const [roomy, setRoomy] = useState(true)
  useEffect(() => {
    const el = bar.current
    if (!el || typeof ResizeObserver !== 'function') return
    const measure = () => setRoomy(el.clientWidth === 0 || el.clientWidth >= HINT_MIN_WIDTH)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // PD-90: the sticker button shows only where the server says stickers are on for this account.
  const stickerHome = useStickerHome()
  const stickersOn = stickerHome.data?.enabled === true && !editing
  const stickerCopy = stickerCopyFor(locale)
  const [stickerOpen, setStickerOpen] = useState(false)
  const [maker, setMaker] = useState(false)
  const stickerAnchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!stickerOpen) return
    const down = (e: PointerEvent) => {
      if (stickerAnchor.current && !stickerAnchor.current.contains(e.target as Node) && !(e.target as Element).closest?.('.stk-ctx')) setStickerOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setStickerOpen(false)
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
    }
  }, [stickerOpen])
  const media = useRef<HTMLInputElement>(null)
  const doc = useRef<HTMLInputElement>(null)
  const [quickOpen, setQuickOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const listId = useId()
  // PD-36: the @ picker. `caret` follows the text box; `picked` remembers who
  // was chosen under which label, and the spans are found when sending.
  const [caret, setCaret] = useState(0)
  const [picked, setPicked] = useState<PickedMention[]>([])
  const [mentionDismissed, setMentionDismissed] = useState<number | null>(null)
  const mentionListId = useId()

  // "/" at the start of an empty box, then a shortcut with no space: suggest
  // quick replies. Picking one replaces the box; nothing is sent until Send.
  const slash = /^\/([^\s/]*)$/.exec(body)
  // No quick-reply suggestions while editing: an edit rewrites, it does not insert.
  const suggesting = !editing && slash !== null && dismissed !== body
  const { query: quick, all: replies } = useQuickReplies(suggesting || quickOpen)
  const matches = suggesting ? matchQuickReplies(replies, slash![1]!) : []
  const current = Math.min(active, Math.max(matches.length - 1, 0))

  // An edit never adds a mention (the server keeps only the ones the text still has).
  const mq = !editing && !suggesting ? activeMentionQuery(body, caret) : null
  const mentioning = mq !== null && mentionDismissed !== mq.start
  const candidates = useQuery({
    queryKey: chatKeys.mentionCandidates(conversationId, mq?.query ?? ''),
    queryFn: () => chatApi.mentionCandidates(conversationId, mq?.query ?? ''),
    enabled: mentioning,
    staleTime: 30_000,
  })
  // An internal note is staff-only: only staff can read it, so only staff are offered.
  const mentionOptions: MentionOption[] = mentioning
    ? [
        ...(candidates.data?.roles ?? []).filter(() => !isInternal).map((role) => ({ kind: 'role' as const, role })),
        ...(candidates.data?.people ?? [])
          .filter((p) => !isInternal || p.actorKind === 'staff')
          .map((person) => ({ kind: 'person' as const, person })),
      ].slice(0, 8)
    : []
  const mentionCurrent = Math.min(active, Math.max(mentionOptions.length - 1, 0))
  const roleWord = (role: string | null) => (role && ROLE_LABEL[role] ? ROLE_LABEL[role]![locale === 'ar' ? 'ar' : 'en'] : '')

  function pickMention(o: MentionOption) {
    if (!mq) return
    const label = o.kind === 'role' ? copy.mentionRole[o.role] : o.person.displayName
    const next = insertMention(body, caret, mq.start, label)
    setBody(next.text)
    setCaret(next.caret)
    setActive(0)
    setPicked((all) => [...all, { label, target: o.kind === 'role' ? { role: o.role } : { actorId: o.person.actorId } }])
    requestAnimationFrame(() => {
      const el = input.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
    })
  }

  function insert(text: string) {
    setBody(text)
    setActive(0)
    requestAnimationFrame(() => {
      const el = input.current
      if (!el) return
      el.focus()
      el.setSelectionRange(text.length, text.length)
    })
  }

  // The emoji picker stays open: each pick goes in at the caret (over a selection), and the box keeps the focus.
  function insertEmoji(emoji: string) {
    const el = input.current
    const next = insertAtCaret(body, el?.selectionStart ?? body.length, el?.selectionEnd ?? body.length, emoji)
    setBody(next.text)
    setCaret(next.caret)
    if (!editing && !isInternal) typing.typed(next.text)
    requestAnimationFrame(() => {
      const box = input.current
      if (!box) return
      box.focus()
      box.setSelectionRange(next.caret, next.caret)
    })
  }

  // Grow with the text up to a few lines, then scroll.
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_LINES_PX)}px`
  }, [body])

  // A reply puts the cursor in the box, ready to type.
  useLayoutEffect(() => {
    if (reply) input.current?.focus()
  }, [reply])

  // Editing puts the message's text in the box; whatever was being typed is
  // kept aside and comes back when the edit is saved or cancelled.
  const draft = useRef<string | null>(null)
  const editingId = editing?.messageId ?? null
  useLayoutEffect(() => {
    if (editingId) {
      if (draft.current === null) draft.current = body
      setBody(editing?.body ?? '')
      const el = input.current
      if (el) {
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      }
    } else if (draft.current !== null) {
      setBody(draft.current)
      draft.current = null
    }
    // Only when the edited message changes; `body` is read, not tracked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId])

  // PD-95: this chat's draft -- kept on this device and on the server, shown on every device of the account.
  const editingRef = useRef(false)
  editingRef.current = !!editingId
  const replyId = reply?.messageId ?? null
  const mentionSpans = useMemo(() => spansFor(body, picked), [body, picked])
  const adopt = useCallback(
    (a: Adopted | null) => {
      if (editingRef.current) {
        // An edit of a sent message is on screen: the draft waits behind it, and comes back with it.
        draft.current = a?.text ?? ''
        return
      }
      setBody(a?.text ?? '')
      setVisibility(a?.visibility ?? 'customer')
      setPicked(
        (a?.mentions ?? []).flatMap((m) => {
          const x = m as { start?: number; length?: number; actorId?: string; role?: 'supervisor' | 'admin' }
          if (typeof x.start !== 'number' || typeof x.length !== 'number' || !a) return []
          const label = a.text.slice(x.start + 1, x.start + x.length)
          if (!label) return []
          return [{ label, target: x.actorId ? { actorId: x.actorId } : { role: x.role ?? 'supervisor' } }]
        }),
      )
      onRestoreReply?.(a?.replyToMessageId ?? null)
    },
    [onRestoreReply],
  )
  const drafts = useDraftSync({
    conversationId,
    body,
    replyToMessageId: replyId,
    visibility,
    mentions: mentionSpans,
    files,
    onAdopt: adopt,
    paused: !!editing,
  })
  const [draftError, setDraftError] = useState<string | null>(null)

  // PARENT-003: the server's limit, counted as it counts; past it, Send waits and the counter says why.
  const length = messageLength(body.trim())
  const tooLong = messageTooLong(body.trim())
  const canSend = !tooLong && (editing ? body.trim().length > 0 : (body.trim().length > 0 || files.length > 0 || drafts.held.length > 0) && !(drafts.held.length > 0 && drafts.uploading))

  function submit() {
    if (!canSend) return
    if (editing) {
      onSaveEdit?.(body.trim())
      return
    }
    const text = body.trim()
    typing.stop()
    if (drafts.held.length > 0) {
      // A photo or recording only the server holds (a draft from before, or from another device): the draft itself is sent.
      setDraftError(null)
      drafts
        .sendDraft()
        .then(() => {
          onDraftSent?.()
          onCancelReply()
          setBody('')
          setFiles([])
          setPicked([])
        })
        .catch((e: unknown) => setDraftError(e instanceof ApiError ? e.localized(locale === 'ar' ? 'ar' : 'en') : copy.draftSendFailed))
      return
    }
    onSend({ body: text, visibility, files, mentions: spansFor(text, picked), ...(asSupervisor && speakAsName && !isInternal ? { speakAs: 'supervisor' as const } : {}) })
    setAsSupervisor(false)
    setBody('')
    setFiles([])
    setPicked([])
    // The message is on its way: its draft goes (a finished recording that is still waiting stays).
    if (!drafts.voice) void drafts.discard()
  }

  const pick = (list: FileList | null) => {
    if (list && list.length > 0) setFiles((all) => [...all, ...Array.from(list)])
  }

  return (
    <div className={isInternal && !editing ? 'cw-composer cw-composer--internal' : 'cw-composer'}>
      {editing && (
        <div className="cw-reply-banner cw-edit-banner">
          <div className="cw-quote">
            <span className="cw-quote__author">
              <Icon name="pencil" size={12} /> {copy.editing}
            </span>
            <span className="cw-quote__text" dir="auto">
              {editing.body}
            </span>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label={copy.cancelEdit}
            title={copy.cancelEdit}
            onClick={onCancelEdit}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}
      {!editing && (
        <div className="cw-composer__top">
        {/* A segmented switch on the sheet's top edge: what is sent to the family, or kept inside Jawwid. */}
        <div className="cw-composer__modes" role="group" aria-label={copy.sendAs}>
          <button
            type="button"
            className="cw-mode"
            aria-pressed={!isInternal}
            onClick={() => setVisibility('customer')}
          >
            {copy.customer}
          </button>
          <button
            type="button"
            className="cw-mode cw-mode--internal"
            aria-pressed={isInternal}
            onClick={() => setVisibility('internal')}
          >
            <Icon name="lock" size={16} />
            {copy.internal}
          </button>
        </div>
          {/* PD-61: whose name the family sees on THIS message. Own name unless chosen; shown for customer messages only. */}
          {speakAsName && !isInternal && !editing && (
            <div className="cw-composer__modes" role="group" aria-label={copy.speakAsLabel}>
              <button type="button" className="cw-mode" aria-pressed={!asSupervisor} onClick={() => setAsSupervisor(false)}>
                {copy.speakAsSelf}
              </button>
              <button type="button" className="cw-mode" aria-pressed={asSupervisor} onClick={() => setAsSupervisor(true)}>
                {copy.speakAsSupervisor(speakAsName)}
              </button>
            </div>
          )}
          {/* Said in words too, beside the switch: the gold paper alone must not carry it. */}
          {isInternal && (
            <span className="cw-composer__flag">
              <Icon name="lock" size={14} />
              {copy.staffOnly}
            </span>
          )}
        </div>
      )}

      {reply && !editing && (
        <div className="cw-reply-banner">
          <div className="cw-quote">
            <span className="cw-quote__author">{copy.replyingTo(reply.author)}</span>
            <span className="cw-quote__text">{reply.preview}</span>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--icon btn--sm"
            aria-label={copy.cancelReply}
            title={copy.cancelReply}
            onClick={onCancelReply}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {files.length > 0 && !editing && (
        <ul className="cw-files" aria-label={copy.attach}>
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="cw-file">
              <Icon name={f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : 'paperclip'} size={14} />
              <span dir="auto" className="cw-file__name">{f.name}</span>
              <button
                type="button"
                className="btn btn--ghost btn--icon btn--sm"
                aria-label={`${copy.removeAttachment}: ${f.name}`}
                onClick={() => setFiles((all) => all.filter((_, j) => j !== i))}
              >
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!editing && <HeldAttachments held={drafts.held} onRemove={drafts.removeHeld} copy={copy} />}
      {draftError && !editing && (
        <p className="cw-composer__over" role="alert">
          {draftError}
        </p>
      )}

      {suggesting && (
        <ul id={listId} className="cw-suggest" role="listbox" aria-label={copy.quickReplies}>
          {quick.isLoading ? (
            <li className="cw-suggest__empty">…</li>
          ) : matches.length === 0 ? (
            <li className="cw-suggest__empty">{replies.length === 0 ? copy.quickNone : copy.quickNoMatch}</li>
          ) : (
            matches.map((r, i) => (
              <li
                key={r.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === current}
                className="cw-suggest__item"
                onMouseDown={(e) => {
                  e.preventDefault() // keep focus in the box
                  insert(r.body)
                }}
              >
                <span className="cw-suggest__shortcut" dir="auto">/{r.shortcut}</span>
                <span className="cw-suggest__body" dir="auto">{r.body}</span>
                <span className="cw-suggest__scope">{r.scope === 'team' ? copy.quickTeam : copy.quickMine}</span>
              </li>
            ))
          )}
        </ul>
      )}

      {mentioning && (
        <ul id={mentionListId} className="cw-suggest cw-mention-suggest" role="listbox" aria-label={copy.mentionSomeone}>
          {candidates.isLoading ? (
            <li className="cw-suggest__empty">…</li>
          ) : mentionOptions.length === 0 ? (
            <li className="cw-suggest__empty">{copy.mentionNoMatch}</li>
          ) : (
            mentionOptions.map((o, i) => (
              <li
                key={o.kind === 'role' ? `role-${o.role}` : o.person.actorId}
                id={`${mentionListId}-${i}`}
                role="option"
                aria-selected={i === mentionCurrent}
                className="cw-suggest__item"
                onMouseDown={(e) => {
                  e.preventDefault() // keep focus in the box
                  pickMention(o)
                }}
              >
                {o.kind === 'role' ? (
                  <>
                    <span className="cw-suggest__shortcut" dir="auto">@{copy.mentionRole[o.role]}</span>
                    <span className="cw-suggest__body">{copy.mentionRoleHint[o.role]}</span>
                  </>
                ) : (
                  <>
                    <span className="cw-suggest__shortcut" dir="auto">@{o.person.displayName}</span>
                    <span className="cw-suggest__body">
                      {o.person.staffRole ? roleWord(o.person.staffRole) : copy.role[o.person.actorKind] ?? ''}
                    </span>
                    {!o.person.isMember && <span className="cw-suggest__scope">{copy.mentionWillAsk}</span>}
                  </>
                )}
              </li>
            ))
          )}
        </ul>
      )}

      <div className="cw-composer__bar" ref={bar}>
        {!editing && (
          <Menu
            label={copy.attach}
            icon="plus"
            align="start"
            className="cw-composer__attach"
            items={[
              {
                key: 'media',
                label: copy.attachPhoto,
                icon: 'image',
                onSelect: () => media.current?.click(),
              },
              {
                key: 'file',
                label: copy.attachFile,
                icon: 'paperclip',
                onSelect: () => doc.current?.click(),
              },
              ...extraItems,
            ]}
          />
        )}
        <input
          ref={media}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          data-testid="attach-media"
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
        <input
          ref={doc}
          type="file"
          multiple
          hidden
          data-testid="attach-file"
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
        <EmojiButton locale={locale} label={copy.emoji} onInsert={insertEmoji} keepOpenOn=".cw-composer__input" />
        <textarea
          ref={input}
          rows={1}
          className="cw-composer__input"
          value={body}
          // Empty, the box reads in the UI's direction (so does its placeholder); with text, in the text's own.
          dir={body === '' ? (locale === 'ar' ? 'rtl' : 'ltr') : 'auto'}
          onChange={(e) => {
            setBody(e.target.value)
            if (!editing && !isInternal) typing.typed(e.target.value)
            else typing.stop()
            setCaret(e.target.selectionStart ?? e.target.value.length)
            setActive(0)
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          placeholder={
            isInternal
              ? roomy ? copy.internalPlaceholder : copy.internalPlaceholderShort
              : roomy && enterSends() ? copy.placeholder : copy.placeholderShort
          }
          aria-label={editing ? copy.editing : isInternal ? copy.internal : copy.customer}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggesting || mentioning}
          aria-controls={suggesting ? listId : mentioning ? mentionListId : undefined}
          aria-activedescendant={
            suggesting && matches.length > 0
              ? `${listId}-${current}`
              : mentioning && mentionOptions.length > 0
                ? `${mentionListId}-${mentionCurrent}`
                : undefined
          }
          onKeyDown={(e) => {
            if (e.key === 'Escape' && editing) {
              e.preventDefault()
              onCancelEdit?.()
              return
            }
            if (suggesting && matches.length > 0) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setActive((current + step + matches.length) % matches.length)
                return
              }
              if ((e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) || e.key === 'Tab') {
                e.preventDefault()
                insert(matches[current]!.body)
                return
              }
            }
            if (mentioning && mentionOptions.length > 0) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                setActive((mentionCurrent + step + mentionOptions.length) % mentionOptions.length)
                return
              }
              if ((e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) || e.key === 'Tab') {
                e.preventDefault()
                pickMention(mentionOptions[mentionCurrent]!)
                return
              }
            }
            if (mentioning && e.key === 'Escape' && mq) {
              e.preventDefault()
              setMentionDismissed(mq.start)
              return
            }
            if (suggesting && e.key === 'Escape') {
              e.preventDefault()
              setDismissed(body)
              return
            }
            // Never send mid-IME. Ctrl/Cmd+Enter always sends. A plain Enter sends only on a device with a
            // physical keyboard and a fine pointer (Shift+Enter = new line); on touch it stays a new line.
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              (e.ctrlKey || e.metaKey || (!e.shiftKey && enterSends()))
            ) {
              e.preventDefault()
              submit()
            }
          }}
          onPaste={(e) => {
            // A pasted screenshot becomes an attachment, as in other chat apps.
            const pasted = Array.from(e.clipboardData.files)
            if (pasted.length > 0 && !editing) {
              e.preventDefault()
              setFiles((all) => [...all, ...pasted])
            }
          }}
        />
        {!editing && (
          <button
            type="button"
            className="btn btn--ghost btn--icon cw-composer__quick"
            aria-label={copy.quickReplies}
            title={copy.quickReplies}
            onClick={() => setQuickOpen(true)}
          >
            <Icon name="bolt" size={20} />
          </button>
        )}
        {stickersOn && (
          <div className="stk-anchor" ref={stickerAnchor}>
            <button
              type="button"
              className="btn btn--ghost btn--icon cw-composer__sticker"
              aria-label={stickerCopy.button}
              title={stickerCopy.button}
              aria-expanded={stickerOpen}
              onClick={() => setStickerOpen((v) => !v)}
            >
              <Icon name="sticker" size={20} />
            </button>
            {stickerOpen && (
              <StickerPanel
                onPick={(item) => {
                  setStickerOpen(false)
                  onSend({ body: '', visibility, files: [], mentions: [], sticker: { id: item.id } })
                }}
                onCreate={() => {
                  setStickerOpen(false)
                  setMaker(true)
                }}
                onClose={() => setStickerOpen(false)}
              />
            )}
          </div>
        )}
        {!editing && (
          <VoiceRecorder
            conversationId={conversationId}
            visibility={visibility}
            copy={copy}
            locale={locale}
            autoStart={autoStartVoice}
            onAutoStarted={onVoiceAutoStarted}
            onSent={onVoiceSent}
            onRecordingChange={isInternal ? undefined : typing.recording}
            onReview={drafts.setVoice}
          />
        )}
        {length > MESSAGE_COUNTER_FROM && (
          <span
            className={tooLong ? 'cw-composer__count cw-composer__count--over' : 'cw-composer__count'}
            aria-live="polite"
            title={tooLong ? copy.tooLong(MESSAGE_MAX_CHARACTERS) : undefined}
          >
            {copy.charCount(length, MESSAGE_MAX_CHARACTERS)}
          </span>
        )}
        <button
          type="button"
          className="cw-send"
          disabled={!canSend}
          onClick={submit}
          aria-label={editing ? copy.saveEdit : copy.send}
          title={editing ? copy.saveEdit : enterSends() ? copy.sendHint : copy.send}
        >
          <Icon name={editing ? 'check' : 'send'} size={18} />
        </button>
        {/* PD-81: "Send later" -- staff and teachers only; the server refuses everyone else. */}
        {!editing && (
          <ScheduleMenu
            conversationId={conversationId}
            draft={() => ({
              body: body.trim(),
              files,
              visibility,
              mentions: spansFor(body.trim(), picked),
              ...(asSupervisor && speakAsName && !isInternal ? { speakAs: 'supervisor' as const } : {}),
            })}
            onScheduled={() => {
              typing.stop()
              setAsSupervisor(false)
              setBody('')
              setFiles([])
              setPicked([])
            }}
          />
        )}
      </div>

      {tooLong && (
        <p className="cw-composer__over" role="alert">
          {copy.tooLong(MESSAGE_MAX_CHARACTERS)}
        </p>
      )}
      {maker && (
        <StickerMaker
          shapes={stickerHome.data?.shapes ?? []}
          onClose={() => setMaker(false)}
          onMade={({ file, body: words }) => {
            setMaker(false)
            onSend({ body: words, visibility, files: [file], mentions: [], sticker: { create: true } })
          }}
          video={{
            conversationId,
            visibility,
            onMade: ({ poster, body: words, clip }) => {
              setMaker(false)
              onSend(videoStickerSend({ poster, body: words, clip, visibility }))
            },
          }}
        />
      )}
      {quickOpen && (
        <QuickRepliesDialog
          onClose={() => setQuickOpen(false)}
          onInsert={(text) => {
            setQuickOpen(false)
            insert(text)
          }}
        />
      )}
    </div>
  )
}
