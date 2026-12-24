import { ACADEMY_ZONE, clock12In, dayMonthIn, weekdayIn, zoneLabel } from '@/core/time/academyTime'
import { Avatar } from '@/shared/components/Avatar'
import { Icon, type IconName } from '@/shared/components/Icon'
import type { ChatConversation, ChatLastMessage, ChatMember } from './chatApi'
import type { ChatCopy } from './copy'

/** Shared presentation helpers for the chat workspace (list, thread, info). */

export const isGroup = (c: Pick<ChatConversation, 'type'>) => c.type !== 'direct'

/**
 * A row's name: the group's own title, else the child, else the other members,
 * else its kind. A title the server gave is shown as given; a name composed
 * here joins the people with the UI language's own separator.
 */
/**
 * A private (1:1) chat the viewer READS but may not write in -- someone else's chat between two staff, or a teacher and staff
 * (a supervisor's chat with a parent is written by whoever the server says may: see viewerMayWrite). It is not "my conversation": it is listed apart, named "A ↔ B", and has no composer. Unknown (members not
 * listed) is never observed.
 */
export function isObserved(c: Pick<ChatConversation, 'type' | 'members' | 'viewerMayWrite'>, selfId: string | undefined): boolean {
  if (c.type !== 'direct' || !selfId) return false
  // The server says when the viewer may write although they are not a member (a substitute, a cover, the super admin or
  // a manager in a supervisor's chat with a parent): then it is a conversation they work, not one they only read.
  if (c.viewerMayWrite === true) return false
  const members = c.members ?? []
  return members.length > 0 && !members.some((m) => m.actorId === selfId)
}

export function conversationName(c: ChatConversation, selfId: string | undefined, copy: ChatCopy): string {
  // Someone else's private chat names its TWO people as a pair, whatever title the server gave it.
  if (isObserved(c, selfId)) {
    const names = (c.members ?? []).map((m) => m.displayName).filter(Boolean)
    if (names.length > 0) return names.join(' ↔ ')
  }
  if (c.title) return c.title
  if (c.learner?.name) return c.learner.name
  const others = (c.members ?? []).filter((m) => m.actorId !== selfId && m.displayName)
  if (others.length > 0) return others.map((m) => m.displayName).join(copy.listSeparator)
  return copy.kind[c.type] ?? c.type
}

/** False when the row's name is only its kind in words: there is nobody to take initials from. */
export function hasOwnName(c: ChatConversation, selfId: string | undefined): boolean {
  return !!c.title || !!c.learner?.name || (c.members ?? []).some((m) => m.actorId !== selfId && m.displayName)
}

/**
 * The app writes Western digits everywhere (DD-09). Words the server rendered
 * ahead of time may carry Arabic-Indic or Extended Arabic-Indic digits: they
 * are folded to 0-9 when a card Jawwid posted is drawn. Never applied to what
 * a person typed.
 */
export const westernDigits = (text: string) =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)))

const CARD_FAMILIES = ['call', 'case', 'leave', 'trial', 'lesson'] as const

/**
 * The one-line preview under a row's name, worded by the client (never raw
 * JSON): what was said, and "You" when the viewer said it. Kept apart so "You"
 * leads the line in the pane's direction and what was said follows it, isolated.
 */
export function previewParts(
  m: ChatLastMessage | null | undefined,
  selfId: string | undefined,
  copy: ChatCopy,
  /** A group's members: who else said it is then named, so the line says who is waiting. */
  members?: ChatConversation['members'],
): { who: string | null; text: string } {
  if (!m) return { who: null, text: '' }
  if (m.deleted) return { who: null, text: copy.preview.deleted ?? '' }
  // A card has no text of its own: it is named by its family (a call, a lesson, a case...);
  // one this client does not know leaves the line to the row's fallback.
  const family = m.type === 'card' ? CARD_FAMILIES.find((f) => m.cardKind?.startsWith(`${f}_`)) : undefined
  const kind = family ? `card.${family}` : m.sticker ? 'sticker' : m.type
  const text = m.sticker ? (copy.preview.sticker ?? '') : m.text ?? (m.systemKind ? (copy.system[m.systemKind] ?? copy.system.fallback)!({}) : copy.preview[kind] ?? '')
  if (text === '' || !m.authorId || m.systemKind || m.authorKind === 'system') return { who: null, text }
  if (m.authorId === selfId) return { who: copy.you, text }
  const author = members?.find((x) => x.actorId === m.authorId)?.displayName
  return { who: author || null, text }
}

