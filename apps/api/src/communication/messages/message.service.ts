import { COVER_LINE_PREFIX, displayedAsPrimary, isCoverLine } from '../conversations/display-identity';
import { signActorAvatar } from '../profile/avatar-urls';
import { holdingSupervisors, responsibleSupervisors } from '../conversations/responsible-supervisor';
import { sharedReadPartners, readStaffUpTo } from './handover-read-sync';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Conversation, ConversationMember, Message, Prisma } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { AuthorizationService } from '../../platform/authorization.service';
import { AppConfigService } from '../../platform/app-config.service';
import { ContentFilterService } from '../../platform/content-filter/content-filter.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import { retryOnTransactionConflict } from '../../platform/transaction-retry';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../../platform/tokens';
import type { AuditService } from '../../platform/audit.service';
import type {
  ActorRef,
  IdentityService,
  ResolvedActors,
} from '../../platform/identity.service';
import { actorRefKey } from '../../platform/identity.service';
import { Actor } from '../../platform/types';
import { ConversationService, isUuid } from '../conversations/conversation.service';
import { AttachmentService } from '../attachments/attachment.service';
import { objectKeyBelongsToConversation } from '../attachments/object-key';
import { OutboxService } from '../outbox/outbox.service';
import { CommEvent } from '../contracts/events';
import {
  MESSAGE_INCLUDE,
  MessageDto,
  MessageInfoDto,
  MessageInfoEntryDto,
  MessageWithRelations,
  ReceiptView,
  messageAuthorRef,
  messageStatus,
  toMessageDto,
  hideForBlock,
  needsReply,
  conversationState,
} from '../contracts/dto';
import {
  ActorKind,
  ConversationType,
  MessageType,
  Moderation,
  OnBehalfMode,
  Origin,
  RECEIPT_RANK,
  ReceiptState,
  Visibility,
} from '../contracts/vocab';
import { currentImpersonationId } from '../../platform/request-context';
import { MentionService } from '../mentions/mention.service';
import { buildReceiptView, isCountableReader, standingStaffByConversation } from './receipt-view';
import { withOwedMakeups } from './owed-makeup';
import { ListCursor, parseListCursor } from './list-cursor';
import { MESSAGE_MAX_CHARACTERS, messageTooLong } from './message-length';
import { NOT_SHIELDED, ShieldService } from '../../contact-shield/shield.service';
import { SHIELD_TEXT } from '../../contact-shield/contact-shield.config';
import { newScratch, StickerService, type StickerScratch } from '../stickers/sticker.service';
import { BLOCK_HIDEABLE_MESSAGE_TYPES, blockedBy, hasBlocked, hideableByBlock, notHiddenByBlock } from '../../platform/blocks';

export interface AttachmentInput {
  kind: string;
  objectKey: string;
  mimeType: string;
  byteSize: number;
  checksumSha256?: string | null;
  originalName?: string | null;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  thumbnailObjectKey?: string | null;
  /**
   * PD-90 PR 5: whether a sticker clip has a sound track. SERVER-DECIDED: whatever a client sends is ignored; the sticker path
   * sets it from the probed clip, and only a sticker's clip stores it.
   */
  hasAudio?: boolean | null;
}

export interface SendMessageInput {
  conversationId: string;
  /**
   * PD-90: a sticker. `{ id }` sends one from the library or the sender's My stickers (its picture is copied into this
   * conversation, its words become the body); `{ create: true }` sends the one WebP attachment as a new sticker of the
   * sender's and saves it to My stickers. Either way it is an ordinary picture message with `sticker` set, and its words
   * go through the contact shield as any body does.
   */
  sticker?: { id?: string; create?: boolean };
  /** SERVER-ONLY: a forward of a sticker stays a sticker (set by forward() after it authorized the source). */
  forwardedStickerId?: string;
  senderId: string;
  type?: string;
  body?: string | null;
  visibility?: string;
  origin?: string;
  /** Client-generated idempotency key. Strongly recommended on mobile. */
  clientMessageId?: string | null;
  replyToMessageId?: string | null;
  attachments?: AttachmentInput[];
  /** Only assist / escalation are honoured; owner vs coverage is derived. */
  requestedMode?: string;
  /**
   * PD-61 part 1: 'supervisor' = be shown under the name of the supervisor responsible for this group (a permission of
   * management and supervisors, per message); absent or 'self' = the sender's own name (the default).
   */
  speakAs?: 'self' | 'supervisor';
  /**
   * SERVER-ONLY: set by forward() after it authorized the source. The send
   * route never passes it, so a client cannot claim a message is a forward.
   */
  forwardedFromMessageId?: string;
  /**
   * PD-36: the "@..." spans in `body` -- `{ start, length, actorId }` for a
   * person, `{ start, length, role }` for a parent's @supervisor / @admin.
   * Validated and resolved by MentionService; an ineligible one refuses the send.
   */
  mentions?: unknown;
}

export interface ForwardInput {
  actorId: string;
  /** The conversation the messages are forwarded FROM (the route's). */
  conversationId: string;
  messageIds: unknown;
  toConversationIds: unknown;
  /** Optional idempotency, one per (target, message): `${target}:${messageId}` -> clientMessageId. */
  clientMessageIds?: unknown;
}

export interface ListMessagesInput {
  conversationId: string;
  actorId: string;
  before?: string;
  after?: string;
  limit?: number;
}

type MemberFacts = Pick<ConversationMember, 'id' | 'actorId' | 'memberRole' | 'isSilent'>;
const memberFacts = (m: MemberFacts | null) => (m ? `${m.id}:${m.actorId}:${m.memberRole}:${m.isSilent}` : '-');

/**
 * RT-014: has membership moved between the send's pre-check and its locked
 * read? The sender's own row (present, role, silence) and the whole live set
 * (which canSend reads for BR-1 and admin presence, and which names the
 * recipients). Exported for its unit test.
 */
export function membershipMoved(
  senderBefore: MemberFacts | null,
  senderNow: MemberFacts | null,
  liveBefore: readonly MemberFacts[],
  liveNow: readonly MemberFacts[],
): boolean {
  if (memberFacts(senderBefore) !== memberFacts(senderNow)) return true;
  const set = (rows: readonly MemberFacts[]) => rows.map(memberFacts).sort().join('|');
  return set(liveBefore) !== set(liveNow);
}

/** PARENT-003: one answer for every client, naming the limit. */
const tooLong = () =>
  new CommError(CommErrorCode.MESSAGE_TOO_LONG, `a message may be at most ${MESSAGE_MAX_CHARACTERS} characters`, 400);

/** Chat basics: how many of the newest messages a standing reader's first receipt rows cover. */
const STANDING_RECEIPT_WINDOW = 500n;

