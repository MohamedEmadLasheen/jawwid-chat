import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma, type MessageDraft } from '@prisma/client';
import { PrismaService } from '../../platform/prisma.service';
import { CommError, CommErrorCode } from '../../platform/errors';
import type { Actor } from '../../platform/types';
import { MediaUrlSigner } from '../../platform/media-url';
import { OBJECT_STORAGE, REALTIME_PUBLISHER } from '../../platform/tokens';
import type { ObjectStorage } from '../attachments/object-storage';
import type { RealtimePublisher } from '../realtime/realtime.publisher';
import { ConversationService, isUuid } from '../conversations/conversation.service';
import { MessageService, type AttachmentInput } from '../messages/message.service';
import { AttachmentService } from '../attachments/attachment.service';
import { messageTooLong } from '../messages/message-length';
import { CommEvent, type DraftChangedPayload } from '../contracts/events';
import { ActorKind, CONVERSATION_STAFF_ROLES, MessageType, Visibility } from '../contracts/vocab';
import { isSharedStaffDraft, mayViewDraft, type DraftConversationShape } from './draft-rules';

/** A draft being sent for longer than this was abandoned by a dead process; the next press may take it (the client id keeps it to one message). */
const SENDING_STUCK_MS = 2 * 60_000;
/** A save burst reaches the other devices once, this long after the last save. */
const NOTIFY_DEBOUNCE_MS = 700;
const MAX_ATTACHMENTS = 10;
const MAX_DRAFTS_PER_PERSON = 500;
const CLEANUP_BATCH = 50;

export interface DraftAttachmentDto {
  id: string;
  kind: string;
  mimeType: string;
  byteSize: number;
  durationMs: number | null;
  originalName: string | null;
  width: number | null;
  height: number | null;
  url: string;
  thumbnailUrl: string | null;
}

export interface MessageDraftDto {
  id: string;
  conversationId: string;
  ownerId: string;
  ownerName: string;
  /** True when the caller wrote it. */
  mine: boolean;
  rev: number;
  text: string;
  attachments: DraftAttachmentDto[];
  replyToMessageId: string | null;
  visibility: string;
  mentions: unknown[] | null;
  updatedAt: string;
  updatedById: string | null;
}

/** What is stored for one attachment: the message input, plus an id of its own. */
type StoredAttachment = AttachmentInput & { id: string };

const invalid = (field: string, why: string) => new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
const notFound = () => new CommError(CommErrorCode.DRAFT_NOT_FOUND, 'draft not found', 404);

/**
 * PD-95: message drafts kept on the server.
 *
 *   - A draft is never a message and never a grant. It is sent only when somebody presses send, through
 *     MessageService.send as the person who pressed it, so membership, the contact-sharing filter, notifications and every
 *     rule added to a send later apply at that moment.
 *   - WHO SEES IT is decided here on every read and every action (draft-rules.ts + canRead), never by the screen. A staff
 *     draft is never delivered to a teacher or a parent in any form: not the list, not an event, not a media link.
 *   - Saving never loses text: a save made from an older revision is merged with the newer text, never written over it,
 *     and removing a draft needs the revision the person saw.
 *   - Sending is exactly-once: the row is claimed by a conditional update, and the message carries a client id derived
 *     from the row and its revision.
 */
