import {
  Conversation,
  Learner,
  Message,
  MessageAttachment,
  MessageCard,
  MessageReaction,
  MessageMention,
  MessageReceipt,
  Prisma,
} from '@prisma/client';
import type { ActorRef, ResolvedActors } from '../../platform/identity.service';
import type { Actor } from '../../platform/types';
import { actorRefKey } from '../../platform/identity.service';
import { ConversationState, Moderation, ReceiptState } from './vocab';
import type { SummonedDto, ViewerMentionDto } from '../mentions/mention.service';

/**
 * Safe DTOs. A Prisma entity is never returned from a controller or a gateway.
 *
 * PRIVACY INVARIANT: every mapper enumerates its fields explicitly. There is no
 * spread of a database row into a response anywhere in the communication
 * engine, so a column added upstream cannot leak into an API payload by
 * accident. The chat schema has no phone column to begin with.
 */

export interface AttachmentDto {
  id: string;
  kind: string;
  mimeType: string;
  byteSize: number;
  originalName: string | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  /** Short-lived signed URL. Never a permanent public storage URL. */
  url: string | null;
  thumbnailUrl: string | null;
}

/**
 * PD-80: a message held by the contact shield, as its sender and management see it. Never present for anyone else, and
 * never says what was detected (`spans` are offsets into the body, for management only).
 */
export interface ShieldViewDto {
  state: 'held' | 'rejected' | 'rejected_warned';
  /** The fixed Arabic text to show under the message. */
  notice: string;
  /** Management only. */
  holdId?: string;
  /** Management only, on the held message itself: the body ranges to highlight. */
  spans?: Array<{ kind: string; start: number; end: number }>;
}

export interface MessageDto {
  id: string;
  conversationId: string | null;
  /** Stringified: seq is 64-bit and JSON numbers are not safe at that width. */
  seq: string | null;
  authorKind: string;
  authorId: string | null;

  /**
   * The author's canonical display name (mobile gap O3, author half).
   *
   * Resolved server-side from `Actor.displayName` — the same single source as
   * `ConversationMemberDto.displayName` and `ActorDto.displayName`, derived from
   * staff.name / contact.name / teacher.name by `IdentityService`. It is never
   * derived from the role, the actor kind, conversation membership, or a label.
   *
   * NULL, not '', when there is nobody to name: a system message (`authorId` is
   * null by construction) or an author whose actor no longer resolves. It is
   * spelled `string | null` rather than `''` — unlike the member field — because
   * `authorId` on this same DTO is already nullable, so "no author" is a state
   * this DTO already had to express. A null here is the absence of a fact, never
   * a fabricated name; the client's role label is a presentation fallback and is
   * not an identity mechanism.
   */
  authorDisplayName: string | null;

  /**
   * The author's profile photo: a signed /media/avatars link for THIS viewer in
   * THIS conversation, or null (no photo, a system message, an unresolved
   * author). Each request on it is re-authorized (RT-037); the object key never
   * leaves the server. See communication/profile/avatar-urls.
   */
  authorAvatarUrl: string | null;

  /**
   * The verified badge: true when the DISPLAYED author is staff or a teacher of an organization with its official academy
   * account set. Absent otherwise (never `false`). It follows the displayed author, so a substituted message shows the
   * badge of the supervisor it is shown under, exactly as the name does.
   */
  authorVerified?: true;

  onBehalfMode: string | null;