@Injectable()
export class MessageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly outbox: OutboxService,
    private readonly config: AppConfigService,
    private readonly attachments: AttachmentService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    // PD-36. Optional so the positional constructions the harnesses share do
    // not shift; without it a send carries no mentions (and grants nothing).
    @Optional() private readonly mentions?: MentionService,
    // LD-12 / MG-3. Optional for the same reason; absent, the filter is the
    // real one with the draft list -- never no filter.
    @Optional() private readonly contentFilter: ContentFilterService = new ContentFilterService(config),
    // PD-80. Optional like the two above: absent, nothing is held or logged.
    @Optional() private readonly shield?: ShieldService,
    // PD-90. Optional like the others: absent, `sticker` on a send is refused.
    @Optional() private readonly stickers?: StickerService,
  ) {}

  /**
   * The authors of these messages, resolved in a bounded number of queries.
   *
   * This service does three things here and no more: collect the distinct
   * references, ask the identity service, hand the map to the mapper. Actor
   * resolution itself belongs to `IdentityService` and is not reimplemented —
   * there is one place that knows how a uuid becomes a person.
   *
   * BOUNDED BY KIND, NOT BY ROWS. `message.author_type` is the actor kind, so a
   * page of any size costs at most one query per kind present (3), and a page
   * whose authors are all contacts costs one. Deduplication is on
   * `(actorKind, actorId)`, so the same author appearing eighty times is one
   * lookup — and `STAFF:x` and `TEACHER:x` stay two, which an id-keyed map would
   * silently conflate.
   */
  private async authorsFor(
    rows: ReadonlyArray<Pick<Message, 'authorId' | 'authorType'> & { displayAuthorId?: string | null }>,
  ): Promise<ResolvedActors> {
    const refs: ActorRef[] = [];
    for (const row of rows) {
      const ref = messageAuthorRef(row);
      if (ref) refs.push(ref);
      // PD-61: who the parents see in place of a substitute.
      if (row.displayAuthorId) refs.push({ actorId: row.displayAuthorId, actorKind: 'staff' } as ActorRef);
    }
    return this.identity.resolveActors(refs);
  }

  /**
   * PD-37: the countable readers of every conversation in which the viewer
   * wrote one of `rows` -- one query, and none at all when the page holds
   * nothing of theirs (only an author sees ticks).
   */
  private async receiptViewFor(
    viewerId: string,
    rows: ReadonlyArray<Pick<Message, 'authorId' | 'conversationId'> & { receipts?: Array<{ actorId: string }> }>,
  ): Promise<ReceiptView> {
    const mine = rows.filter((m) => m.authorId === viewerId && m.conversationId);
    const convIds = [...new Set(mine.map((m) => m.conversationId!))];
    if (convIds.length === 0) return buildReceiptView(viewerId, new Map(), []);
    const convs = await this.prisma.conversation.findMany({
      where: { id: { in: convIds } },
      select: {
        id: true,
        type: true,
        // Every member row, left ones too: a member who left is not "standing".
        members: { select: { conversationId: true, actorId: true, actorKind: true, leftAt: true, isSilent: true, memberRole: true } },
      },
    });
    const receiptActors = new Map<string, Set<string>>();
    for (const m of mine) {
      const set = receiptActors.get(m.conversationId!) ?? new Set<string>();
      for (const r of m.receipts ?? []) set.add(r.actorId);
      receiptActors.set(m.conversationId!, set);
    }
    const members = convs.flatMap((c) => c.members);
    return buildReceiptView(
      viewerId,
      new Map(convs.map((c) => [c.id, c.type])),
      members,
      await standingStaffByConversation(this.prisma, receiptActors, members),
    );
  }

  // -------------------------------------------------------------------
  // Send
  // -------------------------------------------------------------------

  /**
   * RT-014: the send locks the conversation's member rows, then the
   * conversation row. Some writers take them the other way round -- a room
   * sync whose member insert takes KEY SHARE on the conversation (foreign-key
   * check) before it removes someone, chat.erase_account, a seat sweep
   * removing two seats of one conversation -- so the two can deadlock, and
   * Postgres cancels one of them (40P01). When it cancels the send, the whole
   * send runs once more from the start: the pre-check, then the transaction.
   *
   * Safe to repeat: the cancelled transaction is rolled back whole, and
   * nothing before it writes. Nothing after it can raise a deadlock either
   * (plain reads), so a retry never follows a committed message. And with a
   * clientMessageId the retry's idempotency fast path, then the unique index,
   * returns the one message rather than a second. A second deadlock is a
   * retryable 503 (DATABASE_UNAVAILABLE), never a 500.
   */
  async send(input: SendMessageInput): Promise<MessageDto> {
    const scratch = newScratch();
    try {
      return await retryOnTransactionConflict(() => this.sendOnce(input, scratch));
    } catch (e) {
      // PD-90: a refused sticker send leaves no copy and no half-made sticker behind.
      await this.stickers?.discard(scratch);
      throw e;
    }
  }

  private async sendOnce(input: SendMessageInput, scratch: StickerScratch = newScratch()): Promise<MessageDto> {
    const now = new Date();
    // A retry after a deadlock starts from nothing: what the first attempt made is removed.
    await this.stickers?.discard(scratch);
    const actor = await this.conversations.requireActor(input.senderId);
    const conv = await this.conversations.requireConversation(input.conversationId);
    // RT-030: the sender must belong to the conversation's organization, and
    // this must be the FIRST thing asked of a loaded conversation. Another
    // tenant's conversation is answered exactly as an unknown one; any check
    // placed before this one (attachment MIME, object-key namespace,
    // idempotency) would answer differently for a conversation that exists.
    const tenant = this.authz.canActInOrganization(actor, conv.organizationId);
    if (!tenant.allowed) throw new CommError(tenant.code, tenant.reason, 404);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    // Idempotency fast path. The unique index is the real guarantee; this only
    // avoids repeating the work in the common retry case.
    if (input.clientMessageId) {
      const existing = await this.findByClientMessageId(
        conv.id,
        actor.actorId,
        input.clientMessageId,
        actor.kind,
      );
      if (existing) return existing;
    }

    const visibility = input.visibility ?? Visibility.CUSTOMER;
    // A client may never author a SYSTEM message or claim a non-user origin:
    // those are how the backend speaks, and impersonating them would let a user
    // post something that reads as coming from Jawwid itself. A CARD is
    // refused outright (PD-11): it is a ticket's record, written only by the
    // service that wrote the record, so one sent here would be a forgery.
    // PD-90: a sticker is a picture message, whatever the client calls it.
    if (input.sticker) {
      if (!this.stickers) throw new CommError(CommErrorCode.STICKER_NOT_ENABLED, 'stickers are not available', 403);
      if (input.type && input.type !== MessageType.IMAGE) throw new CommError(CommErrorCode.VALIDATION, 'a sticker is sent as a picture', 400);
      if (!input.sticker.id === !input.sticker.create) throw new CommError(CommErrorCode.VALIDATION, 'send a sticker by id, or create one', 400);
      if (input.sticker.id && (input.attachments?.length ?? 0) > 0) throw new CommError(CommErrorCode.VALIDATION, 'a ready sticker carries no attachment', 400);
      const n = input.attachments?.length ?? 0;
      if (input.sticker.create && (n < 1 || n > 2)) throw new CommError(CommErrorCode.VALIDATION, 'a new sticker carries one picture and at most one recording', 400);
    }
    const requestedType = input.sticker ? MessageType.IMAGE : (input.type ?? MessageType.TEXT);
    if (requestedType === MessageType.CARD) {
      throw new CommError(CommErrorCode.VALIDATION, 'a card is written by its ticket, never sent', 400);
    }
    const type =
      actor.kind === ActorKind.SYSTEM
        ? requestedType
        : requestedType === MessageType.SYSTEM
          ? MessageType.TEXT
          : requestedType;
    const origin =
      actor.kind === ActorKind.SYSTEM ? (input.origin ?? Origin.AUTOMATION) : Origin.USER;

    // Size and MIME limits are enforced here, on the path every caller takes,
    // not only on the upload-authorization endpoint.
    for (const a of input.attachments ?? []) {
      this.attachments.validate(a.kind, a.mimeType, a.byteSize, a.durationMs);
    }

    // And the object keys must belong to THIS conversation. `conv.id` is the
    // conversation the server resolved and authorized `canSend` against, not
    // the id in the key -- a key names a namespace, and the namespace in a
    // client-supplied key is a claim. Without this, a member of one
    // conversation could attach another's object key and then be handed a
    // signed URL for it by the ordinary read path.
    //
    // The signing boundary re-checks this independently
    // (`AttachmentService.signUrlsForMessages`); doing it here as well means a
    // foreign key never reaches the database, and the caller gets a 403 rather
    // than a unique-constraint 500.
    this.attachments.assertAttachmentsBelongTo(conv.id, input.attachments ?? []);

    const family = conv.familyId
      ? await this.prisma.family.findUnique({
          where: { id: conv.familyId },
          select: { ownerId: true },
        })
      : null;

    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
    });

    const decision = await this.authz.canSend(
      actor,
      conv,
      membership,
      { visibility, requestedMode: input.requestedMode },
      now,
      family?.ownerId ?? null,
      members.map((m) => m.actorKind),
      // C-4: admin presence is evaluated at post time, not only as committed
      // membership state.
      await this.conversations.liveMembersOf(conv.id),
    );
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    // PD-90: a ready sticker's picture is copied into THIS conversation now that the sender may post here; the words on
    // it become the body, so everything below (content filter, contact shield, held, released, rejected) treats them as
    // the message text -- on every send, including of a sticker someone saved.
    let stickerId: string | null = input.forwardedStickerId && input.forwardedFromMessageId ? input.forwardedStickerId : null;
    let stickerUsed: string | null = null;
    if (input.sticker?.id && this.stickers) {
      const ready = await this.stickers.prepareSend(actor.actorId, input.sticker.id, conv.id, scratch);
      for (const a of ready.attachments) this.attachments.validate(a.kind, a.mimeType, a.byteSize, a.durationMs);
      input = { ...input, attachments: ready.attachments, body: ready.body };
      stickerId = ready.stickerId;
      stickerUsed = ready.stickerId;
    }

    // PARENT-023: and each object is really there, as authorized -- else the
    // message would point at nothing and its bubble could never open. After
    // canSend, so only a sender learns whether an object is in storage.
    await this.attachments.assertUploaded(input.attachments ?? []);
    if (input.sticker?.create && this.stickers) {
      stickerId = await this.stickers.prepareCreate(actor.actorId, conv.id, input.attachments ?? [], input.body, scratch);
      stickerUsed = stickerId;
      const probedAudio = scratch.created?.videoHasAudio ?? null;
      input = {
        ...input,
        body: input.body?.trim() ? input.body.trim() : null,
        attachments: (input.attachments ?? []).map((a) => ({ ...a, hasAudio: a.kind === 'video' ? probedAudio : null })),
      };
    }

    this.validateContent(type, input);
    // LD-12 / MG-3: a text and a caption alike (a forward is a send, so its
    // text too), after canSend: only someone who may post here learns of it.
    await this.contentFilter.assertAllowed(actor.kind, input.body);
    await this.validateReplyTarget(conv.id, input.replyToMessageId ?? null);

    // PD-36: resolved before the transaction; a mention of anyone this sender
    // may not reach here refuses the whole send. Never on a forward.
    const planMentions = (against: ReadonlyArray<Pick<ConversationMember, 'actorId' | 'actorKind'>>) =>
      this.mentions && !input.forwardedFromMessageId
        ? this.mentions.plan({
            actor,
            conversation: conv,
            body: input.body,
            visibility,
            raw: input.mentions,
            members: against,
            now,
          })
        : Promise.resolve([]);
    let plannedMentions = await planMentions(members);
    let mentionsLimited = false;

    // PD-80: the contact shield. Decided here, before anything is stored or sent anywhere; a held message is written as
    // PENDING and goes no further than its sender and management. Off (the default) is exactly the line below.
    const shieldAssessment = this.shield
      ? await this.shield.assess({
          actor,
          conv,
          members,
          body: input.body,
          visibility,
          mentions: plannedMentions.map((m) => ({ start: m.start, length: m.length })),
          now,
          surface: 'message',
        })
      : NOT_SHIELDED;
    const held = shieldAssessment.hold;

    // PD-14 (2026-10-20): every message is published when it is sent. Nothing
    // is held for approval; a group admin moderates afterwards (edit, delete).
    // (PD-80: except what the contact shield holds, in enforce mode.)
    const moderation = held ? Moderation.PENDING : Moderation.PUBLISHED;
    const stickyMinutes = await this.config.get('handoff.grace_minutes');
    const activeHandler = await this.conversations.responsibleSupervisor(conv);

    const heldBox: { info: { holdId: string; assignee: string | null; recipients: string[] } | null } = { info: null };
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // RT-014: the membership this send is decided on is held until it
        // commits. FOR SHARE on every live member row of the conversation,
        // taken BEFORE the conversation row: a plain removal updates its
        // member row first and only then takes the conversation row (the
        // announcement it posts locks it), so the opposite order would
        // deadlock with it. Writers that take a lock this send needs before
        // they update a member row (a member insert's foreign-key KEY SHARE on
        // the conversation, erase_account's account lock, a sweep removing two
        // seats of one conversation) can still deadlock with it; `send`
        // retries once for them. Id order, as the delivery locks take the same
        // rows (RT-009). A removal that committed first is skipped here (its
        // row no longer matches `left_at IS NULL` once re-checked); one that
        // arrives later waits for this commit, so the message is ordered
        // strictly before it.
        await tx.$queryRaw`
          SELECT 1 FROM chat.conversation_member
           WHERE conversation_id = ${conv.id}::uuid AND left_at IS NULL
           ORDER BY id FOR SHARE`;
        // Serialize sequence assignment. Ordering is decided by the server,
        // never by a device clock.
        // The locked row is also the authority for the message's tenant
        // (RT-030): the column default is the seeded organization, and
        // message_same_organization refuses it for every other tenant.
        const locked = await tx.$queryRaw<Array<{ last_seq: bigint; organization_id: string }>>`
          SELECT last_seq, organization_id::text AS organization_id
            FROM chat.conversation WHERE id = ${conv.id}::uuid FOR UPDATE
        `;
        if (locked.length === 0) {
          throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
        }
        const seq = locked[0].last_seq + BigInt(1);
        const organizationId = locked[0].organization_id;
        // RT-032: the author is still live under lock, or this send is ordered
        // before their deactivation commits.
        await this.conversations.assertActorLive(tx, actor);

        // RT-014: membership as it stands under those locks is the authority.
        // The decision above was made on reads taken before this transaction;
        // when they no longer match -- the sender's own seat, or anyone's
        // presence, role or silence -- the same decision is taken again on the
        // locked state, and refuses with the same error a fresh send would.
        const liveNow = await tx.conversationMember.findMany({
          where: { conversationId: conv.id, leftAt: null },
        });
        const memberNow = liveNow.find((m) => m.actorId === actor.actorId) ?? null;
        let onBehalfMode = decision.onBehalfMode;
        if (membershipMoved(membership, memberNow, members, liveNow)) {
          const again = await this.authz.canSend(
            actor,
            conv,
            memberNow,
            { visibility, requestedMode: input.requestedMode },
            now,
            family?.ownerId ?? null,
            liveNow.map((m) => m.actorKind),
            await this.conversations.liveMembersOf(conv.id, tx),
          );
          if (!again.allowed) throw new CommError(again.code, again.reason);
          onBehalfMode = again.onBehalfMode;
          plannedMentions = await planMentions(liveNow);
        }

        // Recipients: live members other than the author, as locked above.
        // Internal notes never reach a contact or a teacher.
        // A held message has no recipient yet: no receipt, so no unread, and no one to notify.
        const recipients = held
          ? []
          : liveNow.filter(
              (m) =>
                m.actorId !== actor.actorId &&
                (visibility === Visibility.CUSTOMER || m.actorKind === ActorKind.STAFF),
            );

        // PD-61: a substitute writes under the covered supervisor's name, for what parents can read. The
        // live row decides, under this transaction's snapshot -- never the client. author_id stays the real
        // sender; an internal note is staff-only and keeps her own name.
        let displayAuthorId: string | null = null;
        if (actor.kind === ActorKind.STAFF && visibility === Visibility.CUSTOMER) {
          const sub = await tx.$queryRaw<Array<{ id: string | null }>>`
            SELECT chat.active_substitution(${actor.actorId}::uuid, ${conv.id}::uuid, now()) AS id`;
          displayAuthorId = sub[0]?.id ?? null;
          // A live PD-33 cover is the same rule (owner, 2026-12-09): a family never learns a supervisor is covered.
          if (!displayAuthorId) displayAuthorId = (await displayedAsPrimary(tx, conv.id, [actor.actorId])).get(actor.actorId) ?? null;
          // PD-61 part 1: management and supervisors may choose, per message, the responsible supervisor's name.
          // The real author is recorded in author_id regardless; staff views show it (MessageDto.sentBy).
          if (!displayAuthorId && input.speakAs === 'supervisor') {
            // A substitute holding this chat chooses nothing: shown as the primary in a group, as herself in a private chat.
            const held = await tx.$queryRaw<Array<{ id: string | null }>>`
              SELECT chat.handover_primary(${actor.actorId}::uuid, ${conv.id}::uuid, now())::text AS id`;
            if (held[0]?.id) throw new CommError(CommErrorCode.VALIDATION, 'a substitute is always shown as the supervisor she holds; there is no choice to make', 409);
            const may = this.authz.canSpeakAsSupervisor(actor);
            if (!may.allowed) throw new CommError(may.code, may.reason);
            const target = (await responsibleSupervisors(tx, [conv.id])).get(conv.id) ?? null;
            if (!target) throw new CommError(CommErrorCode.VALIDATION, 'this conversation has no responsible supervisor to speak as', 409);
            // Speaking "as the supervisor" while being her is just speaking.
            if (target !== actor.actorId) displayAuthorId = target;
          }
        } else if (input.speakAs === 'supervisor') {
          throw new CommError(CommErrorCode.VALIDATION, 'an internal note is always under your own name', 409);
        }
        const message = await tx.message.create({
          data: {
            organizationId,
            conversationId: conv.id,
            authorType: actor.kind,
            authorId: actor.kind === ActorKind.SYSTEM ? null : actor.actorId,
            displayAuthorId,
            onBehalfMode,
            type,
            body: input.body ?? null,
            visibility,
            moderation,
            origin,
            seq,
            replyToMessageId: input.replyToMessageId ?? null,
            clientMessageId: input.clientMessageId ?? null,
            forwarded: !!input.forwardedFromMessageId,
            forwardedFromMessageId: input.forwardedFromMessageId ?? null,
            stickerId,
            // PD-21: written by an administrator in a support session -- labelled to every reader.
            impersonationId: currentImpersonationId(),
            attachmentsJson: [],
            attachments: input.attachments?.length
              ? {
                  create: input.attachments.map((a) => ({
                    kind: a.kind,
                    objectKey: a.objectKey,
                    mimeType: a.mimeType,
                    byteSize: a.byteSize,
                    checksumSha256: a.checksumSha256 ?? null,
                    originalName: a.originalName ?? null,
                    durationMs: a.durationMs ?? null,
                    width: a.width ?? null,
                    height: a.height ?? null,
                    thumbnailObjectKey: a.thumbnailObjectKey ?? null,
                    // Only a sticker's clip keeps it, and only as the server decided it (never a client's word).
                    hasAudio: stickerId && a.kind === 'video' ? (a.hasAudio ?? null) : null,
                  })),
                }
              : undefined,
          },
          include: MESSAGE_INCLUDE,
        });

        // Advance the conversation and the customer/staff clocks.
        const patch: Prisma.ConversationUpdateInput = held ? { lastSeq: seq } : { lastSeq: seq, lastActivityAt: now };
        if (visibility === Visibility.CUSTOMER && !held) {
          if (actor.kind === ActorKind.CONTACT) {
            patch.lastCustomerMessageAt = now;
            // A customer message reopens a resolved conversation.
            patch.resolvedAt = null;
          } else if (actor.kind === ActorKind.STAFF) {
            patch.lastStaffMessageAt = now;
            // Stickiness: whoever just replied keeps it for the grace window.
            patch.stickyHandler = { connect: { id: actor.actorId } };
            patch.stickyUntil = new Date(now.getTime() + stickyMinutes * 60_000);
          }
        }
        const updated = await tx.conversation.update({ where: { id: conv.id }, data: patch });

        if (recipients.length > 0) {
          await tx.messageReceipt.createMany({
            data: recipients.map((r) => ({
              messageId: message.id,
              actorId: r.actorId,
              state: ReceiptState.SENT,
            })),
            skipDuplicates: true,
          });
        }
        // PD-91: answering a chat is opening it -- the sender's own "marked unread" goes (only theirs).
        await tx.$executeRaw`
          UPDATE chat.conversation_participant_state SET marked_unread_at = NULL
           WHERE conversation_id = ${conv.id}::uuid AND actor_id = ${actor.actorId}::uuid AND marked_unread_at IS NOT NULL`;
        // Shift handover: a reply from the primary or the substitute is a read for both of them.
        if (!held && actor.kind === ActorKind.STAFF) {
          await this.shareHandoverRead(tx, conv.id, actor.actorId, seq, true);
        }
        // PD-36: counted and written under the conversation lock held above,
        // so the rate limits are exact on every replica.
        if (this.mentions && !held) {
          const recorded = await this.mentions.record(tx, plannedMentions, message, conv, actor, now);
          mentionsLimited = recorded.limited;
          (message as MessageWithRelations).mentions = recorded.rows;
        }
        // A held message is never fanned out: no event, so no websocket, push, preview or unread for anyone.
        if (!held) {
          await this.outbox.enqueue(tx, CommEvent.MESSAGE_CREATED, {
            conversationId: conv.id,
            messageId: message.id,
            seq: seq.toString(),
            authorKind: message.authorType,
            authorId: message.authorId,
            ...(message.displayAuthorId ? { displayAuthorId: message.displayAuthorId } : {}),
            type: message.type,
            visibility: message.visibility,
            moderation: message.moderation,
            createdAt: message.createdAt.toISOString(),
          });

          await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UPDATED, {
            conversationId: updated.id,
            familyId: updated.familyId,
            state: conversationState(updated),
            needsReply: needsReply(updated),
            lastActivityAt: updated.lastActivityAt.toISOString(),
            handlerId: activeHandler,
          });
        }
        if (held && this.shield) {
          heldBox.info = await this.shield.hold(tx, { organizationId, conversationId: conv.id, messageId: message.id, actor, assessment: shieldAssessment });
          (message as { shieldHoldId?: string | null }).shieldHoldId = heldBox.info.holdId;
        } else if (shieldAssessment.log && this.shield) {
          // monitor (and staff, and intent only): detected, logged, delivered as ever.
          await this.shield.recordDetection(tx, { organizationId, conversationId: conv.id, messageId: message.id, actor, assessment: shieldAssessment });
        }

        await this.audit.event(tx, {
          familyId: conv.familyId,
          actorKind: actor.kind,
          actorId: actor.kind === ActorKind.SYSTEM ? null : actor.actorId,
          type: 'message_sent',
          // Deliberately no body: message contents never enter the event log.
          payload: { conversationId: conv.id, messageId: message.id, type, visibility, moderation },
        });

        if (
          onBehalfMode === OnBehalfMode.ASSIST ||
          onBehalfMode === OnBehalfMode.ESCALATION
        ) {
          await this.audit.audit(tx, {
            actorId: actor.actorId,
            action: `message.${onBehalfMode}`,
            entity: 'conversation',
            entityId: conv.id,
            after: { messageId: message.id },
            reason: `staff replied with on_behalf_mode=${onBehalfMode}`,
          });
        }

        return message;
      });

      scratch.done = true;
      if (stickerUsed && this.stickers) await this.stickers.recordUse(actor.actorId, stickerUsed);
      // Sign this message's attachment URLs too. Without it a sender's own
      // voice note comes back with url: null and is unplayable until the thread
      // is re-fetched -- the message is there, but it cannot be heard.
      const dto = toMessageDto(
        created,
        await this.attachments.signUrlsForMessages([created.id], actor.actorId),
        await this.authorsFor([created]),
        (author) => signActorAvatar(author, conv.id, actor.actorId),
        await this.receiptViewFor(actor.actorId, [created]),
        actor.kind !== ActorKind.CONTACT,
        actor.kind === ActorKind.STAFF ? { viewerId: actor.actorId } : undefined,
      );
      if (heldBox.info && this.shield) {
        await this.shield.afterHold({ organizationId: conv.organizationId, conversationId: conv.id, messageId: created.id, holdId: heldBox.info.holdId, actor, assessment: shieldAssessment, recipients: heldBox.info.recipients, now });
        // The sender is told it waits, in fixed words; what was found is never said.
        return { ...dto, shield: { state: 'held' as const, notice: SHIELD_TEXT.heldNotice } };
      }
      return mentionsLimited ? { ...dto, mentionsLimited: true } : dto;
    } catch (e) {
      // Concurrent duplicate submission of the same client_message_id.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002' &&
        input.clientMessageId
      ) {
        const existing = await this.findByClientMessageId(
          conv.id,
          actor.actorId,
          input.clientMessageId,
          actor.kind,
        );
        if (existing) {
          await this.stickers?.discard(scratch);
          return existing;
        }
      }
      throw e;
    }
  }

  private async findByClientMessageId(
    conversationId: string,
    authorId: string,
    clientMessageId: string,
    authorKind: string,
  ): Promise<MessageDto | null> {
    const found = await this.prisma.message.findFirst({
      where: { conversationId, authorId, clientMessageId },
      include: MESSAGE_INCLUDE,
    });
    // The idempotent-replay path returns the original message, so it must carry
    // the same playable URLs a first send does.
    if (!found) return null;
    return toMessageDto(
      found,
      await this.attachments.signUrlsForMessages([found.id], authorId),
      await this.authorsFor([found]),
      (author) => signActorAvatar(author, conversationId, authorId),
      await this.receiptViewFor(authorId, [found]),
      true, // the author of a replayed send is the viewer; a staff sender may see sentBy
      authorKind === ActorKind.STAFF ? { viewerId: authorId } : undefined,
    );
  }

  private validateContent(type: string, input: SendMessageInput): void {
    const hasBody = typeof input.body === 'string' && input.body.trim().length > 0;
    // PARENT-003: a text and a caption alike, as the clients count them.
    if (typeof input.body === 'string' && messageTooLong(input.body)) throw tooLong();
    const hasAttachments = (input.attachments?.length ?? 0) > 0;
    if (type === MessageType.TEXT && !hasBody) {
      throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'a text message requires a body', 400);
    }
    if (type !== MessageType.TEXT && type !== MessageType.SYSTEM && !hasAttachments) {
      throw new CommError(
        CommErrorCode.EMPTY_MESSAGE,
        `a ${type} message requires at least one attachment`,
        400,
      );
    }
  }

  /** A reply may only target a message in the same conversation. */
  private async validateReplyTarget(conversationId: string, replyToMessageId: string | null) {
    if (!replyToMessageId) return;
    const target = await this.prisma.message.findUnique({
      where: { id: replyToMessageId },
      select: { conversationId: true },
    });
    if (!target) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'reply target not found', 404);
    }
    if (target.conversationId !== conversationId) {
      throw new CommError(
        CommErrorCode.REPLY_TARGET_CROSS_CONVERSATION,
        'cannot reply to a message in another conversation',
      );
    }
  }

  // -------------------------------------------------------------------
  // Read
  // -------------------------------------------------------------------

  async list(
    input: ListMessagesInput,
  ): Promise<{ messages: MessageDto[]; nextBefore: string | null }> {
    // LR-38: the cursors are checked first, so a malformed one is a 400 and
    // never a BigInt SyntaxError (500), and before+after is refused, not merged.
    const cursor = parseListCursor(input.before, input.after);
    const actor = await this.conversations.requireActor(input.actorId);
    const conv = await this.conversations.requireConversation(input.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    // Group package lock: a parent of an ended package reads no history, only the notice on the conversation.
    if (await this.authz.historyHiddenFrom(actor, conv.id)) return { messages: [], nextBefore: null };

    const maxLimit = await this.config.get('communication.page_size_max');
    const defaultLimit = await this.config.get('communication.page_size_default');
    const limit = Math.min(input.limit ?? defaultLimit, maxLimit);

    const ascending = cursor.after !== undefined;
    // A card that owes a make-up reads its live make-up's time (owed-makeup.ts).
    const rows = await withOwedMakeups(this.prisma, await this.prisma.message.findMany({
      where: this.visibilityFilter(actor, conv.id, cursor),
      include: MESSAGE_INCLUDE,
      orderBy: { seq: ascending ? 'asc' : 'desc' },
      take: limit,
    }));

    // PD-57: the viewer's blocks hide their authors' messages (placeholder only);
    // a hidden message's media are never signed.
    const hidden = await this.hiddenByBlock(actor.actorId, rows);
    // Signed URLs are minted per read, scoped to messages this actor is already
    // permitted to see, and they expire.
    const signed = await this.attachments.signUrlsForMessages(rows.filter((m) => !hidden.has(m.id)).map((m) => m.id), actor.actorId);
    // ONE identity batch for the whole page, before the map. Resolving inside the
    // map would be one round trip per message -- the shape this whole change exists
    // to remove.
    await this.maskCoverHistory(rows, actor);
    const authors = await this.authorsFor(rows);
    await this.aliasReactors(rows, actor);
    // The viewer's own stars and the conversation's pins on this page: two
    // indexed lookups, then flags on each message.
    const ids = rows.map((m) => m.id);
    const [starRows, pinRows] = await Promise.all([
      this.prisma.messageStar.findMany({ where: { actorId: actor.actorId, messageId: { in: ids } }, select: { messageId: true } }),
      this.prisma.messagePin.findMany({ where: { conversationId: conv.id }, select: { messageId: true } }),
    ]);
    const starredIds = new Set(starRows.map((r) => r.messageId));
    const pinnedIds = new Set(pinRows.map((r) => r.messageId));
    const receiptView = await this.receiptViewFor(actor.actorId, rows);
    // Photos are signed for this viewer in THIS conversation: pure HMAC, no I/O.
    const messages = rows.map((m) => {
      const dto = toMessageDto(m, signed, authors, (author) => signActorAvatar(author, conv.id, actor.actorId), receiptView, actor.kind !== ActorKind.CONTACT, actor.kind === ActorKind.STAFF ? { viewerId: actor.actorId } : undefined);
      return { ...(hidden.has(m.id) ? hideForBlock(dto) : dto), starred: starredIds.has(m.id), pinned: pinnedIds.has(m.id) };
    });
    const shielded = this.shield ? await this.shield.decorate(messages, rows, actor) : messages;
    const nextBefore =
      !ascending && rows.length === limit ? (rows[rows.length - 1].seq?.toString() ?? null) : null;

    return { messages: shielded, nextBefore };
  }

  /**
   * The single place that decides which messages an actor may see.
   *
   * - contacts and teachers never see INTERNAL notes
   * - nobody sees another user's "deleted for me" messages
   * - a PENDING message is visible only to its author and to family-facing
   *   staff; it is never visible to the rest of the group
   * - a REJECTED message is visible only to its author
   */
  private visibilityFilter(
    actor: Actor,
    conversationId: string | { in: string[] },
    cursor: ListCursor = {},
  ): Prisma.MessageWhereInput {
    const where: Prisma.MessageWhereInput = { conversationId };

    // Already validated by parseListCursor: at most one of the two is set.
    if (cursor.before !== undefined) where.seq = { lt: cursor.before };
    if (cursor.after !== undefined) where.seq = { gt: cursor.after };

    if (!this.authz.canReadInternal(actor)) {
      where.visibility = Visibility.CUSTOMER;
      // A supervisor cover is never told to a family (owner, 2026-12-09). New lines are posted internal; this also hides
      // the ones an earlier release posted as customer-visible, which a message that cannot be rewritten still is.
      where.NOT = { type: MessageType.SYSTEM, body: { startsWith: COVER_LINE_PREFIX } };
    }

    where.hiddenFor = { none: { actorId: actor.actorId } };

    where.OR = this.authz.canReadInternal(actor)
      ? [
          { moderation: Moderation.PUBLISHED },
          { moderation: Moderation.PENDING },
          // PD-80: what management rejected stays in the thread for them (the sender sees it as their own).
          { moderation: Moderation.REJECTED, shieldHoldId: { not: null } },
          { authorId: actor.actorId },
        ]
      : [{ moderation: Moderation.PUBLISHED }, { authorId: actor.actorId }];

    return where;
  }

  /**
   * The newest message THIS viewer may see in each conversation, for a chat
   * list row. THE CALLER AUTHORIZES THE IDS (the list route passes exactly what
   * listForActor returned); the per-message rule is `visibilityFilter`, the one
   * the message page uses, so a preview can never show a parent an internal
   * note, someone else's held message, or what they deleted for themselves.
   *
   * One indexed lookup per conversation (conversation_id, seq), run together;
   * the list is capped at 200 rows.
   */
  async lastVisibleMessages(conversationIds: readonly string[], actor: Actor): Promise<Map<string, Message & { card: { kind: string } | null }>> {
    const out = new Map<string, Message & { card: { kind: string } | null }>();
    // Group package lock: a parent's list row of an ended package previews nothing.
    const locked = await this.authz.hiddenHistoryOf(actor, conversationIds);
    const found = await Promise.all(
      conversationIds.filter((id) => !locked.has(id)).map((id) =>
        this.prisma.message.findFirst({
          where: this.visibilityFilter(actor, id),
          orderBy: { seq: 'desc' },
          // RQA-F4: a card's kind, so a list row can name it ("Lesson report").
          include: { card: { select: { kind: true } } },
        }),
      ),
    );
    // PD-57: a list row never previews what the viewer's block hides.
    const hidden = await this.hiddenByBlock(actor.actorId, found.filter((m): m is NonNullable<typeof m> => !!m));
    await this.maskCoverHistory(found.filter((m): m is NonNullable<typeof m> => !!m), actor);
    for (const m of found) {
      if (m?.conversationId) out.set(m.conversationId, hidden.has(m.id) ? { ...m, body: null, hiddenByBlock: true } as typeof m : m);
    }
    return out;
  }

  /**
   * PD-57 (closure plan §5): which of these messages the viewer's blocks hide --
   * a blocked author's text, image, video, voice or file message. Never a
   * system or card message (D-6 exception 2). One cached read per request.
   */
  private async hiddenByBlock(viewerId: string, rows: ReadonlyArray<Pick<Message, 'id' | 'authorId' | 'type'>>): Promise<Set<string>> {
    const out = new Set<string>();
    if (rows.length === 0) return out;
    const blocked = await blockedBy(this.prisma, viewerId);
    if (blocked.size === 0) return out;
    for (const m of rows) if (m.authorId && blocked.has(m.authorId) && hideableByBlock(m.type)) out.add(m.id);
    return out;
  }

  // -------------------------------------------------------------------
  // Receipts
  // -------------------------------------------------------------------

  /**
   * Monotonic receipt transition. A replayed DELIVERED after a reconnect can
   * never downgrade a READ, which is what makes offline replay safe.
   */
  async markState(messageIds: string[], actorId: string, state: string): Promise<number> {
    if (messageIds.length === 0) return 0;
    const target = RECEIPT_RANK[state];
    const lower = Object.keys(RECEIPT_RANK).filter((s) => RECEIPT_RANK[s] < target);
    const now = new Date();

    const result = await this.prisma.messageReceipt.updateMany({
      where: { messageId: { in: messageIds }, actorId, state: { in: lower } },
      data: {
        state,
        ...(state === ReceiptState.DELIVERED ? { deliveredAt: now } : {}),
        ...(state === ReceiptState.READ ? { readAt: now, deliveredAt: now } : {}),
      },
    });
    return result.count;
  }

  /** Advance the read cursor; used for unread reconciliation after reconnect. */
  async markReadUpTo(conversationId: string, actorId: string, seq: string): Promise<void> {
    await this.advanceCursor('read', conversationId, actorId, seq);
  }

  /**
   * Shift handover (owner, 2026-12-21): the primary supervisor and the substitute holding her chat share one read
   * position. Moves the other side (and, for a reply, the sender too) to "read up to seq", in the caller's transaction,
   * and tells the devices that moved. No-op for anyone who is not part of a live handover of this chat.
   */
  private async shareHandoverRead(tx: Prisma.TransactionClient, conversationId: string, actorId: string, seq: bigint, includeSelf: boolean): Promise<void> {
    const partners = await sharedReadPartners(tx, conversationId, actorId);
    if (partners.length === 0) return;
    const moved = await readStaffUpTo(tx, conversationId, includeSelf ? [actorId, ...partners] : partners, seq);
    for (const id of moved) {
      await this.outbox.enqueue(tx, CommEvent.CONVERSATION_READ, { conversationId, actorId: id, lastReadSeq: seq.toString() });
    }
  }

  /**
   * PD-91 "Mark as unread" / "Mark as read" -- personal to `actorId`, and open to everyone who may read the chat (the same
   * gate as reading it: a person who cannot see the chat cannot mark it). It touches NO receipt, so the sender's ticks never
   * move, and it sends no push. `unread: true` sets the mark; `unread: false` takes it off AND reads the chat to its newest
   * message (the same read as opening it). The person's other devices are told on their own actor room.
   */
  async setMarkedUnread(conversationId: string, actorId: string, unread: boolean): Promise<void> {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    if (!unread) {
      // A full read: clears the mark, moves the cursor and the receipts, tells the devices (conversation.read).
      await this.advanceCursor('read', conversationId, actorId, conv.lastSeq.toString());
      // A read that moved nothing still clears a bare mark (the cursor row is updated either way); tell the devices.
      await this.prisma.$transaction(async (tx) => {
        await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UNREAD_MARKED, { conversationId: conv.id, actorId: actor.actorId, marked: false });
      });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.conversationParticipantState.upsert({
        where: { conversationId_actorId: { conversationId: conv.id, actorId: actor.actorId } },
        create: { conversationId: conv.id, actorId: actor.actorId, markedUnreadAt: new Date() },
        update: { markedUnreadAt: new Date() },
      });
      await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UNREAD_MARKED, { conversationId: conv.id, actorId: actor.actorId, marked: true });
    });
  }

  /** PD-37: this person's devices have the conversation up to `seq` (grey ✓✓ for its authors). */
  async markDeliveredUpTo(conversationId: string, actorId: string, seq: string): Promise<void> {
    await this.advanceCursor('delivered', conversationId, actorId, seq);
  }

  /**
   * PD-37: move one person's read or delivery cursor FORWARD, and their
   * receipts with it, in one transaction.
   *
   * - Forward only. A late or replayed "read up to 3" after "read up to 9"
   *   changes nothing: the cursor is GREATEST(old, new), and receipts only
   *   ever rise (sent < delivered < read).
   * - Clamped to the conversation's last seq, so a client cannot pre-read
   *   messages that do not exist yet.
   * - ONE set-based statement moves the receipts, instead of loading every
   *   message id of the conversation (which grew with its history).
   * - A read implies delivered: the delivery cursor follows the read one.
   * - When the cursor moved AND the person is a countable reader (seated:
   *   live, not silent, not observer), a `receipts.advanced` outbox row in the
   *   same transaction asks the worker to tell the authors. Someone reading
   *   through PD-8 standing has no receipts, and announces nothing.
   *
   * Never depends on the realtime publisher: the worker does the telling
   * (the provider cycle PD-34 found).
   */
  private async advanceCursor(
    kind: 'delivered' | 'read',
    conversationId: string,
    actorId: string,
    seq: string,
  ): Promise<void> {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    let requested: bigint;
    try {
      requested = BigInt(seq);
    } catch {
      throw new CommError(CommErrorCode.VALIDATION, 'upToSeq must be a whole number', 400);
    }
    if (requested < 0n) throw new CommError(CommErrorCode.VALIDATION, 'upToSeq must not be negative', 400);
    const target = requested < conv.lastSeq ? requested : conv.lastSeq;
    // Who the authors are told about: a seated countable reader, or staff who
    // may write here by standing (no seat: their receipt rows are made below).
    // Always announced -- the old realtime.receipts_announce switch is gone --
    // and in a direct teacher<->parent chat too (PD-7's silence is lifted).
    const seatedReader = membership !== null && isCountableReader(membership);
    const standingReader =
      !seatedReader &&
      membership === null &&
      actor.kind === ActorKind.STAFF &&
      (await this.conversations.mayWriteHere(actor, conv, membership));
    const announces = seatedReader || standingReader;

    await this.prisma.$transaction(async (tx) => {
      // The row is the lock: two devices of one person serialize here.
      await tx.conversationParticipantState.upsert({
        where: { conversationId_actorId: { conversationId: conv.id, actorId: actor.actorId } },
        create: { conversationId: conv.id, actorId: actor.actorId },
        update: {},
      });
      const [before] = await tx.$queryRaw<Array<{ read: bigint; delivered: bigint }>>`
        SELECT last_read_seq AS read, last_delivered_seq AS delivered
          FROM chat.conversation_participant_state
         WHERE conversation_id = ${conv.id}::uuid AND actor_id = ${actor.actorId}::uuid
           FOR UPDATE`;
      const from = kind === 'read' ? before.read : before.delivered;

      // A standing reader has no receipt rows yet: write them for the latest
      // messages others sent (bounded, idempotent), in the state reached, so
      // the author's ticks can move. Never for an unapproved or retracted one.
      let created = 0;
      if (standingReader) {
        created = await tx.$executeRaw`
          INSERT INTO chat.message_receipt (message_id, actor_id, state, sent_at, delivered_at, read_at)
          SELECT m.id, ${actor.actorId}::uuid, ${kind}, now(), now(), ${kind === 'read' ? Prisma.sql`now()` : Prisma.sql`NULL::timestamptz`}
            FROM chat.message m
           WHERE m.conversation_id = ${conv.id}::uuid
             AND m.seq <= ${target} AND m.seq > ${target - STANDING_RECEIPT_WINDOW}
             AND m.author_id IS NOT NULL AND m.author_id <> ${actor.actorId}::uuid
             AND m.deleted_for_all = false AND m.moderation = 'published'
          ON CONFLICT (message_id, actor_id) DO NOTHING`;
      }

      if (kind === 'read') {
        await tx.$executeRaw`
          UPDATE chat.message_receipt r
             SET state = 'read', read_at = now(), delivered_at = coalesce(r.delivered_at, now())
            FROM chat.message m
           WHERE r.message_id = m.id AND r.actor_id = ${actor.actorId}::uuid
             AND m.conversation_id = ${conv.id}::uuid AND m.seq <= ${target}
             AND r.state <> 'read'`;
        await tx.$executeRaw`
          UPDATE chat.conversation_participant_state
             SET last_read_at = CASE WHEN ${target} > last_read_seq THEN now() ELSE last_read_at END,
                 last_read_seq = GREATEST(last_read_seq, ${target}),
                 last_delivered_seq = GREATEST(last_delivered_seq, ${target}),
                 -- PD-91: opening the chat clears this person's own "marked unread" (nobody else's).
                 marked_unread_at = NULL
           WHERE conversation_id = ${conv.id}::uuid AND actor_id = ${actor.actorId}::uuid`;
      } else {
        await tx.$executeRaw`
          UPDATE chat.message_receipt r
             SET state = 'delivered', delivered_at = now()
            FROM chat.message m
           WHERE r.message_id = m.id AND r.actor_id = ${actor.actorId}::uuid
             AND m.conversation_id = ${conv.id}::uuid AND m.seq <= ${target}
             AND r.state = 'sent'`;
        await tx.$executeRaw`
          UPDATE chat.conversation_participant_state
             SET last_delivered_seq = GREATEST(last_delivered_seq, ${target})
           WHERE conversation_id = ${conv.id}::uuid AND actor_id = ${actor.actorId}::uuid`;
      }

      // PD-34: a read is an event too -- the worker withdraws the push still
      // waiting for this chat, reads its Notification Center entry and tells
      // the reader's OTHER devices (conversation.read, their own room only).
      // On every read, as PD-34 wrote it, carrying where the cursor now is.
      if (kind === 'read') {
        await this.outbox.enqueue(tx, CommEvent.CONVERSATION_READ, {
          conversationId: conv.id,
          actorId: actor.actorId,
          lastReadSeq: (target > from ? target : from).toString(),
        });
      }

      // Shift handover: the primary and the substitute holding her chat are one reader. Their positions follow this read.
      if (kind === 'read' && actor.kind === ActorKind.STAFF) {
        await this.shareHandoverRead(tx, conv.id, actor.actorId, target, false);
      }

      // A standing reader's first rows can cover messages BEHIND an older cursor: announce that window.
      const announceFrom = created > 0 && target - STANDING_RECEIPT_WINDOW < from ? (target - STANDING_RECEIPT_WINDOW > 0n ? target - STANDING_RECEIPT_WINDOW : 0n) : from;
      if (announces && (target > from || created > 0)) {
        await this.outbox.enqueue(tx, CommEvent.RECEIPTS_ADVANCED, {
          conversationId: conv.id,
          actorId: actor.actorId,
          kind,
          fromSeq: announceFrom.toString(),
          toSeq: target.toString(),
        });
      }
    });
  }

  /**
   * PD-37: "Message info" -- who read a message, who has it, who does not yet.
   *
   * The per-recipient detail the message page used to hand every reader now
   * lives here, behind two gates: the reader must be able to read the message
   * (the same check as every message route), AND be its author or staff. A
   * parent sees who read THEIR message; never who read the teacher's.
   *
   * Countable readers only (`isCountableReader`): a silent or observer member
   * is never listed, and someone reading through PD-8 standing without a seat
   * has no receipt to list. A member who has left is not listed either.
   */
  async info(conversationId: string, messageId: string, actorId: string): Promise<MessageInfoDto> {
    const { actor, message, conv } = await this.loadForActor(messageId, actorId);
    const absent = () => new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    // A message deleted for everyone keeps its receipts for the audit trail;
    // nobody is shown them. One the viewer deleted for themselves is gone for them.
    if (message.conversationId !== conversationId || message.deletedForAll) throw absent();
    const hiddenForViewer = await this.prisma.messageHiddenFor.findUnique({
      where: { messageId_actorId: { messageId, actorId: actor.actorId } },
    });
    if (hiddenForViewer) throw absent();

    const isAuthor = message.authorId === actor.actorId;
    if (!isAuthor && actor.kind !== ActorKind.STAFF) {
      throw new CommError(
        CommErrorCode.NOT_MESSAGE_AUTHOR,
        'only the author of a message, or staff, can see who read it',
        403,
      );
    }

    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
    });
    const countable = members.filter((m) => isCountableReader(m) && m.actorId !== message.authorId);
    // Chat basics: staff who read without a seat and left a receipt row are readers too.
    const seatedAll = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id },
      select: { conversationId: true, actorId: true },
    });
    const allReceipts = await this.prisma.messageReceipt.findMany({ where: { messageId } });
    const standing = await standingStaffByConversation(
      this.prisma,
      new Map([[conv.id, new Set(allReceipts.map((r) => r.actorId))]]),
      seatedAll,
    );
    const standingIds = [...(standing.get(conv.id) ?? [])].filter((id) => id !== message.authorId);
    // The roster names the seated readers. Staff who read only by standing (oversight) are listed to staff,
    // never to the author who is not staff -- a family or teacher is not told who watched; they still move the ticks.
    const readers: Array<{ actorId: string; actorKind: string }> = [
      ...countable.map((m) => ({ actorId: m.actorId, actorKind: m.actorKind })),
      ...(actor.kind === ActorKind.STAFF ? standingIds.map((actorId) => ({ actorId, actorKind: ActorKind.STAFF as string })) : []),
    ];
    const receipts = allReceipts.filter((r) => countable.some((x) => x.actorId === r.actorId) || standingIds.includes(r.actorId));
    const listedIds = new Set(readers.map((x) => x.actorId));
    const byActor = new Map(receipts.filter((r) => listedIds.has(r.actorId)).map((r) => [r.actorId, r]));
    const people = await this.identity.resolveActors(
      readers.filter((m) => byActor.has(m.actorId)),
    );

    const readBy: MessageInfoEntryDto[] = [];
    const deliveredTo: MessageInfoEntryDto[] = [];
    const pending: MessageInfoEntryDto[] = [];
    for (const m of readers) {
      // A member who joined after the message was sent has no receipt for it:
      // it was never addressed to them, so they are not "pending" either.
      const r = byActor.get(m.actorId);
      if (!r) continue;
      const person = people.get(actorRefKey({ actorId: m.actorId, actorKind: m.actorKind }));
      const entry = (at: Date | null): MessageInfoEntryDto => ({
        actorId: m.actorId,
        actorKind: m.actorKind,
        displayName: person?.displayName ?? null,
        avatarUrl: person ? signActorAvatar(person, conv.id, actor.actorId) : null,
        at: at?.toISOString() ?? null,
      });
      if (r.state === ReceiptState.READ) readBy.push(entry(r.readAt));
      else if (r.state === ReceiptState.DELIVERED) deliveredTo.push(entry(r.deliveredAt));
      else pending.push(entry(null));
    }
    const byTime = (a: MessageInfoEntryDto, b: MessageInfoEntryDto) => (a.at ?? '').localeCompare(b.at ?? '');
    readBy.sort(byTime);
    deliveredTo.sort(byTime);

    // The aggregate over the same readers, whoever is asking.
    const status = messageStatus(
      { ...message, receipts },
      {
        viewerId: message.authorId ?? '',
        countableIn: () => new Set(countable.map((m) => m.actorId)),
        staffIn: () => new Set(countable.filter((m) => m.actorKind === ActorKind.STAFF).map((m) => m.actorId)),
        standingStaffIn: () => new Set(standingIds),
      },
    ) ?? ReceiptState.SENT;
    return { messageId, status, readBy, deliveredTo, pending };
  }

  /**
   * What counts as unread, in one place.
   *
   * Built on the receipt table, which is the existing read-state architecture
   * and already encodes most of the visibility rules by construction: a
   * recipient row is written only for live members other than the author, and
   * never for a message held for approval. So an actor's own messages, pending
   * messages and (for a contact) internal notes have no receipt and cannot be
   * counted.
   *
   * Two things receipts do NOT encode, and this adds:
   *
   * * **Hidden for me.** `message_hidden_for` is written by delete-for-me and
   *   leaves the receipt untouched. Without this clause a parent who deleted an
   *   unread message kept it in their badge forever, with no way to clear it --
   *   the message is not in their conversation to be read.
   * * **Retracted for everyone.** A message deleted for all is served with no
   *   body and no attachments; counting it asks the parent to go and read
   *   nothing.
   *
   * The same predicate serves the single-conversation endpoint and the batch
   * below, so the number on the chat list and the number from
   * `GET /conversations/:id/messages/unread` cannot disagree.
   */
  private async unreadWhere(actorId: string): Promise<Prisma.MessageWhereInput> {
    // A family is never shown a cover line, so an earlier release's (customer-visible, unrewritable) one never raises a badge.
    const family = await this.prisma.contact.findUnique({ where: { id: actorId }, select: { id: true } });
    return {
      ...(family ? { NOT: { type: MessageType.SYSTEM, body: { startsWith: COVER_LINE_PREFIX } } } : {}),
      // PD-57: what the viewer's block hides is never counted -- a badge is a signal of contact.
      ...notHiddenByBlock(await blockedBy(this.prisma, actorId)),
      deletedForAll: false,
      hiddenFor: { none: { actorId } },
      // A standing reader's receipt rows (staff who read without a seat) feed the author's ticks, never a badge.
      conversation: { members: { some: { actorId, leftAt: null } } },
      receipts: {
        some: {
          actorId,
          state: { in: [ReceiptState.SENT, ReceiptState.DELIVERED] },
        },
      },
    };
  }

  async unreadCount(conversationId: string, actorId: string): Promise<number> {
    const held = await this.heldUnread([conversationId], actorId);
    if (held.has(conversationId)) return held.get(conversationId)!;
    return this.prisma.message.count({
      where: { conversationId, ...(await this.unreadWhere(actorId)) },
    });
  }

  /**
   * Unread for chats UNDER A LIVE HANDOVER or held by a STANDING BACKUP that this staff viewer reads without being a member: the
   * substitute or backup who holds them, and the operations manager (and the super admin) who oversee them. None of them has receipt rows (and none gets
   * any: receipts feed authors' ticks), so the count comes from their own read position instead: messages other people
   * wrote after the handover began and after what the viewer has read (conversation_participant_state.last_read_seq, which
   * reading already advances for any reader). History before the handover is never unread. Only conversation messages count:
   * not internal notes, not system lines, not what the viewer's blocks hide (staff never block, so that set is empty today).
   * Members, and every chat not under a live handover, keep the receipt-based count and are untouched.
   * The oversight roles are limited to the chats the caller has already authorised for them (the list / the open chat).
   */
  private async heldUnread(conversationIds: readonly string[], actorId: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (conversationIds.length === 0) return out;
    const me = await this.prisma.staff.findUnique({ where: { id: actorId }, select: { role: true } });
    if (!me || !['admin', 'coverage', 'manager', 'super_admin'].includes(me.role)) return out;
    const primaries = await holdingSupervisors(this.prisma, conversationIds);
    if (primaries.size === 0) return out;
    const convIds = [...primaries.keys()];
    const primaryIds = convIds.map((c) => primaries.get(c)!);
    const blocked = [...(await blockedBy(this.prisma, actorId))];
    const hideable = [...BLOCK_HIDEABLE_MESSAGE_TYPES];
    const oversight = me.role === 'manager' || me.role === 'super_admin';
    const rows = await this.prisma.$queryRaw<Array<{ conversation_id: string; n: number }>>`
      WITH pairs AS (
        SELECT * FROM unnest(${convIds}::uuid[], ${primaryIds}::uuid[]) AS p(conversation_id, primary_id)
      ), since AS (
        -- shares: this viewer holds the chat (handover substitute or standing backup) and so shares the primary's read state;
        -- the oversight roles only look in and keep their own position.
        SELECT x.conversation_id, min(x.since) AS since, bool_or(x.shares) AS shares, bool_or(x.holds) AS holds
          FROM (
            SELECT p.conversation_id, h.created_at AS since,
                   (h.substitute_staff_id = ${actorId}::uuid
                    AND chat.handover_primary(${actorId}::uuid, p.conversation_id, now()) = h.primary_staff_id) AS shares,
                   (h.substitute_staff_id = ${actorId}::uuid
                    AND chat.handover_primary(${actorId}::uuid, p.conversation_id, now()) = h.primary_staff_id) AS holds
              FROM pairs p
              JOIN chat.shift_handover h ON h.primary_staff_id = p.primary_id AND h.ended_at IS NULL
             WHERE (h.substitute_staff_id = ${actorId}::uuid
                    AND chat.handover_primary(${actorId}::uuid, p.conversation_id, now()) = h.primary_staff_id)
                OR ${oversight}
            UNION ALL
            -- PD-91: a standing backup keeps her OWN read position (shares = false): her opening a chat never clears the
            -- primary's unread, and the primary's never clears hers. The primary's own messages still do not count for her.
            SELECT p.conversation_id, b.created_at AS since, false AS shares, true AS holds
              FROM pairs p
              JOIN chat.supervisor_backup b ON b.primary_id = p.primary_id AND b.backup_id = ${actorId}::uuid AND b.ended_at IS NULL
             WHERE chat.backup_is_active(p.primary_id, ${actorId}::uuid, now())
          ) x
         GROUP BY x.conversation_id
      )
      SELECT s.conversation_id::text AS conversation_id, count(m.id)::int AS n
        FROM since s
        JOIN pairs pp ON pp.conversation_id = s.conversation_id
        LEFT JOIN chat.conversation_participant_state ps ON ps.conversation_id = s.conversation_id AND ps.actor_id = ${actorId}::uuid
        LEFT JOIN chat.conversation_participant_state pps ON pps.conversation_id = s.conversation_id AND pps.actor_id = pp.primary_id
        LEFT JOIN chat.message m ON m.conversation_id = s.conversation_id
                                AND m.created_at > s.since
                                AND m.seq > greatest(coalesce(ps.last_read_seq, 0), CASE WHEN s.shares THEN coalesce(pps.last_read_seq, 0) ELSE 0 END)
                                AND m.author_id IS DISTINCT FROM ${actorId}::uuid
                                AND NOT (s.holds AND m.author_id IS NOT DISTINCT FROM pp.primary_id)
                                AND m.deleted_for_all = false
                                AND m.visibility = 'customer'
                                AND m.type <> 'system'
                                AND NOT (m.author_id = ANY(${blocked}::uuid[]) AND m.type = ANY(${hideable}::text[]))
                                AND NOT EXISTS (SELECT 1 FROM chat.message_hidden_for x WHERE x.message_id = m.id AND x.actor_id = ${actorId}::uuid)
       WHERE NOT EXISTS (SELECT 1 FROM chat.conversation_member cm
                          WHERE cm.conversation_id = s.conversation_id AND cm.actor_id = ${actorId}::uuid AND cm.left_at IS NULL)
       GROUP BY s.conversation_id`;
    for (const r of rows) out.set(r.conversation_id, r.n);
    return out;
  }

  /**
   * Unread counts for many conversations at once.
   *
   * **One query, whatever the list length.** The chat list is the only caller
   * and it renders every conversation an actor has; asking per row would be a
   * hundred round trips on the mobile connection this audience is on, which is
   * precisely why the count was left off the DTO in the first place (mobile
   * gap O1).
   *
   * The caller passes ids it has ALREADY authorized -- this method is not an
   * authorization boundary and must never be handed a raw id from a request.
   * Even so it is scoped to the actor's own receipts, so it can only ever count
   * messages that were addressed to them.
   *
   * Conversations with nothing unread are absent from the map rather than
   * present as zero; the caller defaults them.
   */
  async unreadCountsFor(
    conversationIds: string[],
    actorId: string,
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (conversationIds.length === 0) return counts;

    const rows = await this.prisma.message.groupBy({
      by: ['conversationId'],
      where: {
        conversationId: { in: conversationIds },
        ...(await this.unreadWhere(actorId)),
      },
      _count: { _all: true },
    });

    for (const row of rows) {
      if (row.conversationId) counts.set(row.conversationId, row._count._all);
    }
    // A substitute's held chats: counted from her own read position (see heldUnread).
    for (const [id, n] of await this.heldUnread(conversationIds, actorId)) {
      if (n > 0) counts.set(id, n);
      else counts.delete(id);
    }
    return counts;
  }

  // -------------------------------------------------------------------
  // Reactions
  // -------------------------------------------------------------------

  /**
   * The id a PARENT is shown for a reaction or a pin: the supervisor a covering colleague stood in for AT THAT MOMENT
   * (handover or cover, ended or not -- history keeps its mask), else the actor. Always the one resolver; only staff are
   * ever asked about (a parent or a teacher never stands in for anyone).
   */
  private async aliasStaffAt(conversationId: string, actorId: string, at: Date, staff: ReadonlySet<string>): Promise<string> {
    if (!staff.has(actorId)) return actorId;
    return (await displayedAsPrimary(this.prisma, conversationId, [actorId], at)).get(actorId) ?? actorId;
  }

  /** Which of these actor ids are staff (one query): the only ones a mask can apply to. */
  private async staffAmong(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  /** Mutates the given rows' reactions in place (they are this request's own copies). Staff viewers see the truth. */
  private async aliasReactors(rows: ReadonlyArray<MessageWithRelations>, viewer: Actor): Promise<void> {
    if (viewer.kind === ActorKind.CONTACT) await this.maskReactors(rows); // only the parent is masked: staff and the teacher see who reacted
    await this.nameReactors(rows);
  }

  /** Owner, 2026-12-22: it must be clear WHO reacted. Each reaction carries the name of its (already masked) actor. One query per kind. */
  private async nameReactors(rows: ReadonlyArray<MessageWithRelations>): Promise<void> {
    const ids = [...new Set(rows.flatMap((m) => (m.reactions ?? []).map((r) => r.actorId)))];
    if (ids.length === 0) return;
    const [staff, contacts, teachers] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
      this.prisma.contact.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
      this.prisma.teacher.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    ]);
    const names = new Map([...teachers, ...contacts, ...staff].map((x) => [x.id, x.name]));
    for (const m of rows) {
      if (!m.reactions?.length) continue;
      m.reactions = m.reactions.map((r) => (names.has(r.actorId) ? { ...r, actorName: names.get(r.actorId)! } : r)) as typeof m.reactions;
    }
  }

  private async maskReactors(rows: ReadonlyArray<MessageWithRelations>): Promise<void> {
    const withReactions = rows.filter((m) => m.conversationId && (m.reactions?.length ?? 0) > 0);
    if (withReactions.length === 0) return;
    const staff = await this.staffAmong(withReactions.flatMap((m) => (m.reactions ?? []).map((r) => r.actorId)));
    if (staff.size === 0) return;
    for (const m of withReactions) {
      const reactions = [];
      for (const r of m.reactions ?? []) reactions.push({ ...r, actorId: await this.aliasStaffAt(m.conversationId as string, r.actorId, r.createdAt, staff) });
      // The supervisor and a covering colleague are ONE person to a family: never two reactions by the same face.
      m.reactions = reactions.filter((r, i, all) => all.findIndex((o) => o.actorId === r.actorId && o.emoji === r.emoji) === i);
    }
  }

  /**
   * Messages a covering colleague wrote BEFORE cover messages were stamped carry no display author, and the column cannot be
   * rewritten (nothing in production is ever backfilled). A family's read applies the mask instead: for a message written
   * in coverage mode with no display author, the resolver is asked who she stood in for at the message's own time.
   * Messages stamped since are untouched.
   */
  private async maskCoverHistory(rows: ReadonlyArray<Message>, viewer: Actor): Promise<void> {
    if (viewer.kind !== ActorKind.CONTACT) return;
    for (const m of rows) {
      if (m.authorType !== 'staff' || !m.authorId || m.displayAuthorId || m.onBehalfMode !== 'coverage' || !m.conversationId) continue;
      const primary = (await displayedAsPrimary(this.prisma, m.conversationId, [m.authorId], m.createdAt)).get(m.authorId);
      if (primary) (m as { displayAuthorId: string | null }).displayAuthorId = primary;
    }
  }

  /** The id other members see for this actor in this conversation right now (a live substitute: the covered supervisor). */
  private async aliasNow(actor: Actor, conversationId: string): Promise<string> {
    if (actor.kind !== ActorKind.STAFF) return actor.actorId;
    const rows = await this.prisma.$queryRaw<Array<{ id: string | null }>>`
      SELECT chat.active_substitution(${actor.actorId}::uuid, ${conversationId}::uuid, now()) AS id`;
    if (rows[0]?.id) return rows[0].id;
    return (await displayedAsPrimary(this.prisma, conversationId, [actor.actorId])).get(actor.actorId) ?? actor.actorId;
  }

  async react(messageId: string, actorId: string, emoji: string): Promise<void> {
    const { actor, message } = await this.loadForActor(messageId, actorId);
    // PD-7: a reaction is a signal from one side to the other; a direct
    // teacher<->parent conversation accepts none. (Removing one's own earlier
    // reaction, `unreact`, stays allowed: it sends nothing new.)
    if (await this.conversations.isDirectTeacherParent(message.conversationId!)) {
      throw new CommError(
        CommErrorCode.BR1_TEACHER_PARENT_DIRECT,
        'BR-1: a teacher and a parent communicate only inside the Student Group, never directly',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor); // RT-032
      await tx.messageReaction.upsert({
        where: { messageId_actorId: { messageId, actorId: actor.actorId } },
        create: { messageId, actorId: actor.actorId, emoji },
        update: { emoji },
      });
      await this.outbox.enqueue(tx, CommEvent.REACTION_ADDED, {
        conversationId: message.conversationId!,
        messageId,
        actorId: await this.aliasNow(actor, message.conversationId!),
        emoji,
      });
    });
  }

  async unreact(messageId: string, actorId: string): Promise<void> {
    const { actor, message } = await this.loadForActor(messageId, actorId);
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.messageReaction.findUnique({
        where: { messageId_actorId: { messageId, actorId: actor.actorId } },
      });
      if (!existing) return;
      await tx.messageReaction.delete({
        where: { messageId_actorId: { messageId, actorId: actor.actorId } },
      });
      await this.outbox.enqueue(tx, CommEvent.REACTION_REMOVED, {
        conversationId: message.conversationId!,
        messageId,
        actorId: await this.aliasNow(actor, message.conversationId!),
        emoji: existing.emoji,
      });
    });
  }

  // -------------------------------------------------------------------
  // Star (private) and pin (shared, at most three)
  // -------------------------------------------------------------------

  /** At most this many pins per conversation; a new one replaces the oldest (owner decision). */
  static readonly MAX_PINS = 3;

  /**
   * Whether this actor may WRITE in the conversation now: exactly the decision a
   * send takes (staff scope, BR-1, archived, silent members, internal notes).
   * "Anyone who can write may pin" (owner decision 2026-10-19) is this check.
   */
  private async mayWrite(actor: Actor, conv: Conversation, visibility: string) {
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const family = conv.familyId
      ? await this.prisma.family.findUnique({ where: { id: conv.familyId }, select: { ownerId: true } })
      : null;
    const members = await this.prisma.conversationMember.findMany({
      where: { conversationId: conv.id, leftAt: null },
      select: { actorKind: true },
    });
    return this.authz.canSend(
      actor,
      conv,
      membership,
      { visibility },
      new Date(),
      family?.ownerId ?? null,
      members.map((m) => m.actorKind),
      await this.conversations.liveMembersOf(conv.id),
    );
  }

  /**
   * PD-79: would a send by this actor, here, be allowed right now? The same decision `send` takes before it writes
   * (tenant, then membership, BR-1, archived, silence). ADVISORY: "send later" asks it to refuse early; the send at
   * its time decides again from scratch.
   */
  async mayPostNow(actorId: string, conversationId: string, visibility: string = Visibility.CUSTOMER) {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const tenant = this.authz.canActInOrganization(actor, conv.organizationId);
    if (!tenant.allowed) return tenant;
    return this.mayWrite(actor, conv, visibility);
  }

  /** A private bookmark on a message the actor can read. Idempotent. */
  async star(messageId: string, actorId: string): Promise<void> {
    const { actor, message } = await this.loadForActor(messageId, actorId);
    if (message.deletedForAll) throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    await this.prisma.messageStar.upsert({
      where: { messageId_actorId: { messageId, actorId: actor.actorId } },
      create: { messageId, actorId: actor.actorId },
      update: {},
    });
  }

  async unstar(messageId: string, actorId: string): Promise<void> {
    const actor = await this.conversations.requireActor(actorId);
    if (!isUuid(messageId)) throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    // Removing one's own bookmark needs no read check: it reveals and changes nothing else.
    await this.prisma.messageStar.deleteMany({ where: { messageId, actorId: actor.actorId } });
  }

  /**
   * Pin a published message for everyone in its conversation. Anyone who may
   * write there may pin; a fourth pin replaces the oldest, in one transaction
   * under a lock on the conversation, so two pins at once cannot exceed three.
   */
  async pin(messageId: string, actorId: string): Promise<void> {
    const { actor, message, conv } = await this.loadForActor(messageId, actorId);
    if (message.deletedForAll || message.moderation !== Moderation.PUBLISHED || message.type === MessageType.SYSTEM) {
      throw new CommError(CommErrorCode.VALIDATION, 'only a published message can be pinned', 400);
    }
    const decision = await this.mayWrite(actor, conv, message.visibility);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor); // RT-032
      await tx.$queryRaw`select id from chat.conversation where id = ${conv.id}::uuid for update`;
      const pins = await tx.messagePin.findMany({
        where: { conversationId: conv.id },
        orderBy: { pinnedAt: 'asc' },
      });
      if (pins.some((p) => p.messageId === messageId)) return;
      const excess = pins.length - (MessageService.MAX_PINS - 1);
      if (excess > 0) {
        await tx.messagePin.deleteMany({
          where: { conversationId: conv.id, messageId: { in: pins.slice(0, excess).map((p) => p.messageId) } },
        });
      }
      await tx.messagePin.create({
        data: { conversationId: conv.id, messageId, pinnedBy: actor.actorId, pinnedByKind: actor.kind },
      });
      await this.announcePins(tx, conv, actor, 'message_pinned', messageId);
    });
  }

  /** Unpin: the same right as pinning -- anyone who may write there. */
  async unpin(messageId: string, actorId: string): Promise<void> {
    const { actor, message, conv } = await this.loadForActor(messageId, actorId);
    const decision = await this.mayWrite(actor, conv, message.visibility);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.messagePin.deleteMany({ where: { conversationId: conv.id, messageId } });
      if (removed.count > 0) await this.announcePins(tx, conv, actor, 'message_unpinned', messageId);
    });
  }

  /** Every client in the conversation re-reads it (pins are part of it); the audit log records who. */
  private async announcePins(tx: Prisma.TransactionClient, conv: Conversation, actor: Actor, type: string, messageId: string) {
    await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UPDATED, {
      conversationId: conv.id,
      familyId: conv.familyId,
      state: conversationState(conv),
      needsReply: needsReply(conv),
      lastActivityAt: conv.lastActivityAt.toISOString(),
      handlerId: await this.conversations.responsibleSupervisor(conv),
    });
    await this.audit.audit(tx, {
      actorId: actor.actorId,
      action: type === 'message_pinned' ? 'message.pinned' : 'message.unpinned',
      entity: 'conversation',
      entityId: conv.id,
      after: { messageId },
      reason: 'changed by a member who may write in the conversation',
    });
  }

  /**
   * The conversation's pins as THIS viewer may see them, oldest first: the same
   * visibility rule as the message page, so a parent never sees a pinned
   * internal note and nobody sees what they deleted for themselves.
   */
  async pins(conversationId: string, actorId: string): Promise<{ pins: Array<{ pinnedAt: string; pinnedBy: string; message: MessageDto }> }> {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    if (await this.authz.historyHiddenFrom(actor, conv.id)) return { pins: [] };

    const pins = await this.prisma.messagePin.findMany({ where: { conversationId: conv.id }, orderBy: { pinnedAt: 'asc' } });
    if (pins.length === 0) return { pins: [] };
    const rows = await this.prisma.message.findMany({
      where: { AND: [this.visibilityFilter(actor, conv.id), { id: { in: pins.map((p) => p.messageId) }, deletedForAll: false }] },
      include: MESSAGE_INCLUDE,
    });
    const dtos = await this.dtosFor(rows, conv.id, actor);
    const byId = new Map(dtos.map((d) => [d.id, d]));
    const staffPinners = actor.kind !== ActorKind.CONTACT ? new Set<string>() : await this.staffAmong(pins.map((p) => p.pinnedBy));
    const shown: Array<{ pinnedAt: string; pinnedBy: string; message: MessageDto }> = [];
    for (const p of pins) {
      if (!byId.has(p.messageId)) continue;
      shown.push({ pinnedAt: p.pinnedAt.toISOString(), pinnedBy: await this.aliasStaffAt(conv.id, p.pinnedBy, p.pinnedAt, staffPinners), message: { ...byId.get(p.messageId)!, pinned: true } });
    }
    return { pins: shown };
  }

  /**
   * The actor's starred messages, newest star first, across every conversation
   * they may STILL read -- a star does not outlive access: a message from a
   * conversation they left, or one now hidden from them, is simply not listed.
   */
  async starred(
    actorId: string,
    page: { before?: string; limit?: number } = {},
  ): Promise<{ items: Array<{ starredAt: string; conversationId: string; message: MessageDto }>; nextBefore: string | null }> {
    const actor = await this.conversations.requireActor(actorId);
    const limit = Math.min(Math.max(Number(page.limit) || 30, 1), 100);
    const before = page.before ? new Date(page.before) : null;
    const stars = await this.prisma.messageStar.findMany({
      where: { actorId: actor.actorId, ...(before && !Number.isNaN(before.getTime()) ? { starredAt: { lt: before } } : {}) },
      orderBy: { starredAt: 'desc' },
      take: limit,
    });
    if (stars.length === 0) return { items: [], nextBefore: null };
    const candidates = await this.prisma.message.findMany({
      where: { id: { in: stars.map((s) => s.messageId) }, deletedForAll: false },
      select: { id: true, conversationId: true },
    });
    const items: Array<{ starredAt: string; conversationId: string; message: MessageDto }> = [];
    const byConv = new Map<string, string[]>();
    for (const c of candidates) if (c.conversationId) byConv.set(c.conversationId, [...(byConv.get(c.conversationId) ?? []), c.id]);
    const dtos = new Map<string, MessageDto>();
    for (const [convId, ids] of byConv) {
      const conv = await this.conversations.requireConversation(convId).catch(() => null);
      if (!conv) continue;
      const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
      if (!(await this.conversations.canReadResolved(actor, conv, membership)).allowed) continue;
      if (await this.authz.historyHiddenFrom(actor, conv.id)) continue;
      const rows = await this.prisma.message.findMany({
        where: { AND: [this.visibilityFilter(actor, conv.id), { id: { in: ids } }] },
        include: MESSAGE_INCLUDE,
      });
      for (const d of await this.dtosFor(rows, conv.id, actor)) dtos.set(d.id, { ...d, starred: true });
    }
    for (const s of stars) {
      const m = dtos.get(s.messageId);
      if (m?.conversationId) items.push({ starredAt: s.starredAt.toISOString(), conversationId: m.conversationId, message: m });
    }
    return {
      items,
      nextBefore: stars.length === limit ? stars[stars.length - 1]!.starredAt.toISOString() : null,
    };
  }

  /** Message rows to DTOs for one viewer in one conversation: signed media, names, photos. */
  /**
   * PD-80: what a deciding manager sees from the task, member of the conversation or not. Read-only: the held message
   * (and any fragments hidden with it) marked with what was detected, plus the last 10 messages a family could see.
   * Nothing else of the chat is opened: no internal notes, no list, no write. Org-scoped like the decision itself.
   */
  async shieldView(actorId: string, conversationId: string, messageId: string): Promise<{ holdId: string; messages: MessageDto[] }> {
    if (!this.shield) throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    const actor = await this.conversations.requireActor(actorId);
    const { holdId, partIds } = await this.shield.holdPartsFor(actor, conversationId, messageId);
    const parts = await this.prisma.message.findMany({ where: { id: { in: partIds }, conversationId }, include: MESSAGE_INCLUDE });
    const context = await this.prisma.message.findMany({
      where: { conversationId, id: { notIn: partIds }, visibility: Visibility.CUSTOMER, moderation: Moderation.PUBLISHED, deletedForAll: false },
      orderBy: { seq: 'desc' },
      take: 10,
      include: MESSAGE_INCLUDE,
    });
    const rows = [...context, ...parts].sort((a, b) => ((a.seq ?? BigInt(0)) < (b.seq ?? BigInt(0)) ? -1 : (a.seq ?? BigInt(0)) > (b.seq ?? BigInt(0)) ? 1 : 0));
    return { holdId, messages: await this.dtosFor(rows, conversationId, actor) };
  }

  private async dtosFor(page: MessageWithRelations[], conversationId: string, actor: Actor): Promise<MessageDto[]> {
    const rows = await withOwedMakeups(this.prisma, page);
    const hidden = await this.hiddenByBlock(actor.actorId, rows);
    const signed = await this.attachments.signUrlsForMessages(rows.filter((m) => !hidden.has(m.id)).map((m) => m.id), actor.actorId);
    await this.maskCoverHistory(rows, actor);
    const authors = await this.authorsFor(rows);
    await this.aliasReactors(rows, actor);
    const receiptView = await this.receiptViewFor(actor.actorId, rows);
    const dtos = rows.map((m) => {
      const dto = toMessageDto(m, signed, authors, (author) => signActorAvatar(author, conversationId, actor.actorId), receiptView, actor.kind !== ActorKind.CONTACT, actor.kind === ActorKind.STAFF ? { viewerId: actor.actorId } : undefined);
      return hidden.has(m.id) ? hideForBlock(dto) : dto;
    });
    return this.shield ? this.shield.decorate(dtos, rows, actor) : dtos;
  }

  // -------------------------------------------------------------------
  // Search (owner decision 2026-10-20: inside a chat and across one's chats)
  // -------------------------------------------------------------------

  static readonly SEARCH_PAGE = 50;
  static readonly SEARCH_ACROSS_LIMIT = 40;
  /** Text candidates per round, before the visibility rule narrows them. */
  private static readonly SEARCH_WINDOW = 200;
  /**
   * Rounds of SEARCH_WINDOW candidates one request may read. The visibility
   * rule runs AFTER the text match, so a window can be mostly matches this
   * viewer may not see (internal notes, held messages, "deleted for me"); a
   * request keeps reading older windows until its page is full or this bound
   * is reached, rather than answering "no matches" over visible older ones.
   */
  private static readonly SEARCH_ROUNDS = 5;

  /**
   * Text search inside one conversation, newest first, paged by seq (`before`).
   * The caller must be able to read the conversation; every text candidate then
   * passes `visibilityFilter`, so a search can never surface a message the
   * message list would not show this viewer. Deleted messages, system messages
   * and cards are never matched.
   */
  async search(input: {
    actorId: string;
    conversationId: string;
    q?: unknown;
    before?: string;
    /** WhatsApp-style filter: photos and videos, files, voice notes or links. With a kind, the text may be empty. */
    kind?: unknown;
    /** An ISO instant: only messages sent at or after it / before it. */
    since?: unknown;
    until?: unknown;
  }): Promise<{ hits: MessageDto[]; nextBefore: string | null }> {
    const filter = searchFilter(input);
    const actor = await this.conversations.requireActor(input.actorId);
    const conv = await this.conversations.requireConversation(input.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    if (await this.authz.historyHiddenFrom(actor, conv.id)) return { hits: [], nextBefore: null };

    const page = MessageService.SEARCH_PAGE;
    const window = MessageService.SEARCH_WINDOW;
    let cursor = input.before && /^\d{1,18}$/.test(input.before) ? input.before : null;
    const hits: MessageWithRelations[] = [];
    let exhausted = false;

    for (let round = 0; round < MessageService.SEARCH_ROUNDS && hits.length < page; round += 1) {
      const candidates = await this.prisma.$queryRaw<Array<{ id: string; seq: bigint | null }>>`
        SELECT id, seq FROM chat.message
        WHERE conversation_id = ${conv.id}::uuid
          AND deleted_for_all = false
          AND moderation = 'published'
          AND (${cursor}::bigint IS NULL OR seq < ${cursor}::bigint)
          AND ${filter.sql}
        ORDER BY seq DESC NULLS LAST
        LIMIT ${window}`;
      if (candidates.length > 0) {
        const visible = await this.prisma.message.findMany({
          where: { AND: [this.visibilityFilter(actor, conv.id), { id: { in: candidates.map((c) => c.id) } }] },
          include: MESSAGE_INCLUDE,
          orderBy: { seq: 'desc' },
          take: page - hits.length,
        });
        // PD-57: a hidden message is never a match -- a hit would tell its words.
        const hidden = await this.hiddenByBlock(actor.actorId, visible);
        hits.push(...visible.filter((v) => !hidden.has(v.id)));
      }
      const last = candidates[candidates.length - 1]?.seq;
      if (candidates.length < window || last == null) {
        exhausted = true;
        break;
      }
      cursor = last.toString();
    }

    // A full page continues from its last hit (older visible matches may sit
    // in the same window); otherwise from the end of the windows read.
    const lastHit = hits.length >= page ? hits[hits.length - 1]?.seq : null;
    const nextBefore = lastHit != null ? lastHit.toString() : exhausted ? null : cursor;
    return { hits: await this.dtosFor(hits, conv.id, actor), nextBefore };
  }

  /**
   * "Jump to a date": the first message this viewer can see that was sent at or
   * after `since` (an ISO instant -- the client sends the start of the picked
   * local day), so the chat can scroll to that day. Null when nothing was
   * sent from then on. Same reader rule as search: the chat must be readable,
   * the per-message `visibilityFilter` applies, deleted and held messages and
   * system lines are skipped, and a message hidden by a block is never a target.
   */
  async firstFrom(input: { actorId: string; conversationId: string; since: unknown }): Promise<{ id: string; seq: string | null; createdAt: string } | null> {
    const since = searchInstant(input.since, 'since');
    if (!since) throw new CommError(CommErrorCode.VALIDATION, 'since is required', 400);
    const actor = await this.conversations.requireActor(input.actorId);
    const conv = await this.conversations.requireConversation(input.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    if (await this.authz.historyHiddenFrom(actor, conv.id)) return null;
    const rows = await this.prisma.message.findMany({
      where: {
        AND: [
          this.visibilityFilter(actor, conv.id),
          { createdAt: { gte: since }, deletedForAll: false, moderation: Moderation.PUBLISHED, type: { notIn: [MessageType.SYSTEM, MessageType.CARD] } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 20,
    });
    const hidden = await this.hiddenByBlock(actor.actorId, rows);
    const hit = rows.find((r) => !hidden.has(r.id));
    return hit ? { id: hit.id, seq: hit.seq === null ? null : hit.seq.toString(), createdAt: hit.createdAt.toISOString() } : null;
  }

  /**
   * Text search across every conversation in the caller's chat list, newest
   * first, at most SEARCH_ACROSS_LIMIT hits. `listForActor` IS the boundary --
   * exactly the chats this person's list shows (for staff, PD-8 scope; for a
   * family member or a teacher, live membership) -- and then the per-message
   * `visibilityFilter`, as in a single chat. Needs three meaningful
   * characters: a two-letter term cannot use the trigram index and would fold
   * every message of every listed chat.
   */
  async searchAll(input: {
    actorId: string;
    q?: unknown;
    kind?: unknown;
    since?: unknown;
    until?: unknown;
  }): Promise<{ hits: Array<{ conversationId: string; message: MessageDto }> }> {
    const filter = searchFilter(input, MessageService.SEARCH_ACROSS_MIN);
    const actor = await this.conversations.requireActor(input.actorId);
    const listed = (await this.conversations.listForActor(actor.actorId)).map((c) => c.id);
    const locked = await this.authz.hiddenHistoryOf(actor, listed);
    const ids = listed.filter((id) => !locked.has(id));
    if (ids.length === 0) return { hits: [] };

    const limit = MessageService.SEARCH_ACROSS_LIMIT;
    const window = MessageService.SEARCH_WINDOW;
    let cursor: { at: Date; id: string } | null = null;
    const rows: MessageWithRelations[] = [];

    for (let round = 0; round < MessageService.SEARCH_ROUNDS && rows.length < limit; round += 1) {
      const after = cursor;
      const candidates: Array<{ id: string; created_at: Date }> = await this.prisma.$queryRaw`
        SELECT id, created_at FROM chat.message
        WHERE conversation_id = ANY(${ids}::uuid[])
          AND deleted_for_all = false
          AND moderation = 'published'
          AND (${after?.at ?? null}::timestamptz IS NULL
               OR (created_at, id) < (${after?.at ?? null}::timestamptz, ${after?.id ?? null}::uuid))
          AND ${filter.sql}
        ORDER BY created_at DESC, id DESC
        LIMIT ${window}`;
      if (candidates.length > 0) {
        rows.push(
          ...(await this.prisma.message.findMany({
            where: { AND: [this.visibilityFilter(actor, { in: ids }), { id: { in: candidates.map((c) => c.id) } }] },
            include: MESSAGE_INCLUDE,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: limit - rows.length,
          })),
        );
      }
      if (candidates.length < window) break;
      const last = candidates[candidates.length - 1]!;
      cursor = { at: last.created_at, id: last.id };
    }

    // PD-57: a hidden message is never a match.
    const hiddenHits = await this.hiddenByBlock(actor.actorId, rows);
    if (hiddenHits.size > 0) rows.splice(0, rows.length, ...rows.filter((r) => !hiddenHits.has(r.id)));
    // Photos and names are signed per conversation, so map each chat's rows together.
    const byConv = new Map<string, MessageWithRelations[]>();
    for (const r of rows) if (r.conversationId) byConv.set(r.conversationId, [...(byConv.get(r.conversationId) ?? []), r]);
    const dtos = new Map<string, MessageDto>();
    for (const [convId, convRows] of byConv) for (const d of await this.dtosFor(convRows, convId, actor)) dtos.set(d.id, d);
    return {
      hits: rows.flatMap((r) => {
        const message = dtos.get(r.id);
        return message && r.conversationId ? [{ conversationId: r.conversationId, message }] : [];
      }),
    };
  }

  /** Cross-chat search needs this many meaningful characters (see searchAll). */
  static readonly SEARCH_ACROSS_MIN = 3;

  /**
   * Every message this actor may see in a conversation, oldest first, in
   * batches of stored rows with their authors' display names. For the super
   * admin's export: THE CALLER AUTHORIZES the conversation
   * (ConversationExportService); which messages appear is `visibilityFilter`,
   * the one rule. `upToSeq` freezes the set, so a count taken in one pass and
   * the archive written in the next describe the same messages. Nothing here is
   * signed: an export carries bytes, never links.
   */
  async *exportRows(
    actor: Actor,
    conversationId: string,
    upToSeq: bigint | null,
  ): AsyncGenerator<Array<{ row: MessageWithRelations; author: string | null }>> {
    const batch = 500;
    let cursor: string | undefined;
    for (;;) {
      const rows = await this.prisma.message.findMany({
        where: {
          AND: [
            this.visibilityFilter(actor, conversationId),
            upToSeq === null ? {} : { seq: { lte: upToSeq } },
          ],
        },
        include: MESSAGE_INCLUDE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: batch,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (rows.length === 0) return;
      const authors = await this.authorsFor(rows);
      yield rows.map((row) => {
        const ref = messageAuthorRef(row);
        const real = ref ? (authors.get(actorRefKey(ref))?.displayName ?? null) : null;
        // PD-61: say which rows the family saw under another name, so a forwarded archive never silently shows the wrong one.
        const shown = row.displayAuthorId ? (authors.get(actorRefKey({ actorId: row.displayAuthorId, actorKind: 'staff' } as ActorRef))?.displayName ?? null) : null;
        return { row, author: real && shown ? `${real} (shown to the family as ${shown})` : real };
      });
      cursor = rows[rows.length - 1]!.id;
      if (rows.length < batch) return;
    }
  }

  // -------------------------------------------------------------------
  // Forward (owner decisions 2026-10-19: anyone, any message they can read,
  // text and media, up to ten conversations)
  // -------------------------------------------------------------------

  static readonly MAX_FORWARD_TARGETS = 10;
  static readonly MAX_FORWARD_MESSAGES = 30;

  /**
   * Copy messages into other conversations. TWO authorizations, neither
   * implying the other (ported from the phase-7 design, 6137735):
   *
   *   SOURCE       each message passes loadForActor -- the forwarder may read it
   *                where it lives -- and must be one that may leave: published,
   *                not deleted, not a system message or a ticket's card.
   *                Without this, forwarding would be a read primitive.
   *   DESTINATION  every target is checked up front with the send decision
   *                (mayWrite), then each copy goes through send() itself, so a
   *                forward reaches nowhere a message could not and inherits
   *                BR-1, scope, silencing and approval whole.
   *
   * A forward is a NEW message authored by the forwarder, flagged `forwarded`;
   * it carries no reactions, receipts or reply target of the original. An
   * internal note stays an internal note (only staff may write one), so it can
   * never reach a family. Media are COPIED into the destination's namespace.
   */
  async forward(input: ForwardInput): Promise<{ sent: MessageDto[] }> {
    const ids = [...new Set(Array.isArray(input.messageIds) ? input.messageIds.filter((x): x is string => typeof x === 'string') : [])];
    const targets = [...new Set(Array.isArray(input.toConversationIds) ? input.toConversationIds.filter((x): x is string => typeof x === 'string') : [])];
    if (ids.length === 0 || targets.length === 0) {
      throw new CommError(CommErrorCode.VALIDATION, 'a forward needs at least one message and one destination', 400);
    }
    if (targets.length > MessageService.MAX_FORWARD_TARGETS) {
      throw new CommError(CommErrorCode.VALIDATION, `a forward may reach at most ${MessageService.MAX_FORWARD_TARGETS} conversations`, 400);
    }
    if (ids.length > MessageService.MAX_FORWARD_MESSAGES) {
      throw new CommError(CommErrorCode.VALIDATION, `at most ${MessageService.MAX_FORWARD_MESSAGES} messages can be forwarded at once`, 400);
    }
    if (!targets.every(isUuid)) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);

    // SOURCE: readable here, and allowed to leave.
    const sources: Message[] = [];
    let actor: Actor | null = null;
    for (const id of ids) {
      const loaded = await this.loadForActor(id, input.actorId);
      actor = loaded.actor;
      const m = loaded.message;
      if (m.conversationId !== input.conversationId) {
        throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
      }
      if (m.deletedForAll || m.moderation !== Moderation.PUBLISHED || m.type === MessageType.SYSTEM || m.type === MessageType.CARD) {
        throw new CommError(CommErrorCode.MESSAGE_NOT_FORWARDABLE, 'that message cannot be forwarded', 403);
      }
      // PD-57: what the forwarder's block hides is not theirs to pass on (read as absent).
      if (hideableByBlock(m.type) && (await hasBlocked(this.prisma, loaded.actor.actorId, m.authorId))) {
        throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
      }
      sources.push(m);
    }
    sources.sort((a, b) => (a.seq ?? 0n) < (b.seq ?? 0n) ? -1 : 1);
    const forwarder = actor!;

    // DESTINATION: every target may be written in, for every visibility forwarded.
    const visibilities = [...new Set(sources.map((m) => m.visibility))];
    for (const target of targets) {
      const conv = await this.conversations.requireConversation(target);
      for (const visibility of visibilities) {
        const decision = await this.mayWrite(forwarder, conv, visibility);
        if (!decision.allowed) throw new CommError(decision.code, decision.reason);
      }
    }

    const attachments = await this.prisma.messageAttachment.findMany({
      where: { messageId: { in: sources.map((m) => m.id) } },
      orderBy: { createdAt: 'asc' },
    });
    const keys = (input.clientMessageIds && typeof input.clientMessageIds === 'object' ? input.clientMessageIds : {}) as Record<string, unknown>;

    const sent: MessageDto[] = [];
    for (const target of targets) {
      for (const m of sources) {
        const copies = await this.attachments.copyForForward(
          attachments.filter((a) => a.messageId === m.id),
          target,
        );
        try {
          const key = keys[`${target}:${m.id}`];
          sent.push(
            await this.send({
              conversationId: target,
              senderId: forwarder.actorId,
              type: m.type,
              body: m.body,
              visibility: m.visibility,
              clientMessageId: typeof key === 'string' ? key : undefined,
              attachments: copies,
              forwardedFromMessageId: m.id,
              forwardedStickerId: m.stickerId ?? undefined,
            }),
          );
        } catch (error) {
          await this.attachments.discardCopies(copies.map((c) => c.objectKey));
          throw error;
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await this.audit.audit(tx, {
        actorId: forwarder.actorId,
        action: 'message.forwarded',
        entity: 'conversation',
        entityId: input.conversationId,
        after: { messages: sources.map((m) => m.id), to: targets, created: sent.map((s) => s.id) },
        reason: 'forwarded by a reader who may write in each destination',
      });
    });
    return { sent };
  }

  // -------------------------------------------------------------------
  // Delete
  // -------------------------------------------------------------------

  /** Per-user hiding. Never affects another participant's copy. */
  async deleteForMe(messageId: string, actorId: string): Promise<void> {
    const { actor } = await this.loadForActor(messageId, actorId);
    await this.prisma.messageHiddenFor.upsert({
      where: { messageId_actorId: { messageId, actorId: actor.actorId } },
      create: { messageId, actorId: actor.actorId },
      update: {},
    });
  }

  /**
   * Author within the configured window, a manager at any time, or -- PD-14 --
   * a group admin at any time for the messages they moderate here
   * (AuthorizationService.moderatableAuthorKinds). The row is never
   * hard-deleted, so operational history stays auditable.
   */
  async deleteForEveryone(messageId: string, actorId: string, reason: string): Promise<void> {
    const { actor, message, conv } = await this.loadForActor(messageId, actorId);
    // PD-15: a lesson report's card is the report's -- deleting it here would
    // leave the lesson counted with nothing in the chat. It is deleted (and
    // resent, or not) from the lesson's record, which keeps both in step.
    if (message.type === MessageType.CARD) {
      const card = await this.prisma.messageCard.findUnique({ where: { messageId }, select: { kind: true } });
      if (card?.kind === 'lesson_report') {
        throw new CommError(
          CommErrorCode.MESSAGE_NOT_EDITABLE,
          'a lesson report card is deleted from the lesson record (POST /lessons/:id/report/delete)',
          409,
        );
      }
    }
    const windowMinutes = await this.config.get(
      'communication.delete_for_everyone_window_minutes',
    );
    const isManager = actor.kind === ActorKind.STAFF && actor.staffRole === 'manager';
    const isAuthor = message.authorId === actor.actorId;
    const moderating = !isAuthor && (await this.moderates(actor, conv, message));

    if (!isAuthor && !isManager && !moderating) {
      throw new CommError(CommErrorCode.NOT_MESSAGE_AUTHOR, 'not the author of this message');
    }
    if (isAuthor && !isManager) {
      const ageMs = Date.now() - message.createdAt.getTime();
      if (ageMs > windowMinutes * 60_000) {
        throw new CommError(
          CommErrorCode.DELETE_WINDOW_EXPIRED,
          `the delete-for-everyone window of ${windowMinutes} minutes has expired`,
        );
      }
    }

    // PD-90: someone else deleting a sticker stops every saved copy of it; its author deleting their own does not.
    let revoked: string[] = [];
    await this.prisma.$transaction(async (tx) => {
      await this.writeDeletedForAll(tx, message, actor.actorId, reason, moderating ? { moderatedAuthorKind: message.authorType } : undefined);
      if (!isAuthor && message.stickerId && this.stickers) revoked = await this.stickers.revokeLineage(tx as never, message.stickerId);
    });
    if (revoked.length) await this.stickers?.deleteObjects(revoked);
  }

  /**
   * PD-90: the sticker behind a received message, for "حفظ الستيكر": only when the viewer may read the message now (the
   * attachment read rules: conversation, visibility, deletion, blocks) -- the same decision that serves its bytes.
   */
  async stickerSource(messageId: string, actorId: string) {
    const { message } = await this.loadForActor(messageId, actorId);
    if (!message.stickerId || message.deletedForAll) throw new CommError(CommErrorCode.STICKER_NOT_FOUND, 'sticker not found', 404);
    const attachment = await this.prisma.messageAttachment.findFirst({ where: { messageId: message.id, kind: 'image' }, orderBy: { createdAt: 'asc' } });
    if (!attachment) throw new CommError(CommErrorCode.STICKER_NOT_FOUND, 'sticker not found', 404);
    const readable = await this.authorizeAttachmentRead(attachment.id, actorId, 'o');
    // PD-90 PR 4: saving keeps the sound -- the message's recording, read by the same rules as its picture.
    const voice = await this.prisma.messageAttachment.findFirst({ where: { messageId: message.id, kind: 'voice' }, orderBy: { createdAt: 'asc' } });
    const sound = voice ? { ...(await this.authorizeAttachmentRead(voice.id, actorId, 'o')), mimeType: voice.mimeType, byteSize: voice.byteSize, durationMs: voice.durationMs } : null;
    // PD-90 PR 5: a clip is saved with its sticker, under the same read rules.
    const clip = await this.prisma.messageAttachment.findFirst({ where: { messageId: message.id, kind: 'video' }, orderBy: { createdAt: 'asc' } });
    const video = clip
      ? { ...(await this.authorizeAttachmentRead(clip.id, actorId, 'o')), mimeType: clip.mimeType, byteSize: clip.byteSize, durationMs: clip.durationMs, hasAudio: clip.hasAudio === true }
      : null;
    return {
      sound,
      video,
      stickerId: message.stickerId,
      objectKey: readable.objectKey,
      byteSize: attachment.byteSize,
      width: attachment.width,
      height: attachment.height,
      text: message.body,
    };
  }

  /**
   * PD-57 (roadmap §5.4, `message_removed`): a report's resolution deletes the
   * reported message for everyone, through the same writes as
   * `deleteForEveryone` -- the row, the mentions, the `message.delete_for_everyone`
   * audit row and the `message.deleted` event -- so it looks to every reader
   * like any moderated deletion and names neither the report nor the reporter
   * (§5.5 rule 1). The audit row names the report.
   *
   * WHO MAY is the caller's to decide: ModerationService calls this only for
   * staff holding `moderation.act`, on a report of their own organization, in
   * the transaction that closes the report. Here: the message must be that
   * organization's, and a lesson report card is never deleted this way (its
   * lesson record owns it, as in `deleteForEveryone`). An already deleted
   * message is left as it is.
   */
  async removeForModeration(
    tx: Prisma.TransactionClient,
    input: { messageId: string; organizationId: string; moderatorId: string; reportId: string },
  ): Promise<void> {
    const message = await tx.message.findUnique({ where: { id: input.messageId }, include: { card: { select: { kind: true } } } });
    if (!message || message.organizationId !== input.organizationId || !message.conversationId) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }
    if (message.card?.kind === 'lesson_report') {
      throw new CommError(CommErrorCode.MESSAGE_NOT_EDITABLE, 'a lesson report card is deleted from the lesson record', 409);
    }
    if (message.deletedForAll) return;
    await this.writeDeletedForAll(tx, message, input.moderatorId, `removed after report ${input.reportId}`, {
      moderatedAuthorKind: message.authorType,
      reportId: input.reportId,
    });
    // PD-90: a reported sticker stops working in everyone's saved lists (its bytes are swept with the account or later).
    if (message.stickerId && this.stickers) await this.stickers.revokeLineage(tx as never, message.stickerId);
  }

  private async writeDeletedForAll(
    tx: Prisma.TransactionClient,
    message: { id: string; conversationId: string | null },
    actorId: string,
    reason: string,
    after: Record<string, unknown> | undefined,
  ): Promise<void> {
    await tx.message.update({
      where: { id: message.id },
      data: {
        deletedAt: new Date(),
        deletedBy: actorId,
        deletedForAll: true,
        redactedReason: reason,
      },
    });
    // PD-36: a deleted message mentions nobody; its open summonses close.
    await this.mentions?.onDeletedForAll(tx, message.id, new Date());
    await this.audit.audit(tx, {
      actorId,
      action: 'message.delete_for_everyone',
      entity: 'message',
      entityId: message.id,
      reason,
      after,
    });
    await this.outbox.enqueue(tx, CommEvent.MESSAGE_DELETED, {
      conversationId: message.conversationId!,
      messageId: message.id,
      deletedForAll: true,
    });
  }

  /**
   * PD-57 (roadmap §5.5 rule 5): may this actor read this message NOW, by the
   * rules every read path uses -- the conversation (tenant, staff scope,
   * membership, activity: `canReadResolved`) and the message
   * (`visibilityFilter`: internal, pending, rejected, "deleted for me"), and not
   * deleted for everyone? The message with its attachments when so, null on any
   * refusal: a report must not tell an unreadable message from a missing one.
   */
  async readableNow(messageId: string, actorId: string) {
    if (!isUuid(messageId)) return null;
    const loaded = await this.loadForActor(messageId.toLowerCase(), actorId).catch((e: unknown) => {
      if (e instanceof CommError) return null;
      throw e;
    });
    if (!loaded) return null;
    const { actor, conv } = loaded;
    if (await this.authz.historyHiddenFrom(actor, conv.id)) return null;
    const message = await this.prisma.message.findFirst({
      where: { AND: [this.visibilityFilter(actor, conv.id), { id: loaded.message.id, deletedForAll: false }] },
      include: { attachments: { orderBy: { createdAt: 'asc' } } },
    });
    return message ? { actor, conv, message } : null;
  }

  /**
   * RT-037 -- the access-time decision behind a media URL. A URL proves only
   * that it was minted for this actor and this attachment; whether the bytes
   * may be served is decided HERE, now, by the same rules that decide whether
   * the message itself is readable: the conversation (tenant, staff scope,
   * membership, activity), internal / pending / rejected visibility, "deleted
   * for me" (`visibilityFilter`, the single place that decides it), and
   * "deleted for everyone". Every refusal reads as absent.
   */
  async authorizeAttachmentRead(
    attachmentId: string,
    actorId: string,
    variant: 'o' | 't',
  ): Promise<{ objectKey: string }> {
    const absent = () => new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'attachment not found', 404);
    if (!isUuid(attachmentId)) throw absent();
    const attachment = await this.prisma.messageAttachment.findUnique({
      where: { id: attachmentId },
      include: { message: { select: { id: true, conversationId: true, deletedForAll: true } } },
    });
    if (!attachment?.message?.conversationId || attachment.message.deletedForAll) throw absent();

    const { actor, conv, message } = await this.loadForActor(attachment.message.id, actorId);
    if (await this.authz.historyHiddenFrom(actor, conv.id)) throw absent();
    const visible = await this.prisma.message.count({
      where: { ...this.visibilityFilter(actor, conv.id), id: attachment.message.id },
    });
    if (visible === 0) throw absent();
    // PD-57: the bytes of a message the viewer's block hides are not served to them.
    if (hideableByBlock(message.type) && (await hasBlocked(this.prisma, actor.actorId, message.authorId))) throw absent();

    const objectKey = variant === 't' ? attachment.thumbnailObjectKey : attachment.objectKey;
    // The same namespace rule that decides signing: a key outside its own
    // conversation is never served, whatever row points at it.
    if (!objectKey || !objectKeyBelongsToConversation(conv.id, objectKey)) throw absent();
    return { objectKey };
  }

  private async loadForActor(messageId: string, actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    if (!isUuid(messageId)) throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    const message = await this.prisma.message.findUnique({ where: { id: messageId } });
    if (!message || !message.conversationId) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }
    const conv = await this.conversations.requireConversation(message.conversationId);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);

    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);

    // A message the actor may not see must look absent, not forbidden.
    if (message.visibility === Visibility.INTERNAL && !this.authz.canReadInternal(actor)) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }
    if (isCoverLine(message) && !this.authz.canReadInternal(actor)) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }
    if (
      message.moderation === Moderation.PENDING &&
      message.authorId !== actor.actorId &&
      !this.authz.canReadInternal(actor)
    ) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }

    return { actor, message, conv };
  }

  /**
   * PD-14: is `actor` moderating `message` here -- in charge of this
   * conversation on a PD-8 basis, over someone else's message of an author kind
   * they may moderate? The caller has already established it is not their own.
   */
  private async moderates(
    actor: Actor,
    conv: Conversation,
    message: { authorType: string; authorId: string | null },
  ): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !message.authorId) return false;
    const basis = await this.conversations.staffAccess(actor, conv);
    return this.authz.moderatableAuthorKinds(actor, basis).includes(message.authorType);
  }

  // -------------------------------------------------------------------
  // Edit
  // -------------------------------------------------------------------

  /**
   * The author rewrites their own text message, within the edit window; or --
   * PD-14 -- a group admin rewrites one they moderate here
   * (AuthorizationService.moderatableAuthorKinds), at any time.
   *
   * What may be edited: a published, undeleted TEXT message. Whoever edits must
   * still be able to write in the conversation: the same `canSend` decision a
   * send takes. The revision row records who edited, so an admin's edit is
   * never passed off as the author's.
   *
   * The previous wording is kept in chat.message_revision, written in the same
   * transaction; the database refuses a body change without one
   * (chat.forbid_message_rewrite, 20261020130000). Neither body enters the
   * audit or event log -- contents never do.
   */
  async edit(
    messageId: string,
    actorId: string,
    rawBody: unknown,
    conversationId?: string,
  ): Promise<MessageDto> {
    const body = typeof rawBody === 'string' ? rawBody.trim() : '';
    if (!body) throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'an edited message requires a body', 400);
    if (messageTooLong(body)) throw tooLong();

    const { actor, message, conv } = await this.loadForActor(messageId, actorId);
    // The route names a conversation; a message of another one reads as absent.
    if (conversationId !== undefined && message.conversationId !== conversationId) {
      throw new CommError(CommErrorCode.MESSAGE_NOT_FOUND, 'message not found', 404);
    }
    const isAuthor = actor.kind !== ActorKind.SYSTEM && message.authorId === actor.actorId;
    const moderating = !isAuthor && (await this.moderates(actor, conv, message));
    if (!isAuthor && !moderating) {
      throw new CommError(CommErrorCode.NOT_MESSAGE_AUTHOR, 'only the author or a group admin may edit a message');
    }
    const notEditable = (why: string) => new CommError(CommErrorCode.MESSAGE_NOT_EDITABLE, why, 409);
    if (message.type !== MessageType.TEXT || message.deletedForAll || message.moderation !== Moderation.PUBLISHED) {
      throw notEditable('only a published text message can be edited');
    }

    const now = new Date();
    const windowMinutes = await this.config.get('communication.edit_window_minutes');
    if (!moderating && now.getTime() - message.createdAt.getTime() > windowMinutes * 60_000) {
      throw new CommError(
        CommErrorCode.EDIT_WINDOW_EXPIRED,
        `the edit window of ${windowMinutes} minutes has expired`,
      );
    }

    const decision = await this.mayWrite(actor, conv, message.visibility);
    if (!decision.allowed) throw new CommError(decision.code, decision.reason);
    // LD-12 / MG-3: the new wording is checked as a send's would be.
    await this.contentFilter.assertAllowed(actor.kind, body);
    // PD-80: an edit is checked as a send is. A held edit cannot wait beside a delivered original, so in enforce mode it is
    // refused (the original stays); in monitor it is logged and goes through.
    if (this.shield && message.body !== body) {
      const members = await this.prisma.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null }, select: { actorKind: true } });
      const a = await this.shield.assess({ actor, conv, members, body, visibility: message.visibility, now, surface: 'edit' });
      if (a.log) {
        await this.prisma.$transaction((tx) => this.shield!.recordDetection(tx, { organizationId: conv.organizationId, conversationId: conv.id, messageId: message.id, actor, assessment: a, surface: 'edit' }));
      }
      if (a.hold) throw new CommError(CommErrorCode.SHIELD_EDIT_REFUSED, SHIELD_TEXT.editRefused, 400);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor); // RT-032
      // The row, locked: two edits at once are ordered, and each revision holds
      // the wording it actually replaced.
      const current = await tx.$queryRaw<Array<{ body: string | null }>>`
        SELECT body FROM chat.message WHERE id = ${messageId}::uuid FOR UPDATE
      `;
      const previous = current[0]?.body ?? null;
      if (previous === null) throw notEditable('only a text message can be edited');
      if (previous === body) {
        return tx.message.findUniqueOrThrow({
          where: { id: messageId },
          include: MESSAGE_INCLUDE,
        });
      }
      await tx.messageRevision.create({
        data: {
          messageId,
          previousBody: previous,
          editedBy: actor.actorId,
          editedByKind: actor.kind,
          editedAt: now,
        },
      });
      // PD-36: an "@..." the edit changed no longer mentions anyone. Before the
      // update, so the row read back below carries only the mentions that stand.
      await this.mentions?.onEdited(tx, messageId, previous, body, now);
      const row = await tx.message.update({
        where: { id: messageId },
        data: { body, editedAt: now },
        include: MESSAGE_INCLUDE,
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'message.edit',
        entity: 'message',
        entityId: messageId,
        after: {
          conversationId: conv.id,
          editedAt: now.toISOString(),
          ...(moderating ? { moderatedAuthorKind: message.authorType } : {}),
        },
        reason: moderating ? 'edited by group admin (PD-14)' : 'edited by author',
      });
      await this.outbox.enqueue(tx, CommEvent.MESSAGE_UPDATED, {
        conversationId: conv.id,
        messageId,
        visibility: message.visibility,
        editedAt: now.toISOString(),
      });
      return row;
    });

    await this.aliasReactors([updated], actor);
    return toMessageDto(
      updated,
      await this.attachments.signUrlsForMessages([updated.id], actor.actorId),
      await this.authorsFor([updated]),
      (author) => signActorAvatar(author, conv.id, actor.actorId),
      await this.receiptViewFor(actor.actorId, [updated]),
      actor.kind !== ActorKind.CONTACT,
      actor.kind === ActorKind.STAFF ? { viewerId: actor.actorId } : undefined,
    );
  }
}