@Injectable()
export class MessageDraftService {
  private readonly log = new Logger('MessageDrafts');
  private readonly signer = new MediaUrlSigner();
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
    private readonly attachments: AttachmentService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Optional() @Inject(REALTIME_PUBLISHER) private readonly realtime?: RealtimePublisher,
  ) {}

  // ---------------------------------------------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------------------------------------------

  /** The drafts the caller may see: in one chat, or in every chat of their list. */
  async list(actorId: string, conversationId?: unknown): Promise<{ items: MessageDraftDto[] }> {
    const actor = await this.requireActor(actorId);
    let convIds: string[];
    if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
      if (!isUuid(conversationId)) throw invalid('conversationId', 'must be a uuid');
      convIds = [conversationId];
    } else {
      convIds = (await this.conversations.listForActor(actor.actorId)).map((c) => c.id);
    }
    if (convIds.length === 0) return { items: [] };
    const rows = await this.prisma.messageDraft.findMany({
      where: {
        conversationId: { in: convIds },
        ...(actor.kind === ActorKind.STAFF ? { OR: [{ ownerId: actor.actorId }, { ownerKind: ActorKind.STAFF }] } : { ownerId: actor.actorId }),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 1000,
    });
    const items: MessageDraftDto[] = [];
    const byConv = new Map<string, MessageDraft[]>();
    for (const r of rows) byConv.set(r.conversationId, [...(byConv.get(r.conversationId) ?? []), r]);
    for (const [cid, list] of byConv) {
      const seen = await this.visibleIn(actor, cid, list);
      for (const r of seen) items.push(await this.toDto(actor, r));
    }
    items.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return { items };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Writes
  // ---------------------------------------------------------------------------------------------------------------

  /** Save the caller's own draft in a chat (created if there is none). */
  async saveOwn(actorId: string, conversationId: unknown, body: Record<string, unknown>): Promise<{ draft: MessageDraftDto; merged: boolean }> {
    const actor = await this.requireActor(actorId);
    if (!isUuid(conversationId)) throw invalid('conversationId', 'must be a uuid');
    const conv = await this.requireReadable(actor, conversationId);
    const input = this.parseInput(body);
    const existing = await this.prisma.messageDraft.findUnique({
      where: { conversationId_ownerId: { conversationId: conv.id, ownerId: actor.actorId } },
    });
    if (!existing) {
      const count = await this.prisma.messageDraft.count({ where: { ownerId: actor.actorId } });
      if (count >= MAX_DRAFTS_PER_PERSON) throw invalid('draft', `at most ${MAX_DRAFTS_PER_PERSON} drafts may wait`);
      const atts = await this.resolveAttachments(conv.id, [], input.attachments);
      this.requireContent(input.text, atts);
      try {
        const row = await this.prisma.messageDraft.create({
          data: {
            organizationId: conv.organizationId,
            conversationId: conv.id,
            ownerId: actor.actorId,
            ownerKind: actor.kind,
            body: input.text,
            visibility: this.pickVisibility(actor, input.visibility),
            replyToMessageId: input.replyToMessageId,
            attachments: atts as unknown as Prisma.InputJsonValue,
            mentions: (input.mentions as unknown as Prisma.InputJsonValue) ?? undefined,
            updatedBy: actor.actorId,
          },
        });
        this.notifyLater(row, 'saved');
        return { draft: await this.toDto(actor, row), merged: false };
      } catch (e) {
        // Two devices created it at the same moment: the second one merges into the first.
        if (!isUniqueViolation(e)) throw e;
        const again = await this.prisma.messageDraft.findUniqueOrThrow({
          where: { conversationId_ownerId: { conversationId: conv.id, ownerId: actor.actorId } },
        });
        return this.update(actor, again, input, 0);
      }
    }
    return this.update(actor, existing, input, input.baseRev);
  }

  /** A colleague changes a shared staff draft (or its writer changes it from another place). */
  async saveItem(actorId: string, id: unknown, body: Record<string, unknown>): Promise<{ draft: MessageDraftDto; merged: boolean }> {
    const actor = await this.requireActor(actorId);
    const row = await this.visibleRow(actor, id);
    if (row.status === 'sending' && !stuck(row)) throw new CommError(CommErrorCode.DRAFT_BUSY, 'this draft is being sent', 409);
    return this.update(actor, row, this.parseInput(body), this.parseInput(body).baseRev);
  }

  /**
   * Remove a draft. Needs the revision the person saw: a draft that changed since is NOT removed (409), so an
   * old "empty" box can never wipe newer text. Its unsent media is queued for removal by the database.
   */
  async remove(actorId: string, id: unknown, rev: unknown): Promise<{ ok: true }> {
    const actor = await this.requireActor(actorId);
    const row = await this.visibleRow(actor, id);
    const seen = parseRev(rev);
    if (seen === null) throw invalid('rev', 'is required');
    if (row.status === 'sending' && !stuck(row)) throw new CommError(CommErrorCode.DRAFT_BUSY, 'this draft is being sent', 409);
    const gone = await this.prisma.messageDraft.deleteMany({ where: { id: row.id, rev: seen } });
    if (gone.count === 0) {
      const now = await this.prisma.messageDraft.findUnique({ where: { id: row.id }, select: { id: true } });
      if (!now) return { ok: true }; // already gone: the same end state
      throw new CommError(CommErrorCode.DRAFT_STALE, 'the draft changed; read it again', 409);
    }
    this.notifyNow(row, 'deleted', row.rev);
    return { ok: true };
  }

  /**
   * Send the draft as the person who pressed it, once. A second press at the same moment finds it claimed (409) and
   * sends nothing. A refusal from the ordinary send path (contact-sharing block, archived chat, no right to write) comes
   * back as the error a normal send gives, and the draft stays.
   */
  async send(actorId: string, id: unknown, rev: unknown): Promise<{ ok: true; messageId: string }> {
    const actor = await this.requireActor(actorId);
    const row = await this.visibleRow(actor, id);
    const seen = rev === undefined || rev === null ? null : parseRev(rev);
    if (rev !== undefined && rev !== null && seen === null) throw invalid('rev', 'must be a whole number');
    if (seen !== null && seen !== row.rev) throw new CommError(CommErrorCode.DRAFT_STALE, 'the draft changed; read it again', 409);

    const now = new Date();
    const claimed = await this.prisma.messageDraft.updateMany({
      where: {
        id: row.id,
        rev: row.rev,
        OR: [{ status: 'idle' }, { status: 'sending', claimedAt: { lt: new Date(now.getTime() - SENDING_STUCK_MS) } }],
      },
      data: { status: 'sending', claimedAt: now },
    });
    if (claimed.count === 0) {
      const still = await this.prisma.messageDraft.findUnique({ where: { id: row.id }, select: { id: true } });
      if (!still) throw notFound();
      throw new CommError(CommErrorCode.DRAFT_BUSY, 'this draft is being sent or just changed', 409);
    }
    // `rev` is not bumped by a status change (the guard counts content only), so the claimed row is the one we saw.
    const atts = asStored(row.attachments);
    const type = atts.length > 0 ? atts[0].kind : MessageType.TEXT;
    let messageId: string;
    try {
      const message = await this.messages.send({
        conversationId: row.conversationId,
        senderId: actor.actorId,
        type,
        body: row.body,
        visibility: row.visibility,
        clientMessageId: `draft:${row.id}:${row.rev}`,
        replyToMessageId: row.replyToMessageId,
        attachments: atts.map(stripId),
        mentions: row.mentions ?? undefined,
      });
      messageId = message.id;
    } catch (e) {
      await this.prisma.messageDraft.updateMany({ where: { id: row.id, status: 'sending' }, data: { status: 'idle', claimedAt: null } });
      throw e;
    }
    // The media now belongs to the message: mark the draft sent, so its objects are never queued for removal, then drop it.
    await this.prisma.messageDraft.updateMany({ where: { id: row.id }, data: { status: 'sent' } });
    await this.prisma.messageDraft.deleteMany({ where: { id: row.id } });
    this.notifyNow(row, 'sent', row.rev + 1);
    return { ok: true, messageId };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Media links
  // ---------------------------------------------------------------------------------------------------------------

  /** The media route's check for a draft's picture or recording: `id` is `<draftId>.<attachmentId>`. Every refusal reads as absent. */
  async authorizeMediaRead(id: string, actorId: string, variant: 'o' | 't'): Promise<{ objectKey: string }> {
    const [draftId, attachmentId] = id.split('.');
    const absent = () => new CommError(CommErrorCode.DRAFT_NOT_FOUND, 'not found', 404);
    if (!isUuid(draftId) || !isUuid(attachmentId)) throw absent();
    const actor = await this.conversations.requireActor(actorId).catch(() => null);
    if (!actor?.isActive) throw absent();
    const row = await this.prisma.messageDraft.findUnique({ where: { id: draftId } });
    if (!row) throw absent();
    const seen = await this.visibleIn(actor, row.conversationId, [row]);
    if (seen.length === 0) throw absent();
    const att = asStored(row.attachments).find((a) => a.id === attachmentId);
    const key = variant === 't' ? att?.thumbnailObjectKey : att?.objectKey;
    if (!key) throw absent();
    return { objectKey: key };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // The worker's sweep: unsent media of removed drafts
  // ---------------------------------------------------------------------------------------------------------------

  /** Delete the stored objects of drafts that went away unsent (the database queues them). Returns how many were removed. */
  async sweepMedia(): Promise<number> {
    const queued = await this.prisma.draftMediaCleanup.findMany({ orderBy: { queuedAt: 'asc' }, take: CLEANUP_BATCH });
    let removed = 0;
    for (const q of queued) {
      try {
        await this.storage.delete(q.objectKey);
        await this.prisma.draftMediaCleanup.deleteMany({ where: { objectKey: q.objectKey } });
        removed += 1;
      } catch (e) {
        this.log.warn(`draft media not removed yet: ${e instanceof Error ? e.name : 'error'}`);
      }
    }
    return removed;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------------------------------------------

  private async update(
    actor: Actor,
    row: MessageDraft,
    input: ParsedInput,
    baseRev: number | null,
  ): Promise<{ draft: MessageDraftDto; merged: boolean }> {
    const stored = asStored(row.attachments);
    const fresh = baseRev !== null && baseRev === row.rev;
    const atts = await this.resolveAttachments(row.conversationId, stored, input.attachments);
    let text = input.text;
    let attachments: StoredAttachment[] = atts;
    let replyTo = input.replyToMessageId;
    let visibility = this.pickVisibility(actor, input.visibility);
    let mentions = input.mentions;
    let merged = false;
    if (!fresh) {
      // Made from an older copy (another device, or a colleague, saved first): keep both, lose neither.
      const theirs = row.body ?? '';
      const mine = text ?? '';
      if (mine !== theirs) {
        merged = true;
        if (!mine.trim()) text = theirs;
        else if (!theirs.trim() || mine.includes(theirs)) text = mine;
        else if (theirs.includes(mine)) text = theirs;
        else text = `${theirs}\n${mine}`;
      }
      const known = new Set(stored.map((a) => a.objectKey));
      attachments = [...stored, ...atts.filter((a) => !known.has(a.objectKey))].slice(0, MAX_ATTACHMENTS);
      if (attachments.length !== stored.length) merged = true;
      replyTo = row.replyToMessageId ?? replyTo;
      visibility = row.visibility;
      mentions = row.mentions as unknown[] | null;
      if (mentions && text !== row.body) mentions = null; // a joined text moves every position: the mentions are re-picked
    }
    this.requireContent(text, attachments);
    const same =
      (text ?? null) === (row.body ?? null) &&
      replyTo === row.replyToMessageId &&
      visibility === row.visibility &&
      JSON.stringify(attachments.map((a) => a.id)) === JSON.stringify(stored.map((a) => a.id));
    if (same) return { draft: await this.toDto(actor, row), merged };
    const changed = await this.prisma.messageDraft.updateMany({
      where: { id: row.id, rev: row.rev },
      data: {
        body: text,
        visibility,
        replyToMessageId: replyTo,
        attachments: attachments as unknown as Prisma.InputJsonValue,
        mentions: mentions === null ? Prisma.DbNull : (mentions as unknown as Prisma.InputJsonValue),
        updatedBy: actor.actorId,
      },
    });
    if (changed.count === 0) {
      // Somebody saved between our read and our write: take their copy and merge once more.
      const again = await this.prisma.messageDraft.findUnique({ where: { id: row.id } });
      if (!again) return this.recreate(actor, row, input);
      return this.update(actor, again, input, null);
    }
    const next = await this.prisma.messageDraft.findUniqueOrThrow({ where: { id: row.id } });
    this.notifyLater(next, 'saved');
    return { draft: await this.toDto(actor, next), merged };
  }

  /** The draft was sent or deleted while this save was on its way: the text is newer, so it becomes a new draft. */
  private async recreate(actor: Actor, gone: MessageDraft, input: ParsedInput) {
    if (gone.ownerId !== actor.actorId) throw notFound();
    return this.saveOwn(actor.actorId, gone.conversationId, {
      text: input.text,
      replyToMessageId: input.replyToMessageId,
      visibility: input.visibility,
      mentions: input.mentions,
      attachments: input.attachments,
    });
  }

  /** The caller, live; a teacher, a parent or any staff member holds drafts. */
  private async requireActor(actorId: string): Promise<Actor> {
    const actor = await this.conversations.requireActor(actorId);
    if (!actor.isActive) throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive', 403);
    if (actor.kind !== ActorKind.STAFF && actor.kind !== ActorKind.TEACHER && actor.kind !== ActorKind.CONTACT) {
      throw new CommError(CommErrorCode.DRAFT_NOT_FOUND, 'not available', 403);
    }
    return actor;
  }

  /** The chat, if the caller may open it now (the one read check); anything else reads as an unknown chat. */
  private async requireReadable(actor: Actor, conversationId: string) {
    const conv = await this.conversations.requireConversation(conversationId);
    if (conv.organizationId !== actor.organizationId && actor.organizationId) {
      throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    }
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conv, membership);
    if (!decision.allowed) throw new CommError(CommErrorCode.CONVERSATION_NOT_FOUND, 'conversation not found', 404);
    return conv;
  }

  /** A draft by id, only if the caller may see it. */
  private async visibleRow(actor: Actor, id: unknown): Promise<MessageDraft> {
    if (!isUuid(id)) throw notFound();
    const row = await this.prisma.messageDraft.findUnique({ where: { id } });
    if (!row) throw notFound();
    const seen = await this.visibleIn(actor, row.conversationId, [row]);
    if (seen.length === 0) throw notFound();
    return row;
  }

  /** Of these drafts of one chat, the ones the caller may see: the chat opens for them, and the sharing rule allows it. */
  private async visibleIn(actor: Actor, conversationId: string, rows: MessageDraft[]): Promise<MessageDraft[]> {
    const candidates = rows.filter((r) => r.ownerId === actor.actorId || actor.kind === ActorKind.STAFF);
    if (candidates.length === 0) return [];
    let conv;
    try {
      conv = await this.requireReadable(actor, conversationId);
    } catch {
      return [];
    }
    const shape = await this.shapeOf(conv);
    const out: MessageDraft[] = [];
    const owners = new Map<string, Actor | null>();
    for (const r of candidates) {
      if (r.ownerId === actor.actorId) {
        out.push(r);
        continue;
      }
      if (!owners.has(r.ownerId)) owners.set(r.ownerId, await this.conversations.requireActor(r.ownerId).catch(() => null));
      const owner = owners.get(r.ownerId);
      if (!owner || !owner.isActive) continue;
      if (mayViewDraft(actor, { actorId: owner.actorId, kind: owner.kind, staffRole: owner.staffRole }, shape)) out.push(r);
    }
    return out;
  }

  private async shapeOf(conv: { id: string; type: string }): Promise<DraftConversationShape> {
    if (conv.type !== 'direct') return { type: conv.type, liveMemberKinds: [] };
    const members = await this.prisma.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null }, select: { actorKind: true } });
    return { type: conv.type, liveMemberKinds: members.map((m) => m.actorKind) };
  }

  private pickVisibility(actor: Actor, wanted: string | null): string {
    // Only staff write internal notes; anyone else's draft is a normal message.
    return actor.kind === ActorKind.STAFF && wanted === Visibility.INTERNAL ? Visibility.INTERNAL : Visibility.CUSTOMER;
  }

  private requireContent(text: string | null, atts: readonly unknown[]) {
    if (!text && atts.length === 0) throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'a draft needs text or an attachment', 400);
  }

  /**
   * The attachments after this save: kept ones are named by id, new ones carry an uploaded object key. New ones must
   * belong to this chat and exist in storage; kept ones were checked when they were first saved.
   */
  private async resolveAttachments(conversationId: string, stored: StoredAttachment[], wanted: WantedAttachment[]): Promise<StoredAttachment[]> {
    const byId = new Map(stored.map((a) => [a.id, a]));
    const out: StoredAttachment[] = [];
    const fresh: StoredAttachment[] = [];
    // The same attachment named twice (a client listing a kept one and its own upload) is one attachment: a draft that
    // held the same stored object twice could not be sent (one object key per message attachment).
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    for (const w of wanted) {
      if (w.keepId) {
        const kept = byId.get(w.keepId);
        if (!kept) throw invalid('attachments', 'an attachment to keep is not in this draft');
        if (seenIds.has(kept.id) || seenKeys.has(kept.objectKey)) continue;
        seenIds.add(kept.id);
        seenKeys.add(kept.objectKey);
        out.push(kept);
        continue;
      }
      const a = w.input!;
      this.attachments.validate(a.kind, a.mimeType, a.byteSize, a.durationMs);
      if (seenKeys.has(a.objectKey)) continue;
      const known = stored.find((s) => s.objectKey === a.objectKey);
      if (known) {
        if (seenIds.has(known.id)) continue;
        seenIds.add(known.id);
        seenKeys.add(known.objectKey);
        out.push(known);
        continue;
      }
      const made: StoredAttachment = { ...a, id: randomUUID() };
      seenIds.add(made.id);
      seenKeys.add(made.objectKey);
      fresh.push(made);
      out.push(made);
    }
    if (out.length > MAX_ATTACHMENTS) throw invalid('attachments', `at most ${MAX_ATTACHMENTS} attachments`);
    if (fresh.length > 0) {
      this.attachments.assertAttachmentsBelongTo(conversationId, fresh);
      await this.attachments.assertUploaded(fresh);
    }
    return out;
  }

  private parseInput(body: Record<string, unknown>): ParsedInput {
    let text: string | null = null;
    if (body.text !== undefined && body.text !== null) {
      if (typeof body.text !== 'string') throw invalid('text', 'must be a string');
      if (messageTooLong(body.text)) throw new CommError(CommErrorCode.MESSAGE_TOO_LONG, 'the message is too long', 400);
      text = body.text.trim().length === 0 ? null : body.text;
    }
    const replyTo = body.replyToMessageId;
    if (replyTo !== undefined && replyTo !== null && !isUuid(replyTo)) throw invalid('replyToMessageId', 'must be a uuid');
    const visibility = body.visibility;
    if (visibility !== undefined && visibility !== null && visibility !== Visibility.CUSTOMER && visibility !== Visibility.INTERNAL) {
      throw invalid('visibility', 'must be customer or internal');
    }
    if (body.mentions !== undefined && body.mentions !== null && !Array.isArray(body.mentions)) throw invalid('mentions', 'must be a list');
    const baseRev = body.baseRev === undefined || body.baseRev === null ? null : parseRev(body.baseRev);
    if (body.baseRev !== undefined && body.baseRev !== null && baseRev === null) throw invalid('baseRev', 'must be a whole number');
    return {
      text,
      replyToMessageId: typeof replyTo === 'string' ? replyTo : null,
      visibility: typeof visibility === 'string' ? visibility : null,
      mentions: Array.isArray(body.mentions) ? (body.mentions as unknown[]) : null,
      attachments: parseWanted(body.attachments),
      baseRev,
    };
  }

  private async toDto(viewer: Actor, row: MessageDraft): Promise<MessageDraftDto> {
    const owner = row.ownerId === viewer.actorId ? viewer : await this.conversations.requireActor(row.ownerId).catch(() => null);
    const ttl = Number(process.env.STORAGE_SIGNED_URL_TTL_SECONDS ?? 300);
    return {
      id: row.id,
      conversationId: row.conversationId,
      ownerId: row.ownerId,
      ownerName: owner?.displayName ?? '',
      mine: row.ownerId === viewer.actorId,
      rev: row.rev,
      text: row.body ?? '',
      attachments: asStored(row.attachments).map((a) => ({
        id: a.id,
        kind: a.kind,
        mimeType: a.mimeType,
        byteSize: a.byteSize,
        durationMs: a.durationMs ?? null,
        originalName: a.originalName ?? null,
        width: a.width ?? null,
        height: a.height ?? null,
        url: this.signer.url('drafts', `${row.id}.${a.id}`, 'o', viewer.actorId, ttl),
        thumbnailUrl: a.thumbnailObjectKey ? this.signer.url('drafts', `${row.id}.${a.id}`, 't', viewer.actorId, ttl) : null,
      })),
      replyToMessageId: row.replyToMessageId,
      visibility: row.visibility,
      mentions: Array.isArray(row.mentions) ? (row.mentions as unknown[]) : null,
      updatedAt: row.updatedAt.toISOString(),
      updatedById: row.updatedBy,
    };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Realtime: a poke (ids only) to the people who may see this draft. Never the text.
  // ---------------------------------------------------------------------------------------------------------------

  private notifyLater(row: MessageDraft, change: DraftChangedPayload['change']) {
    const key = `${row.conversationId}:${row.ownerId}`;
    const old = this.timers.get(key);
    if (old) clearTimeout(old);
    const t = setTimeout(() => {
      this.timers.delete(key);
      void this.emit(row, change, row.rev);
    }, NOTIFY_DEBOUNCE_MS);
    t.unref?.();
    this.timers.set(key, t);
  }

  private notifyNow(row: MessageDraft, change: DraftChangedPayload['change'], rev: number) {
    const key = `${row.conversationId}:${row.ownerId}`;
    const old = this.timers.get(key);
    if (old) clearTimeout(old);
    this.timers.delete(key);
    void this.emit(row, change, rev);
  }

  /** The people who get the poke: the writer's own devices, and for a shared staff draft the staff who may open the chat. */
  async audienceOf(row: Pick<MessageDraft, 'conversationId' | 'ownerId' | 'ownerKind'>): Promise<string[]> {
    const people = new Set<string>([row.ownerId]);
    if (row.ownerKind !== ActorKind.STAFF) return [...people];
    const owner = await this.conversations.requireActor(row.ownerId).catch(() => null);
    const conv = await this.conversations.requireConversation(row.conversationId).catch(() => null);
    if (!owner || !conv) return [...people];
    const shape = await this.shapeOf(conv);
    if (!isSharedStaffDraft({ kind: owner.kind, staffRole: owner.staffRole }, shape)) return [...people];
    const candidates = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s.id FROM chat.staff s
       WHERE s.organization_id = ${conv.organizationId}::uuid AND s.is_active AND s.left_at IS NULL
         AND s.role = ANY(${[...CONVERSATION_STAFF_ROLES]}::text[]) AND s.id <> ${row.ownerId}::uuid`;
    for (const c of candidates) {
      const viewer = await this.conversations.requireActor(c.id).catch(() => null);
      if (!viewer?.isActive) continue;
      const membership = await this.conversations.membershipOf(conv.id, viewer.actorId);
      const decision = await this.conversations.canReadResolved(viewer, conv, membership).catch(() => ({ allowed: false }));
      if (decision.allowed) people.add(viewer.actorId);
    }
    return [...people];
  }

  private async emit(row: MessageDraft, change: DraftChangedPayload['change'], rev: number) {
    if (!this.realtime) return;
    try {
      const to = await this.audienceOf(row);
      await this.realtime.toUsers(to, CommEvent.DRAFT_CHANGED, { conversationId: row.conversationId, draftId: row.id, ownerId: row.ownerId, change, rev });
    } catch (e) {
      this.log.warn(`draft event not delivered: ${e instanceof Error ? e.name : 'error'}`);
    }
  }
}

// -------------------------------------------------------------------------------------------------------------------

interface WantedAttachment {
  keepId?: string;
  input?: AttachmentInput;
}

interface ParsedInput {
  text: string | null;
  replyToMessageId: string | null;
  visibility: string | null;
  mentions: unknown[] | null;
  attachments: WantedAttachment[];
  baseRev: number | null;
}

function stuck(row: MessageDraft): boolean {
  return !row.claimedAt || Date.now() - row.claimedAt.getTime() > SENDING_STUCK_MS;
}

function parseRev(value: unknown): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002';
}

function asStored(value: unknown): StoredAttachment[] {
  return Array.isArray(value) ? (value as StoredAttachment[]) : [];
}

function stripId(a: StoredAttachment): AttachmentInput {
  const { id: _id, ...rest } = a;
  return rest;
}

function parseWanted(value: unknown): WantedAttachment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('attachments', 'must be a list');
  if (value.length > MAX_ATTACHMENTS) throw invalid('attachments', `at most ${MAX_ATTACHMENTS} attachments`);
  return value.map((raw, i) => {
    const a = raw as Record<string, unknown>;
    if (!a || typeof a !== 'object') throw invalid(`attachments[${i}]`, 'must be an object');
    if (typeof a.id === 'string' && a.objectKey === undefined) {
      if (!isUuid(a.id)) throw invalid(`attachments[${i}].id`, 'must be a uuid');
      return { keepId: a.id };
    }
    if (typeof a.kind !== 'string' || typeof a.objectKey !== 'string' || typeof a.mimeType !== 'string' || typeof a.byteSize !== 'number') {
      throw invalid(`attachments[${i}]`, 'needs an id to keep, or kind, objectKey, mimeType and byteSize');
    }
    return {
      input: {
        kind: a.kind,
        objectKey: a.objectKey,
        mimeType: a.mimeType,
        byteSize: a.byteSize,
        checksumSha256: typeof a.checksumSha256 === 'string' ? a.checksumSha256 : null,
        originalName: typeof a.originalName === 'string' ? a.originalName : null,
        durationMs: typeof a.durationMs === 'number' ? a.durationMs : null,
        width: typeof a.width === 'number' ? a.width : null,
        height: typeof a.height === 'number' ? a.height : null,
        thumbnailObjectKey: typeof a.thumbnailObjectKey === 'string' ? a.thumbnailObjectKey : null,
      },
    };
  });
}