  /**
   * PD-61: who REALLY wrote it, only when someone substituted for the named author. Everyone inside gets it -- staff
   * (the primary, the operations manager, the super admin) and the teacher of the chat; a parent never does (null),
   * so the parent sees only the primary's name. `authorId`/`authorDisplayName`/`authorAvatarUrl` above name the covered
   * supervisor for everyone except the real sender, who sees herself.
   */
  sentBy?: { id: string; name: string | null } | null;
  /**
   * PD-70 / DEC-26, STAFF ONLY: who actually wrote the message and whether it went out under someone else's name. Present only for a
   * viewer who is a staff member (the super admin, the operations manager, a supervisor, a coverage member); NEVER on anything a parent,
   * a student or a teacher reads. A parent's responses carry no such key at all.
   *   sender       the real author;
   *   shownAs      the name the family sees when it is not the author's (the primary supervisor), else null;
   *   viaCover     a colleague covering the supervisor shown (a handover substitute or a backup) wrote it -- not the primary herself, and not
   *                management speaking as the supervisor;
   *   mine         the viewer wrote it;
   *   underMyName  the viewer is the supervisor shown, and someone covering for her wrote it.
   */
  attribution?: MessageAttributionDto;
  type: string;
  body: string | null;
  /** For `type: 'system'`: the parsed event (`{ kind, ...details }`); otherwise null. */
  systemEvent: Record<string, unknown> | null;
  visibility: string;
  moderation: string;
  origin: string;
  replyToMessageId: string | null;
  clientMessageId: string | null;
  deletedAt: string | null;
  deletedForAll: boolean;
  createdAt: string;
  /** When the author last edited it; null when never edited. `body` is the current wording. */
  editedAt: string | null;
  attachments: AttachmentDto[];
  /** `actorName`: who reacted, as this viewer is shown them (a parent is shown the supervisor, never the cover). */
  reactions: Array<{ actorId: string; emoji: string; actorName?: string }>;
  /** A copy forwarded by its author; shown as "Forwarded". The source is never named. */
  forwarded: boolean;
  /** PD-90: this picture message is a sticker; draw it without a bubble. Its text is `body`. Older apps ignore this and show the picture. */
  sticker: boolean;
  /**
   * PD-90 PR 5: a video sticker's clip (MP4, <= 6 s, square). It is NOT in `attachments`: that list holds only the still picture
   * (the poster), so an older app, which knows nothing of clips, shows a still sticker and never meets a video it cannot place.
   * Present only on a sticker message that has a clip. `hasAudio` says whether to show the sound mark.
   */
  stickerVideo?: AttachmentDto & { hasAudio: boolean };
  /**
   * PD-21: an administrator sent it in a support session, acting as its author.
   * Every client shows it as "Sent by support"; who the administrator was is in
   * the audit record, not on the message.
   */
  sentBySupport: boolean;
  /** The VIEWER's private bookmark. Set on the message page and the starred list. */
  starred?: boolean;
  /** PD-80: this message is held or was rejected by the contact shield. Sender and management only. */
  shield?: ShieldViewDto;
  /** Pinned for everyone in this conversation (at most three). */
  pinned?: boolean;
  /**
   * PD-57 (closure plan §5): the VIEWER blocked its author. Present (true) only
   * then, on the author's text, image, video, voice or file messages -- never a
   * system or card message -- with the body, attachments, mentions and
   * reactions removed. The client draws "Message hidden: you blocked this person".
   */
  hiddenByBlock?: true;
  /**
   * PD-37: the ticks on the VIEWER'S OWN message -- `sent`, `delivered` (every
   * countable recipient has it) or `read` (every countable recipient read it).
   * Null on anyone else's message, on a message deleted for everyone, and in a
   * direct teacher<->parent conversation (PD-7: no signals between them).
   *
   * There is deliberately no per-recipient detail here. It used to be a
   * `receipts` array of every recipient's delivered/read times, sent to every
   * reader -- silent members and deleted messages included. Who read a message
   * and when is now `GET .../messages/:id/info`, for its author and for staff.
   */
  status: MessageStatus | null;
  /**
   * PD-11: present only when `type` is `card` -- what a ticket recorded, for the
   * client to draw as a card. `body` still carries a plain-text rendering, so a
   * build that predates cards shows a readable message instead of nothing.
   */
  card: MessageCardDto | null;
  /**
   * PD-36: the "@..." chips in `body`, by UTF-16 offset (what JS and Dart
   * strings index by). `actorId` for a person, `role` for a parent's
   * @supervisor / @admin. Empty for a deleted message. The text of the chip is
   * `body.slice(start, start + length)`; a client never re-derives who it is.
   */
  mentions: MessageMentionDto[];
  /** PD-36: THIS viewer is one of the people mentioned (a role mention included). */
  mentionsViewer: boolean;
  /**
   * PD-36: only on the send response -- some mentions went over a rate limit
   * and stayed plain text. The message was sent; nobody was pinged for those.
   */
  mentionsLimited?: boolean;
}

export interface MessageMentionDto {
  start: number;
  length: number;
  actorId: string | null;
  role: 'supervisor' | 'admin' | null;
}

export interface MessageCardDto {
  kind: string;
  lessonId: string | null;
  payload: Record<string, unknown>;
}

export interface ConversationMemberDto {
  actorId: string;
  actorKind: string;
  memberRole: string;
  isSilent: boolean;
  /** Staff groups only, and only when true. */
  isGroupAdmin?: true;

  /**
   * PD-26: a teacher member who is away today, and the last day they are away
   * (YYYY-MM-DD). Messaging still works; a client shows "On leave until ...".
   * Staff read why (leave | suspended | day_off); anyone else reads leave or
   * away -- a suspension is the administration's business. Absent when not
   * away, and on routes that do not compute it.
   */
  away?: MemberAwayDto;

  /**
   * The member's display name (mobile gap O3).
   *
   * `displayName` and not `name`: this is an ACTOR, and `Actor.displayName` is
   * already the one name a principal has in this codebase -- IdentityService
   * derives it from staff.name / contact.name / teacher.name and ActorDto
   * publishes it under that spelling. `ConversationLearnerDto.name` is spelled
   * differently on purpose, because a learner is not an actor and that field
   * mirrors a column.
   *
   * EMPTY MEANS UNRESOLVED, NEVER "has no name". A membership row outlives the
   * actor it names (BR-5: departures are recorded, not deleted), so a member
   * whose identity no longer resolves yields '' -- and the client renders that
   * as unresolved rather than falling back to an id, which is what it already
   * does today for every member.
   *
   * PRIVACY: a display name is not a contact channel. Actor carries no phone,
   * email or address field and the chat schema has no such column
   * (no-contact-channel-columns.spec.ts), so this cannot become one. It is
   * returned only for a conversation the caller is already authorized to read.
   */
  displayName: string;

  /**
   * May the CALLER open a 1:1 channel with this member? Advisory only.
   *
   * PD-6 made the teacher/parent pairing undecidable from roles alone: whether a
   * teacher may message a parent depends on a relationship only the server can
   * resolve. Without this the mobile client had two bad options -- offer the
   * action to every parent and let most attempts fail, or offer it to none, which
   * is what it did, leaving the authorized PD-6 channel unreachable from either
   * side.
   *
   * IT IS NOT PERMISSION, exactly as `canCall` is not permission. The request is
   * authorized again on `POST /conversations/direct` by the same
   * `AuthorizationService.canOpenDirect` that computed this, so a stale or forged
   * `true` buys nothing. `false` is the safe default and is what an unresolved
   * viewer, an unknown pair or an absent field all produce.
   *
   * DISCLOSURE: it says only what the caller may do with a member they can
   * already see in a conversation they are already authorized to read. It adds no
   * contact channel and names nobody new -- this is not a directory (§25).
   */
  canOpenDirect: boolean;