// The marks search ignores, built from code points so the source carries no
// invisible characters: Arabic harakat U+064B-U+065F, superscript alef U+0670,
// tatweel U+0640. chat.search_fold (migration 20261020140000) removes the same.
const SEARCH_MARKS = new RegExp(
  `[${String.fromCharCode(0x64b)}-${String.fromCharCode(0x65f)}${String.fromCharCode(0x670)}${String.fromCharCode(0x640)}]`,
  'g',
);

/** The filters of a chat search (WhatsApp-style): photos and videos, files, voice notes, links. */
export const SEARCH_KINDS = ['media', 'files', 'voice', 'links'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** An ISO instant from a query string, or null when absent; anything else is a 400. */
export function searchInstant(raw: unknown, name: string): Date | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const d = typeof raw === 'string' ? new Date(raw) : null;
  if (!d || Number.isNaN(d.getTime())) throw new CommError(CommErrorCode.VALIDATION, `${name} must be an ISO date`, 400);
  return d;
}

/**
 * The WHERE fragment every message search shares: the type filter, the date
 * range and the text. With a filter the text is optional (the "media, files
 * and links" screen lists everything of that kind); without one it is
 * required. Text is folded exactly as before (chat.search_fold: harakat,
 * alef/yaa/taa-marbuta variants, case); for a file it also matches the file name.
 */