export function previewText(m: ChatLastMessage | null | undefined, selfId: string | undefined, copy: ChatCopy): string {
  const { who, text } = previewParts(m, selfId, copy)
  return who ? `${who}: ${text}` : text
}


/** A small glyph on the avatar says what kind of conversation it is. */
const TYPE_GLYPH: Record<string, IconName | undefined> = {
  student_group: 'users',
  class_group: 'academy',
  family_group: 'users',
  official: 'notifications',
  teacher_supervision: 'teams',
  trial_group: 'calendar',
  department_room: 'teams',
  staff_group: 'teams',
}

/**
 * The picture a conversation is shown with, WhatsApp-style: a 1:1 shows the
 * other person's photo, a group about one child shows the child's (the server
 * sends it as the group's `avatarUrl`, for family groups too). A group with
 * neither keeps its initials. `selfId` is the viewer.
 */
export function conversationPhoto(c: ChatConversation, selfId: string | undefined): string | null {
  if (c.type === 'direct') {
    const others = (c.members ?? []).filter((m) => m.actorId !== selfId)
    return others.length === 1 ? others[0]!.avatarUrl ?? null : null
  }
  return c.avatarUrl ?? c.learner?.avatarUrl ?? null
}

/**
 * A private chat the viewer only oversees (a super admin looking at a supervisor and a parent): the two people it is
 * between, each shown by their own picture. Null when the viewer is in the chat, or the chat is not between two.
 */
export function observedPair(c: ChatConversation, selfId: string | undefined): [ChatMember, ChatMember] | null {
  if (c.type !== 'direct') return null
  const others = (c.members ?? []).filter((m) => m.actorId !== selfId)
  return others.length === 2 && others.length === (c.members ?? []).length ? [others[0]!, others[1]!] : null
}

/**
 * Who a monogram stands for, said by its tint: a parent (gold), a teacher
 * (teal), a family still on trial (lilac), or Jawwid's own staff and rooms
 * (neutral). The tint is never the only cue: the kind glyph and the role word
 * say it too.
 */
export type WhoTone = 'parent' | 'teacher' | 'lead' | 'staff'

export const toneOfKind = (actorKind: string): WhoTone =>
  actorKind === 'contact' ? 'parent' : actorKind === 'teacher' ? 'teacher' : 'staff'

/** `members` is absent from some list rows; the type alone then decides. */
export function conversationTone(
  c: { type: string; familyId?: string | null; members?: Array<{ actorId: string; actorKind: string }> },
  selfId?: string,
): WhoTone {
  if (c.type === 'trial_group') return 'lead'
  if (c.type === 'teacher_supervision') return 'teacher'
  if (c.type === 'department_room' || c.type === 'staff_group' || c.type === 'official') return 'staff'
  if (c.type === 'direct') {
    const kinds = (c.members ?? []).filter((m) => m.actorId !== selfId).map((m) => m.actorKind)
    if (kinds.includes('contact')) return 'parent'
    if (kinds.includes('teacher')) return 'teacher'
    return kinds.length === 0 && c.familyId ? 'parent' : 'staff'
  }
  return 'parent'
}