  /** The member's profile photo as this viewer sees it here, or null. See MessageDto.authorAvatarUrl. */
  avatarUrl: string | null;

  /** The verified badge: staff or a teacher of an organization with its official academy account set. Absent otherwise. */
  verified?: true;
}

/**
 * The learner a conversation is about, as a client may see them.
 *
 * Two fields, and no third. `learnerId` has always been on ConversationDto, but
 * an id is not renderable: a parent with two children needs a NAME on the
 * section heading, and the alternative -- letting the client parse it out of
 * the conversation title -- is inference dressed up as data.
 *
 * What is deliberately NOT here: `level`, `nextClassAt`, `teacherId`,
 * `familyId`. They exist on chat.learner and are operational detail a parent's
 * chat list has no use for (PRIVACY INVARIANT above, and boundary doc 25). A
 * field added to the Learner model cannot appear here by accident.
 */
export interface ConversationLearnerDto {
  id: string;
  name: string;
  /** The child's photo, set by a parent, as this viewer sees it here; or null. */
  avatarUrl?: string | null;
}

export interface ConversationDto {
  id: string;
  /** PD-97: only on a student group of a student with added subjects. */
  subject?: { id: string | null; name: string };
  type: string;
  familyId: string | null;
  learnerId: string | null;
  title: string | null;
  state: string;
  needsReply: boolean;
  lastSeq: string;
  lastActivityAt: string;
  archivedAt: string | null;
  teacherRequiresApproval: boolean;
  parentRequiresApproval: boolean;
  members?: ConversationMemberDto[];

  /**
   * DEC-25: how many LIVE members this conversation has. A client names the sender on a message only when it is more
   * than two (a chat of two says who it is in its header, as WhatsApp does). Additive and optional: present whenever
   * `members` is, so a client that does not know it keeps its own rule; the author is recorded either way.
   */
  memberCount?: number;

  /**
   * Resolved learner, when the caller loaded one. Optional like `members`:
   * absent means "not loaded here", never "this conversation has no learner" --
   * `learnerId` remains the authority on that, and stays for existing
   * consumers.
   */
  learner?: ConversationLearnerDto | null;

  /**
   * Messages in this conversation the requesting actor has not read.
   *
   * Server-derived and per-actor. Optional because the create/sync endpoints
   * do not compute it; absent means "not computed here", never zero.
   */
  unreadCount?: number;

  /**
   * PD-80, STAFF ONLY: how many held messages in this chat still wait for a decision. Present only when above zero; never on a
   * parent's or a teacher's list.
   */
  shieldHeld?: number;

  /**
   * Will THIS viewer's messages be held for approval here? Always false since
   * PD-14 (2026-10-20): every message is published when it is sent. Kept so a
   * client built before PD-14 hides its "needs approval" notice.
   */
  viewerRequiresApproval?: boolean;

  /**
   * PD-80: the academy's lesson link, pinned at the top of every family / lesson chat for all its members (a staff
   * override per chat wins). Computed, so chats that existed before it have it too. Null or absent: nothing to pin.
   */
  lessonLink?: { url: string; label: string; overridden: boolean } | null;

  /**
   * PD-14: the author kinds ('teacher' | 'contact' | 'staff') whose messages
   * THIS viewer may edit or delete for everyone after sending -- a hint for the
   * menu; the edit and delete routes decide again. Empty for anyone who is not
   * in charge here. Computed by the detail route only.
   */
  viewerModerates?: string[];

  /** The viewer's own pin / archive / mute / favorite, as setPreferences stored them. */
  viewerState?: ConversationViewerStateDto;

  /**
   * The newest message THIS viewer may see, for a list row; null when there is
   * none. Chosen by the message page's own visibility rule.
   */
  lastMessage?: LastMessageDto | null;

  /**
   * A GROUP's picture: the photo of the one child it is about (a student group's
   * learner, or a family group linking exactly one child), signed for the viewer
   * here; null otherwise. Not set on a 1:1 -- a client pictures that by the
   * other member.
   */
  avatarUrl?: string | null;
  /** The VIEWER's own private labels (owner decision 2026-10-19: per staff member). Staff only. */
  labels?: Array<{ id: string; name: string; color: string }>;