function searchFilter(
  input: { q?: unknown; kind?: unknown; since?: unknown; until?: unknown },
  minText = 2,
): { sql: Prisma.Sql } {
  const kindRaw = typeof input.kind === 'string' && input.kind !== '' ? input.kind : null;
  if (kindRaw !== null && !(SEARCH_KINDS as readonly string[]).includes(kindRaw)) {
    throw new CommError(CommErrorCode.VALIDATION, `kind is one of ${SEARCH_KINDS.join(', ')}`, 400);
  }
  const kind = kindRaw as SearchKind | null;
  const typed = typeof input.q === 'string' && input.q.trim() !== '';
  const q = kind === null || typed ? searchQuery(input.q, minText) : null;
  const since = searchInstant(input.since, 'since');
  const until = searchInstant(input.until, 'until');

  const parts: Prisma.Sql[] = [];
  if (kind === null) parts.push(Prisma.sql`body IS NOT NULL AND type NOT IN ('system', 'card')`);
  else if (kind === 'media') parts.push(Prisma.sql`type IN ('image', 'video') AND sticker_id IS NULL`);
  else if (kind === 'files') parts.push(Prisma.sql`type = 'file'`);
  else if (kind === 'voice') parts.push(Prisma.sql`type = 'voice'`);
  else parts.push(Prisma.sql`type NOT IN ('system', 'card') AND body ~* '(https?://|www[.])'`);
  if (since) parts.push(Prisma.sql`created_at >= ${since}::timestamptz`);
  if (until) parts.push(Prisma.sql`created_at < ${until}::timestamptz`);
  if (q !== null) {
    const like = Prisma.sql`'%' || chat.search_fold(${likeEscape(q)}) || '%'`;
    parts.push(
      kind === null
        ? Prisma.sql`chat.search_fold(body) LIKE ${like} ESCAPE '!'`
        : Prisma.sql`(chat.search_fold(body) LIKE ${like} ESCAPE '!'
            OR EXISTS (SELECT 1 FROM chat.message_attachment a
                       WHERE a.message_id = chat.message.id AND chat.search_fold(a.original_name) LIKE ${like} ESCAPE '!'))`,
    );
  }
  return { sql: Prisma.join(parts, ' AND ') };
}

/** A search term: `min` (default 2) to 100 meaningful characters, spaces collapsed. */
export function searchQuery(raw: unknown, min = 2): string {
  const q = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  const meaningful = [...q.replace(SEARCH_MARKS, '').replace(/\s/g, '')].length;
  if (meaningful < min || [...q].length > 100) {
    throw new CommError(CommErrorCode.VALIDATION, `search for ${min} to 100 characters`, 400);
  }
  return q;
}

/** LIKE wildcards in the user's text are literal: escape with '!' (ESCAPE '!'). */
function likeEscape(s: string): string {
  return s.replace(/[!%_]/g, (c) => `!${c}`);
}