export function ConversationAvatar({
  c,
  name,
  size,
  selfId,
}: {
  c: ChatConversation
  name: string
  size?: 'sm' | 'md' | 'lg'
  selfId?: string
}) {
  const glyph = TYPE_GLYPH[c.type]
  const photo = conversationPhoto(c, selfId)
  const pair = observedPair(c, selfId)
  if (pair) {
    return (
      <span className={`typed-avatar cw-who cw-who--${conversationTone(c, selfId)}`}>
        <span className={`pair-avatar${size && size !== 'md' ? ` pair-avatar--${size}` : ''}`}>
          <Avatar name={pair[0].displayName} seed={pair[0].actorId} size="sm" src={pair[0].avatarUrl} />
          <Avatar name={pair[1].displayName} seed={pair[1].actorId} size="sm" src={pair[1].avatarUrl} />
        </span>
        {glyph && (
          <span className="typed-avatar__glyph" aria-hidden="true">
            <Icon name={glyph} size={13} />
          </span>
        )}
      </span>
    )
  }
  return (
    <span className={`typed-avatar cw-who cw-who--${conversationTone(c, selfId)}`}>
      {photo || hasOwnName(c, selfId) ? <Avatar name={name} seed={c.id} size={size} src={photo} /> : <BlankMonogram size={size} />}
      {glyph && (
        <span className="typed-avatar__glyph" aria-hidden="true">
          <Icon name={glyph} size={13} />
        </span>
      )}
    </span>
  )
}

/** "Sun 29 Nov, 5:00 PM": an instant on the academy's clock, in the UI language, with Western digits. */
export function lessonWhen(iso: string, locale: 'ar' | 'en'): string {
  if (Number.isNaN(new Date(iso).getTime())) return ''
  const day = `${weekdayIn(iso, ACADEMY_ZONE, locale)} ${dayMonthIn(iso, ACADEMY_ZONE, locale)}`
  return `${day}${locale === 'ar' ? '،' : ','} ${clock12In(iso, ACADEMY_ZONE, locale)}`
}

/** The same, saying whose clock it is: "Sun 29 Nov, 5:00 PM (Cairo time)", for a card families in other zones also read. */
export function callWhen(iso: string, locale: 'ar' | 'en'): string {
  const when = lessonWhen(iso, locale)
  return when && `${when} (${zoneLabel(ACADEMY_ZONE, locale)})`
}

/** A conversation with no name of its own: the conversations glyph, never initials of a placeholder. */
export function BlankMonogram({ size }: { size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className={`avatar avatar--blank${size && size !== 'md' ? ` avatar--${size}` : ''}`} aria-hidden="true">
      <Icon name="conversations" size={size === 'lg' ? 22 : 18} />
    </span>
  )
}

/**
 * A card's plain-text body is what the server wrote for clients that cannot
 * draw the card; it leads with a pictograph. The workspace draws the card
 * itself, so it shows the words without that leading mark, and changes nothing else.
 */
export const cardFallbackText = (body: string) => body.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/u, '')

export const isMuted = (c: ChatConversation, now = Date.now()) => {
  const until = c.viewerState?.mutedUntil
  return !!until && new Date(until).getTime() > now
}

/** An indefinite mute, expressed exactly as the mobile app does: now + 3650 days. */
export const muteForeverUntil = (now = Date.now()) => new Date(now + 3650 * 86_400_000).toISOString()

/**
 * DEC-25 (owner, 2026-12-10): a message names its sender only where that helps. A chat of TWO members says who it is in
 * its header (as WhatsApp does), so no name on either side; above two, every message names its sender. Someone who is
 * only overseeing a chat (not a member of it) still sees names: the header cannot say which of two others spoke. With no
 * member count at all (an older server), the previous rule stands: groups name, private chats do not.
 */
export function showsSenderNames(c: {
  isGroup: boolean
  memberCount?: number
  members?: ReadonlyArray<unknown>
  viewerIsMember: boolean
}): boolean {
  if (!c.viewerIsMember) return true
  const count = c.memberCount ?? c.members?.length
  return count === undefined || count === 0 ? c.isGroup : count > 2
}