  /**
   * PD-33: the supervisor here is away and their backup covers for them ("Amira is covering for Noura"; never a date --
   * owner, 2026-12-08). Null when nobody is covering; absent when not computed. Every viewer of the conversation may
   * see it: the parent is told who answers.
   */
  cover?: ConversationCoverDto | null;
  /**
   * PD-61 part 1, staff viewers only: the responsible supervisor this viewer may choose to be shown as, per message
   * (null/absent = no choice offered). Parents and teachers never receive it.
   */
  speakAs?: { supervisorId: string; supervisorName: string } | null;
  /**
   * Staff viewers, on a private chat they are not a member of: may THIS viewer write in it? (A supervisor's chat with a
   * parent: the substitute, the PD-33 cover, a seated colleague, a department manager and the super admin: yes. A chat
   * between two staff, or a teacher and staff: only its two members.) Also sent for every group and other non-private
   * conversation: false only when it is archived (closed to everyone). Absent = not computed, and the client keeps
   * deciding from membership as before.
   */
  viewerMayWrite?: boolean;
  /** Archive list only: `dead` = nobody left to answer, `idle` = two live members but quiet for 30 days. Absent in the main list. */
  archiveKind?: 'dead' | 'idle' | null;
  /** Archive list only: whether THIS viewer is offered "delete permanently" (super admin and department managers). */
  viewerMayDeleteArchived?: boolean;
  /**
   * Detail only, and only on a group: whether THIS viewer may set or remove the group's own photo (a supervisor, a manager or a
   * teacher in it). The API enforces the rule on every write; this only tells the screens whether to show the control.
   */
  viewerMayChangePhoto?: boolean;
  /** A family group only, for staff: this viewer manages the group and may rename it. */
  viewerMayRename?: boolean;
  /** Only with `viewerMayChangePhoto`: the group has a photo of its OWN (so Remove means something), as opposed to showing its child's. */
  hasOwnPhoto?: boolean;
  /**
   * Staff viewers: whose chat this is -- the supervisor who runs the group, or who holds the private chat with the parent.
   * Null for a chat that is nobody's (a staff or teacher chat, a department room). The chat list groups by it.
   */
  supervisor?: { id: string; name: string } | null;
  /**
   * PD-36: people asked to step in who are not members -- the top of Group
   * Info, "Mentioned -- waiting". Computed by the detail route only.
   */
  summoned?: SummonedDto[];
}

export interface ConversationCoverDto {
  supervisorId: string;
  supervisorName: string;
  coverId: string;
  coverName: string;
}

export interface ConversationViewerStateDto {
  pinned: boolean;
  /** In the viewer's own Favorites list. */
  favorite: boolean;
  archived: boolean;
  mutedUntil: string | null;
  /** The viewer's OWN background preset for this chat; null = the default look. */
  theme: string | null;
  /** The viewer's OWN wallpaper photo for this chat, as a link signed for them; null when none. */
  wallpaperUrl: string | null;
  /**
   * PD-91: the viewer marked this chat unread ("Mark as unread") and has not opened it since. Personal; additive (an older
   * client ignores it). A plain dot and a bold name, no number, unless real messages are unread too.
   */
  markedUnread?: boolean;
  /**
   * PD-36: the viewer's own open or unseen mention here; absent when none. A `summons`
   * that is unseen puts the row at the very top of the list ("Mentioned"); a
   * `member` mention is an "@" marker on the row until opened.
   */
  mention?: ViewerMentionDto;
  /**
   * PD-35: the viewer's open visible seat here (joined by choice). Present only
   * while they hold one -- only staff ever do; absent for everyone else.
   */
  seat?: { reason: string; joinedAt: string; effective: boolean };
}

export interface LastMessageDto {
  seq: string | null;
  type: string;
  /** PD-90: a picture that is a sticker; the row says "ستيكر". Older apps ignore it and say "صورة". */
  sticker?: true;
  /** The text of a text message; null for media, system events and deleted messages. */
  text: string | null;
  /** For a system message, its event kind (e.g. `group.created`); the client words it. */
  systemKind: string | null;
  /** RQA-F4: for a card (PD-11), its kind (e.g. `lesson_report`); the client words it. */
  cardKind: string | null;
  authorKind: string;
  authorId: string | null;
  deleted: boolean;
  createdAt: string;
  /** PD-80, STAFF ONLY: the newest message is held by the contact shield; `text` is null so the list never shows what was found. */
  held?: true;
  /** PD-57: the viewer blocked its author; `text` is null. Present only then. */
  hiddenByBlock?: true;
  /**
   * PD-70 / DEC-26, STAFF ONLY (never on a parent's, a student's or a teacher's list): the real sender when the preview went out under
   * another name. `senderId` is the author; `shownAsId` is the name the family sees (null when it is the author's own).
   */
  attribution?: { senderId: string; shownAsId: string | null; mine: boolean; underMyName: boolean };
}

/** A list-row preview of a message. Text is capped: a row shows a line, not a page. */
export function toLastMessageDto(
  m: Message & { card?: { kind: string } | null; hiddenByBlock?: boolean },
  viewerId?: string,
  /** PD-70: true only when the viewer is a STAFF member; it switches `attribution` on. */
  staffViewer = false,
): LastMessageDto {
  if (m.hiddenByBlock) return { ...toLastMessageDto({ ...m, body: null, hiddenByBlock: false }, viewerId, staffViewer), hiddenByBlock: true };
  const shownAsId = m.displayAuthorId && m.displayAuthorId !== m.authorId ? m.displayAuthorId : null;
  const deleted = m.deletedForAll;
  const system = m.type === 'system';
  const held = staffViewer && m.moderation === 'pending' && !deleted;
  return {
    seq: m.seq?.toString() ?? null,
    type: m.type,
    ...(m.stickerId && !deleted && !held ? { sticker: true as const } : {}),
    text: !held && !deleted && !system && m.type === 'text' && m.body ? m.body.slice(0, 160) : null,
    ...(held ? { held: true as const } : {}),
    systemKind: system && !deleted ? (parseSystemEvent(m.body)?.kind as string | undefined) ?? null : null,
    cardKind: m.type === 'card' && !deleted ? m.card?.kind ?? null : null,
    authorKind: m.authorType,
    // PD-61: a substituted message names the covered supervisor to everyone but its real sender.
    authorId: m.displayAuthorId && viewerId !== m.authorId ? m.displayAuthorId : m.authorId,
    deleted,
    createdAt: m.createdAt.toISOString(),
    ...(staffViewer && m.authorId
      ? { attribution: { senderId: m.authorId, shownAsId, mine: m.authorId === viewerId, underMyName: shownAsId !== null && shownAsId === viewerId && m.authorId !== viewerId } }
      : {}),
  };
}

/**
 * A system message's event. System messages are written only by the server
 * (ConversationService.systemMessage) as a JSON object with a `kind`; a body
 * that is not one yields null rather than a guess.
 */
export function parseSystemEvent(body: string | null): Record<string, unknown> | null {
  if (!body) return null;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as { kind?: unknown }).kind === 'string') {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // not an event
  }
  return null;
}

export function needsReply(
  c: Pick<Conversation, 'lastCustomerMessageAt' | 'lastStaffMessageAt'>,
): boolean {
  if (!c.lastCustomerMessageAt) return false;
  if (!c.lastStaffMessageAt) return true;
  return c.lastCustomerMessageAt > c.lastStaffMessageAt;
}

/**
 * Conversation state is computed, never a client-settable field.
 * chat.support_case.status remains the ops domain and is not duplicated here.
 */
export function conversationState(
  c: Pick<Conversation, 'lastCustomerMessageAt' | 'lastStaffMessageAt' | 'resolvedAt'>,
): string {
  if (c.resolvedAt) return ConversationState.RESOLVED;
  if (needsReply(c)) return ConversationState.WAITING_ON_JAWWID;
  if (c.lastStaffMessageAt) return ConversationState.WAITING_ON_CUSTOMER;
  return ConversationState.OPEN;
}

/** A conversation row loaded with `include: { learner: true }`. */
export type ConversationWithLearner = Conversation & { learner?: Learner | null };

/**
 * A membership row with its actor's display name already resolved.
 *
 * The name is resolved by the caller (ConversationService.membersOf) rather than
 * here, because resolving an identity is a query and a mapper must not make
 * one. Structural rather than `ConversationMember & {...}`: the mapper needs
 * four columns and a name, and saying so keeps a widened Prisma include from
 * reaching a client through this parameter.
 */
export interface MemberAwayDto {
  kind: 'leave' | 'suspended' | 'day_off' | 'away';
  until: string;
}

export interface ResolvedMember {
  actorId: string;
  actorKind: string;
  memberRole: string;
  isSilent: boolean;
  /** Staff groups: may rename the group and change its members. */
  isGroupAdmin?: boolean;
  away?: MemberAwayDto;
  /** '' when the actor no longer resolves. Never an id. */
  displayName: string;
  /** Advisory; see ConversationMemberDto.canOpenDirect. False when unknown. */
  canOpenDirect: boolean;
  /** Signed for the viewer in this conversation; null when none or unresolved. */
  avatarUrl?: string | null;
  /** Staff or a teacher of an organization with its official academy account set. */
  verified?: boolean;
}

export function toConversationDto(
  c: ConversationWithLearner,
  members?: ResolvedMember[],
  extra?: {
    unreadCount?: number;
    viewerRequiresApproval?: boolean;
    viewerModerates?: string[];
    viewerState?: ConversationViewerStateDto;
    lastMessage?: LastMessageDto | null;
    /** The learner's photo link, signed by the caller for the viewer; omitted when unknown. */
    learnerAvatarUrl?: string | null;
    /** The group's picture (its own photo, else its one child's), signed by the caller. */
    avatarUrl?: string | null;
    /** The VIEWER's own private labels (staff only). Omitted for anyone else. */
    labels?: Array<{ id: string; name: string; color: string }>;
    /** PD-33: the live cover, or null; omitted when not computed. */
    cover?: ConversationCoverDto | null;
    speakAs?: { supervisorId: string; supervisorName: string } | null;
    viewerMayWrite?: boolean;
    archiveKind?: 'dead' | 'idle' | null;
    viewerMayDeleteArchived?: boolean;
    viewerMayChangePhoto?: boolean;
    viewerMayRename?: boolean;
    hasOwnPhoto?: boolean;
    supervisor?: { id: string; name: string } | null;
    /** PD-36: non-members asked in (detail route). */
    summoned?: SummonedDto[];
    /** PD-80: the pinned lesson link (computed by the caller). */
    lessonLink?: { url: string; label: string; overridden: boolean } | null;
    /** PD-80, staff only: undecided held messages in this chat (omitted at zero). */
    shieldHeld?: number;
    /** PD-97: the subject of a student group, only for a student with added subjects. */
    subject?: { id: string | null; name: string } | null;
  },
): ConversationDto {
  return {
    id: c.id,
    type: c.type,
    familyId: c.familyId,
    learnerId: c.learnerId,
    title: c.title,
    state: conversationState(c),
    needsReply: needsReply(c),
    lastSeq: c.lastSeq.toString(),
    lastActivityAt: c.lastActivityAt.toISOString(),
    archivedAt: c.archivedAt?.toISOString() ?? null,
    teacherRequiresApproval: c.teacherRequiresApproval,
    parentRequiresApproval: c.parentRequiresApproval,
    ...(members ? { memberCount: members.length } : {}),
    members: members?.map((m) => ({
      actorId: m.actorId,
      actorKind: m.actorKind,
      memberRole: m.memberRole,
      isSilent: m.isSilent,
      ...(m.isGroupAdmin ? { isGroupAdmin: true as const } : {}),
      displayName: m.displayName,
      canOpenDirect: m.canOpenDirect,
      avatarUrl: m.avatarUrl ?? null,
      ...(m.verified ? { verified: true as const } : {}),
      ...(m.away ? { away: m.away } : {}),
    })),
    // Two fields enumerated by hand, like every other field here: the Learner
    // row is never spread, so `level`, `nextClassAt` and `teacherId` cannot
    // reach a client because somebody widened an include.
    learner: c.learner
      ? { id: c.learner.id, name: c.learner.name, avatarUrl: extra?.learnerAvatarUrl ?? null }
      : undefined,
    unreadCount: extra?.unreadCount,
    ...(extra?.shieldHeld ? { shieldHeld: extra.shieldHeld } : {}),
    viewerRequiresApproval: extra?.viewerRequiresApproval,
    ...(extra?.lessonLink !== undefined ? { lessonLink: extra.lessonLink } : {}),
    ...(extra?.viewerModerates ? { viewerModerates: extra.viewerModerates } : {}),
    viewerState: extra?.viewerState,
    lastMessage: extra?.lastMessage,
    avatarUrl: c.type === 'direct' ? undefined : (extra?.avatarUrl ?? null),
    ...(extra?.labels ? { labels: extra.labels } : {}),
    ...(extra?.cover !== undefined ? { cover: extra.cover } : {}),
    ...(extra?.speakAs ? { speakAs: extra.speakAs } : {}),
    ...(extra?.viewerMayWrite !== undefined ? { viewerMayWrite: extra.viewerMayWrite } : {}),
    ...(extra?.archiveKind !== undefined ? { archiveKind: extra.archiveKind, viewerMayDeleteArchived: extra.viewerMayDeleteArchived === true } : {}),
    ...(extra?.viewerMayChangePhoto !== undefined ? { viewerMayChangePhoto: extra.viewerMayChangePhoto } : {}),
    ...(extra?.viewerMayRename !== undefined ? { viewerMayRename: extra.viewerMayRename } : {}),
    ...(extra?.hasOwnPhoto !== undefined ? { hasOwnPhoto: extra.hasOwnPhoto } : {}),
    ...(extra?.supervisor !== undefined ? { supervisor: extra.supervisor } : {}),
    ...(extra?.summoned ? { summoned: extra.summoned } : {}),
    ...(extra?.subject ? { subject: extra.subject } : {}),
  };
}

export function toAttachmentDto(
  a: MessageAttachment,
  url: string | null = null,
  thumbnailUrl: string | null = null,
): AttachmentDto {
  return {
    id: a.id,
    kind: a.kind,
    mimeType: a.mimeType,
    byteSize: a.byteSize,
    originalName: a.originalName,
    durationMs: a.durationMs,
    width: a.width,
    height: a.height,
    url,
    thumbnailUrl,
  };
}

/**
 * The actor reference a message's author is, or null when it is nobody.
 *
 * `message.author_type` IS the actor kind, so no caller has to discover it — which
 * is what lets a whole page be resolved by kind rather than one row at a time. A
 * system message carries `author_id = null` by construction, and null is the one
 * honest answer for it: there is no person to name.
 *
 * Exported so that the code collecting references for a batch and the code reading
 * the batch back agree by construction rather than by convention.
 */
export function messageAuthorRef(
  m: Pick<Message, 'authorId' | 'authorType'>,
): ActorRef | null {
  return m.authorId ? { actorId: m.authorId, actorKind: m.authorType } : null;
}

/** PD-37: the ticks on a message, for its author. */
export type MessageStatus = 'sent' | 'delivered' | 'read';

/**
 * PD-37: what the mapper needs to draw ticks, resolved by the caller in one
 * query per page (`receipt-view.ts`). The mapper never queries.
 */
export interface ReceiptView {
  viewerId: string;
  /**
   * The conversation's countable SEATED readers -- live members who are neither
   * silent nor observers -- or null when the conversation is not known.
   */
  countableIn(conversationId: string): ReadonlySet<string> | null;
  /** Of those, the staff. Absent = none (older callers). */
  staffIn?(conversationId: string): ReadonlySet<string>;
  /**
   * Staff who read without a seat (PD-8 standing) and left a receipt row. They
   * count as readers, always on the staff side. Absent = none.
   */
  standingStaffIn?(conversationId: string): ReadonlySet<string>;
}

const RECEIPT_RANK: Record<string, number> = { sent: 0, delivered: 1, read: 2 };

/**
 * The ticks over the readers who count. Chat basics (owner, 2026-12-18):
 *   - the author is NOT staff: every non-staff reader counts on their own, and
 *     the whole staff side counts as ONE reader, as far along as any staff
 *     member got (any staff reading it is enough);
 *   - the author IS staff and non-staff readers exist: only they count;
 *   - otherwise every countable reader counts (the WhatsApp group rule).
 * `read` when every counted reader read it, `delivered` when every one has it,
 * otherwise `sent`. A recipient who has left, or sits silent or as an observer,
 * neither counts nor blocks. Staff who read without a seat count once they have
 * a receipt row.
 */
export function messageStatus(
  m: Pick<Message, 'authorId' | 'conversationId' | 'deletedForAll'> & { authorType?: string; receipts?: MessageReceipt[] },
  view: ReceiptView | undefined,
): MessageStatus | null {
  if (!view || m.deletedForAll || !m.authorId || !m.conversationId) return null;
  if (m.authorId !== view.viewerId) return null;
  const countable = view.countableIn(m.conversationId);
  if (!countable) return null;
  const staff = view.staffIn?.(m.conversationId);
  const standing = view.standingStaffIn?.(m.conversationId);
  const isStaff = (id: string) => !!staff?.has(id) || !!standing?.has(id);
  const eligible = (m.receipts ?? []).filter(
    (r) => r.actorId !== m.authorId && (countable.has(r.actorId) || !!standing?.has(r.actorId)),
  );
  const states = (rows: MessageReceipt[]) => rows.map((r) => r.state);
  const non = eligible.filter((r) => !isStaff(r.actorId));
  const staffRows = eligible.filter((r) => isStaff(r.actorId));
  let counted: string[];
  if (m.authorType !== 'staff') {
    counted = states(non);
    if (staffRows.length > 0) {
      counted.push(states(staffRows).reduce((a, b) => (RECEIPT_RANK[b] > RECEIPT_RANK[a] ? b : a)));
    }
  } else {
    counted = states(non.length > 0 ? non : eligible);
  }
  if (counted.length > 0 && counted.every((s) => s === ReceiptState.READ)) return ReceiptState.READ;
  if (counted.length > 0 && counted.every((s) => s !== ReceiptState.SENT)) return ReceiptState.DELIVERED;
  return ReceiptState.SENT;
}

/** PD-37: one person in a message's "Message info". */
export interface MessageInfoEntryDto {
  actorId: string;
  actorKind: string;
  displayName: string | null;
  avatarUrl: string | null;
  /** When they read it (readBy), when it reached them (deliveredTo), or null (pending). */
  at: string | null;
}

/** PD-37: who read a message and when. Countable readers only. */
export interface MessageInfoDto {
  messageId: string;
  status: MessageStatus;
  readBy: MessageInfoEntryDto[];
  deliveredTo: MessageInfoEntryDto[];
  pending: MessageInfoEntryDto[];
}

export type MessageWithRelations = Message & {
  attachments?: MessageAttachment[];
  reactions?: MessageReaction[];
  receipts?: MessageReceipt[];
  card?: MessageCard | null;
  mentions?: Array<Pick<MessageMention, 'spanStart' | 'spanLength' | 'targetActorId' | 'viaRole' | 'state'>>;
};

/**
 * Every relation a MessageDto is drawn from, in one place: a read path that
 * forgot one would serve a message without it. PD-36 mentions taken back by an
 * edit or a delete ('removed') are not chips any more.
 */
export const MESSAGE_INCLUDE = {
  attachments: true,
  reactions: true,
  receipts: true,
  card: true,
  mentions: {
    where: { state: { not: 'removed' } },
    select: { spanStart: true, spanLength: true, targetActorId: true, viaRole: true, state: true },
  },
} satisfies Prisma.MessageInclude;

/** PD-36: one chip per "@..." span; a role mention reaches several people under one chip. */
function toMentionDtos(
  rows: NonNullable<MessageWithRelations['mentions']>,
  viewerId: string | undefined,
): { mentions: MessageMentionDto[]; mentionsViewer: boolean } {
  const live = rows.filter((r) => r.state !== 'removed');
  const bySpan = new Map<number, typeof live>();
  for (const r of live) bySpan.set(r.spanStart, [...(bySpan.get(r.spanStart) ?? []), r]);
  const mentions = [...bySpan.values()]
    .map((group) => {
      const first = group[0]!;
      const role = (first.viaRole as 'supervisor' | 'admin' | null) ?? null;
      return { start: first.spanStart, length: first.spanLength, actorId: role ? null : first.targetActorId, role };
    })
    .sort((a, b) => a.start - b.start);
  return { mentions, mentionsViewer: !!viewerId && live.some((r) => r.targetActorId === viewerId) };
}

/**
 * @param authors Resolved authors from `IdentityService.resolveActors`, keyed by
 *   `actorRefKey`. Defaults to empty, which yields `authorDisplayName: null` —
 *   the same answer as an unresolvable author, because a caller that resolved
 *   nobody knows nothing about this author either. The mapper takes a map and
 *   never a service: resolving an identity is a query, and a mapper must not
 *   make one.
 */
function toAttribution(m: MessageWithRelations, realAuthor: ActorRef, authors: ResolvedActors, viewerId: string): MessageAttributionDto {
  const real = authors.get(actorRefKey(realAuthor));
  const shownId = m.displayAuthorId && m.displayAuthorId !== m.authorId ? m.displayAuthorId : null;
  const shownRef = shownId ? ({ actorId: shownId, actorKind: 'staff' } as ActorRef) : null;
  const supervisorSide = real?.staffRole === 'admin' || real?.staffRole === 'coverage';
  return {
    sender: { id: realAuthor.actorId, name: real?.displayName ?? null },
    shownAs: shownRef ? { id: shownRef.actorId, name: authors.get(actorRefKey(shownRef))?.displayName ?? null } : null,
    // A cover written before the stamp existed has no shown name, but the row still says it was a cover.
    viaCover: supervisorSide && (shownId !== null || m.onBehalfMode === 'coverage'),
    mine: m.authorId === viewerId,
    underMyName: shownId === viewerId && m.authorId !== viewerId,
  };
}

export interface MessageAttributionDto {
  sender: { id: string; name: string | null };
  shownAs: { id: string; name: string | null } | null;
  viaCover: boolean;
  mine: boolean;
  underMyName: boolean;
}

export function toMessageDto(
  m: MessageWithRelations,
  signedUrls: Map<string, { url: string; thumbnailUrl: string | null }> = new Map(),
  authors: ResolvedActors = new Map(),
  /** Signs a resolved author's photo for the viewer; absent means no photo links. */
  avatarFor?: (author: Actor) => string | null,
  /** PD-37: who the viewer is and who counts as a reader; absent means `status: null`. */
  receiptView?: ReceiptView,
  /** PD-61: everyone inside (staff, the teacher) is told who really sent a substituted message; only a parent is not. */
  viewerIsStaff = false,
  /** PD-70: set only when the viewer is a STAFF member (not a teacher, parent or student); it switches `attribution` on. */
  staffView?: { viewerId: string },
): MessageDto {
  const hidden = m.deletedForAll;
  const realAuthor = messageAuthorRef(m);
  // PD-61: a substituted message names the covered supervisor to everyone but its real sender.
  const substituted = !!m.displayAuthorId && !!m.authorId && receiptView?.viewerId !== m.authorId;
  const author: ActorRef | null = substituted ? { actorId: m.displayAuthorId as string, actorKind: 'staff' } as ActorRef : realAuthor;
  const mentioned = hidden ? { mentions: [], mentionsViewer: false } : toMentionDtos(m.mentions ?? [], receiptView?.viewerId);
  return {
    id: m.id,
    conversationId: m.conversationId,
    seq: m.seq?.toString() ?? null,
    authorKind: m.authorType,
    authorId: author ? author.actorId : m.authorId,
    authorDisplayName: author ? (authors.get(actorRefKey(author))?.displayName ?? null) : null,
    authorAvatarUrl: (() => {
      const resolved = author ? authors.get(actorRefKey(author)) : undefined;
      return resolved && avatarFor ? avatarFor(resolved) : null;
    })(),
    ...(author && authors.get(actorRefKey(author))?.verifiedOrganization ? { authorVerified: true as const } : {}),
    onBehalfMode: substituted ? 'owner' : m.onBehalfMode,
    sentBy: substituted && viewerIsStaff && realAuthor
      ? { id: realAuthor.actorId, name: authors.get(actorRefKey(realAuthor))?.displayName ?? null }
      : null,
    ...(staffView && realAuthor ? { attribution: toAttribution(m, realAuthor, authors, staffView.viewerId) } : {}),
    type: m.type,
    // A message deleted for everyone keeps its row for auditability, but its
    // body is never served again.
    body: hidden ? null : m.body,
    // A system message's event, parsed here so a client never has to parse
    // JSON out of `body` (which stays, unchanged, for clients that already do).
    systemEvent: !hidden && m.type === 'system' ? parseSystemEvent(m.body) : null,
    visibility: m.visibility,
    moderation: m.moderation,
    origin: m.origin,
    replyToMessageId: m.replyToMessageId,
    forwarded: m.forwarded,
    sticker: !hidden && !!m.stickerId,
    sentBySupport: m.impersonationId !== null,
    // Only its author gets the idempotency key back: it is a client-chosen id that other members' logs must not key on.
    clientMessageId: receiptView?.viewerId !== undefined && receiptView.viewerId === m.authorId ? m.clientMessageId : null,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    deletedForAll: m.deletedForAll,
    createdAt: m.createdAt.toISOString(),
    editedAt: hidden ? null : (m.editedAt?.toISOString() ?? null),
    attachments: hidden
      ? []
      : (m.attachments ?? [])
          // PD-90 PR 5: a sticker's clip is served as `stickerVideo`, not as an attachment an older app would have to place.
          .filter((a) => !(m.stickerId && a.kind === 'video'))
          .map((a) => {
            const signed = signedUrls.get(a.id);
            return toAttachmentDto(a, signed?.url ?? null, signed?.thumbnailUrl ?? null);
          }),
    ...(() => {
      const clip = hidden || !m.stickerId ? undefined : (m.attachments ?? []).find((a) => a.kind === 'video');
      if (!clip) return {};
      const signed = signedUrls.get(clip.id);
      return { stickerVideo: { ...toAttachmentDto(clip, signed?.url ?? null, signed?.thumbnailUrl ?? null), hasAudio: clip.hasAudio === true } };
    })(),
    reactions: (m.reactions ?? []).map((r) => {
      const actorName = (r as { actorName?: string }).actorName;
      return { actorId: r.actorId, emoji: r.emoji, ...(actorName ? { actorName } : {}) };
    }),
    status: messageStatus(m, receiptView),
    card:
      !hidden && m.card
        ? { kind: m.card.kind, lessonId: m.card.lessonId, payload: m.card.payload as Record<string, unknown> }
        : null,
    mentions: mentioned.mentions,
    mentionsViewer: mentioned.mentionsViewer,
  };
}

/** PD-57: a message the viewer's block hides (see MessageDto.hiddenByBlock). */
export function hideForBlock(dto: MessageDto): MessageDto {
  return {
    ...dto,
    body: null,
    systemEvent: null,
    editedAt: null,
    attachments: [],
    reactions: [],
    card: null,
    mentions: [],
    mentionsViewer: false,
    hiddenByBlock: true,
  };
}

/** What a pending message looks like to someone who may not read it yet. */
export function redactPending(dto: MessageDto): MessageDto {
  if (dto.moderation !== Moderation.PENDING) return dto;
  return { ...dto, body: null, attachments: [] };
}
