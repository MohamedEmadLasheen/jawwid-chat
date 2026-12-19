import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, ScheduledMessage } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { CommError, CommErrorCode } from '../platform/errors';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { MessageService, type AttachmentInput } from '../communication/messages/message.service';
import { AttachmentService } from '../communication/attachments/attachment.service';
import { NotificationService } from '../communication/notifications/notification.service';
import { messageTooLong } from '../communication/messages/message-length';
import { ActorKind, MessageType, Moderation, Visibility } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, canonicalZone } from '../platform/time-zone';
import { afterQuietHours } from './scheduled-message-time';

/** How far ahead a message may be scheduled. */
const MAX_LEAD_MS = 180 * 24 * 60 * 60_000;
/** A time this far in the past is clock skew, not a request for a past time. */
const PAST_TOLERANCE_MS = 60_000;
/** A message this late (the worker was down) is not sent: "see you at 5" arriving at 11 is worse than not arriving. */
export const MISSED_AFTER_MS = 6 * 60 * 60_000;
/** A claim this old belongs to a worker that died; the message is put back (its client id makes a re-send safe). */
const STUCK_AFTER_MS = 5 * 60_000;
/** Waiting messages one person may hold. */
const MAX_PENDING_PER_AUTHOR = 50;
/** Transient failures (the database was busy) are retried this many times before the author is told. */
const MAX_ATTEMPTS = 5;
const SWEEP_BATCH = 50;
/** Failed messages stay in the author's list this long, so they see why and can dismiss them. */
const FAILED_VISIBLE_MS = 7 * 24 * 60 * 60_000;

const SENDABLE_TYPES: readonly string[] = [MessageType.TEXT, MessageType.IMAGE, MessageType.VIDEO, MessageType.VOICE, MessageType.FILE];

/** `held`: the send happened but the contact shield is holding the message for review, so its author is never told it was sent. */
export type ScheduledMessageStatus = 'pending' | 'sending' | 'sent' | 'held' | 'cancelled' | 'failed';

/** Recorded in `failure_code` of a row whose message was sent and then held by the shield (the row stays `sent`: its constraint needs the message id). */
export const SHIELD_HELD_MARK = 'SHIELD_HELD';

export interface ScheduledMessageDto {
  id: string;
  conversationId: string;
  type: string;
  body: string | null;
  /** Names and kinds only; object keys stay on the server. */
  attachments: Array<{ kind: string; originalName: string | null; mimeType: string; byteSize: number }>;
  replyToMessageId: string | null;
  sendAt: string;
  /** When the server will send it: after `sendAt` only if quiet hours were respected. */
  dueAt: string;
  respectQuietHours: boolean;
  status: ScheduledMessageStatus;
  failureCode: string | null;
  sentMessageId: string | null;
  createdAt: string;
}

const invalid = (field: string, why: string) => new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);
const notFound = () => new CommError(CommErrorCode.SCHEDULED_MESSAGE_NOT_FOUND, 'scheduled message not found', 404);
const notPending = () =>
  new CommError(CommErrorCode.SCHEDULED_MESSAGE_NOT_PENDING, 'this message is no longer waiting to be sent', 409);

/**
 * PD-81: "send later" for staff and teachers.
 *
 * A scheduled message is a DRAFT the server holds, never a message and never a grant. At its time the worker sends it
 * through MessageService.send as its author -- the one send path -- so membership, the contact-sharing filter,
 * notifications, ticks and every rule added to a send later apply at that moment, decided from scratch. Nothing about
 * the send is decided or copied here.
 *
 *   - only staff and teachers hold one (the service refuses a parent or student on every route, before anything else);
 *   - a person sees and changes only their own;
 *   - exactly-once: the row is claimed by a conditional update, and the send carries a client id derived from the row,
 *     so a worker that died after sending but before recording finds the same message again instead of making a second;
 *   - a refusal at send time (the chat closed, the author left, a filter) fails the row and tells the author.
 */
@Injectable()
export class ScheduledMessageService {
  private readonly log = new Logger('ScheduledMessages');

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly messages: MessageService,
    private readonly attachments: AttachmentService,
    private readonly notifications: NotificationService,
    private readonly config: AppConfigService,
  ) {}

  async create(actorId: string, body: Record<string, unknown>): Promise<ScheduledMessageDto> {
    const actor = await this.requireScheduler(actorId);
    const conversationId = body.conversationId;
    if (!isUuid(conversationId)) throw invalid('conversationId', 'must be a uuid');
    const sendAt = parseSendAt(body.sendAt);

    const type = body.type === undefined ? MessageType.TEXT : body.type;
    if (typeof type !== 'string' || !SENDABLE_TYPES.includes(type)) throw invalid('type', 'must be text, image, video, voice or file');
    const text = parseBody(body.body);
    const atts = parseAttachments(body.attachments);
    if (!text && atts.length === 0) throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'a message needs text or an attachment', 400);
    if (type !== MessageType.TEXT && atts.length === 0) {
      throw new CommError(CommErrorCode.EMPTY_MESSAGE, `a ${type} message requires at least one attachment`, 400);
    }
    if (type === MessageType.TEXT && !text) throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'a text message requires a body', 400);
    const visibility = body.visibility === undefined ? Visibility.CUSTOMER : body.visibility;
    if (visibility !== Visibility.CUSTOMER && visibility !== Visibility.INTERNAL) throw invalid('visibility', 'must be customer or internal');
    if (body.speakAs !== undefined && body.speakAs !== 'self' && body.speakAs !== 'supervisor') throw invalid('speakAs', 'must be self or supervisor');
    const replyTo = body.replyToMessageId;
    if (replyTo !== undefined && replyTo !== null && !isUuid(replyTo)) throw invalid('replyToMessageId', 'must be a uuid');
    if (body.mentions !== undefined && body.mentions !== null && !Array.isArray(body.mentions)) throw invalid('mentions', 'must be a list');
    const respect = parseBool(body.respectQuietHours, 'respectQuietHours') ?? false;

    // Refused early, as a send here would be (not a member, archived, silenced...). ADVISORY: the send decides again.
    const conv = await this.conversations.requireConversation(conversationId);
    const may = await this.messages.mayPostNow(actor.actorId, conv.id, visibility);
    if (!may.allowed) throw new CommError(may.code, may.reason, 403);
    for (const a of atts) this.attachments.validate(a.kind, a.mimeType, a.byteSize, a.durationMs);
    this.attachments.assertAttachmentsBelongTo(conv.id, atts);
    await this.attachments.assertUploaded(atts);

    const waiting = await this.prisma.scheduledMessage.count({ where: { authorId: actor.actorId, status: { in: ['pending', 'sending'] } } });
    if (waiting >= MAX_PENDING_PER_AUTHOR) throw invalid('sendAt', `at most ${MAX_PENDING_PER_AUTHOR} messages may wait to be sent`);

    const dueAt = await this.dueAt(sendAt, respect);
    const row = await this.prisma.scheduledMessage.create({
      data: {
        organizationId: conv.organizationId,
        conversationId: conv.id,
        authorId: actor.actorId,
        authorKind: actor.kind,
        type,
        body: text,
        visibility,
        speakAs: body.speakAs === 'supervisor' ? 'supervisor' : null,
        replyToMessageId: typeof replyTo === 'string' ? replyTo : null,
        attachments: atts as unknown as Prisma.InputJsonValue,
        mentions: Array.isArray(body.mentions) ? (body.mentions as Prisma.InputJsonValue) : undefined,
        sendAt,
        respectQuietHours: respect,
        dueAt,
      },
    });
    return toDto(row);
  }

  async list(actorId: string, conversationId: unknown): Promise<{ items: ScheduledMessageDto[] }> {
    const actor = await this.requireScheduler(actorId);
    if (!isUuid(conversationId)) throw invalid('conversationId', 'must be a uuid');
    const now = Date.now();
    const rows = await this.prisma.scheduledMessage.findMany({
      where: {
        conversationId,
        authorId: actor.actorId,
        OR: [{ status: { in: ['pending', 'sending'] } }, { status: 'failed', updatedAt: { gt: new Date(now - FAILED_VISIBLE_MS) } }],
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      take: 100,
    });
    return { items: rows.map(toDto) };
  }

  /** The author changes the text, the time or the quiet-hours choice of a message that is still waiting. */
  async edit(actorId: string, id: string, body: Record<string, unknown>): Promise<ScheduledMessageDto> {
    const actor = await this.requireScheduler(actorId);
    const row = await this.own(actor, id);
    if (row.status !== 'pending') throw notPending();

    const data: Prisma.ScheduledMessageUpdateManyMutationInput = {};
    let sendAt = row.sendAt;
    if (body.sendAt !== undefined) {
      sendAt = parseSendAt(body.sendAt);
      data.sendAt = sendAt;
    }
    let respect = row.respectQuietHours;
    if (body.respectQuietHours !== undefined) {
      respect = parseBool(body.respectQuietHours, 'respectQuietHours') ?? false;
      data.respectQuietHours = respect;
    }
    if (body.body !== undefined) {
      const text = parseBody(body.body);
      const hasAttachments = Array.isArray(row.attachments) && row.attachments.length > 0;
      if (!text && !hasAttachments) throw new CommError(CommErrorCode.EMPTY_MESSAGE, 'a message needs text or an attachment', 400);
      data.body = text;
    }
    data.dueAt = await this.dueAt(sendAt, respect);

    const changed = await this.prisma.scheduledMessage.updateMany({ where: { id: row.id, status: 'pending' }, data });
    if (changed.count === 0) throw notPending();
    return toDto(await this.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } }));
  }

  /** Cancel a waiting message, or dismiss a failed one. Idempotent for one already cancelled. */
  async cancel(actorId: string, id: string): Promise<ScheduledMessageDto> {
    const actor = await this.requireScheduler(actorId);
    const row = await this.own(actor, id);
    if (row.status === 'cancelled') return toDto(row);
    const changed = await this.prisma.scheduledMessage.updateMany({
      where: { id: row.id, status: { in: ['pending', 'failed'] } },
      data: { status: 'cancelled', cancelledAt: new Date() },
    });
    if (changed.count === 0) throw notPending();
    return toDto(await this.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } }));
  }

  /**
   * Send it now through the ordinary path. A refusal (the chat closed, a filter) is returned to the caller as the
   * error a normal send would give, and the message keeps waiting so the author can edit or cancel it.
   */
  async sendNow(actorId: string, id: string): Promise<ScheduledMessageDto> {
    const actor = await this.requireScheduler(actorId);
    const row = await this.own(actor, id);
    if (row.status !== 'pending') throw notPending();
    const done = await this.process(row, 'manual');
    if (!done) throw notPending();
    return toDto(done);
  }

  /**
   * THE WORKER'S SWEEP: send every message whose time has come.
   *
   * Claimed one by one with a conditional update, so replicas running this together send each once; the send itself
   * is keyed by the row (client id), so even a crash between the send and its record cannot make a second message.
   */
  async sendDue(now = new Date()): Promise<number> {
    await this.prisma.scheduledMessage.updateMany({
      where: { status: 'sending', claimedAt: { lt: new Date(now.getTime() - STUCK_AFTER_MS) } },
      data: { status: 'pending' },
    });
    const due = await this.prisma.scheduledMessage.findMany({
      where: { status: 'pending', dueAt: { lte: now } },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      take: SWEEP_BATCH,
    });
    let sent = 0;
    for (const row of due) {
      try {
        const done = await this.process(row, 'worker', now);
        if (done?.status === 'sent') sent += 1;
      } catch (e) {
        this.log.warn(`scheduled message ${row.id} sweep error: ${e instanceof Error ? e.name : 'error'}`);
      }
    }
    return sent;
  }

  // -------------------------------------------------------------------------

  private async process(row: ScheduledMessage, by: 'manual' | 'worker', now = new Date()): Promise<ScheduledMessage | null> {
    const claimed = await this.prisma.scheduledMessage.updateMany({
      where: { id: row.id, status: 'pending' },
      data: { status: 'sending', claimedAt: now, attempts: { increment: 1 } },
    });
    if (claimed.count === 0) return null;
    const fresh = await this.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } });

    // A worker that was down for hours does not send it late.
    if (by === 'worker' && now.getTime() - fresh.dueAt.getTime() > MISSED_AFTER_MS) {
      return this.fail(fresh, CommErrorCode.SCHEDULED_MESSAGE_MISSED);
    }
    try {
      const message = await this.messages.send({
        conversationId: fresh.conversationId,
        senderId: fresh.authorId,
        type: fresh.type,
        body: fresh.body,
        visibility: fresh.visibility,
        // One send per row, whatever happens to the worker.
        clientMessageId: `scheduled:${fresh.id}`,
        replyToMessageId: fresh.replyToMessageId,
        speakAs: fresh.speakAs === 'supervisor' ? 'supervisor' : undefined,
        attachments: fresh.attachments as unknown as AttachmentInput[],
        mentions: fresh.mentions ?? undefined,
      });
      return await this.prisma.scheduledMessage.update({
        where: { id: fresh.id },
        data: { status: 'sent', sentMessageId: message.id, sentAt: new Date(), failureCode: message.moderation === Moderation.PENDING ? SHIELD_HELD_MARK : null },
      });
    } catch (e) {
      const code = e instanceof CommError ? e.code : null;
      const transient = code === null || code === CommErrorCode.DATABASE_UNAVAILABLE;
      if (by === 'manual') {
        // The author is looking at it: tell them, and keep it waiting.
        await this.prisma.scheduledMessage.update({ where: { id: fresh.id }, data: { status: 'pending', attempts: { decrement: 1 } } });
        throw e;
      }
      if (transient && fresh.attempts < MAX_ATTEMPTS) {
        const retryAt = new Date(now.getTime() + 60_000 * fresh.attempts);
        await this.prisma.scheduledMessage.update({ where: { id: fresh.id }, data: { status: 'pending', dueAt: retryAt } });
        return null;
      }
      this.log.warn(`scheduled message ${fresh.id} not sent: ${code ?? (e instanceof Error ? e.name : 'error')}`);
      return this.fail(fresh, code ?? CommErrorCode.DATABASE_UNAVAILABLE);
    }
  }

  /** Not sent, for good: the row says why and its author is told. */
  private async fail(row: ScheduledMessage, code: string): Promise<ScheduledMessage> {
    const failed = await this.prisma.scheduledMessage.update({ where: { id: row.id }, data: { status: 'failed', failureCode: code } });
    try {
      const author = await this.conversations.requireActor(row.authorId).catch(() => null);
      if (author?.isActive) {
        await this.notifications.scheduleByRule('scheduled_message_failed', {
          recipientId: row.authorId,
          dedupeKey: `scheduled_message_failed:${row.id}`,
          locale: author.locale,
          conversationId: row.conversationId,
          variables: {},
        });
      }
    } catch (e) {
      this.log.warn(`scheduled message ${row.id}: the failure notice was not scheduled: ${e instanceof Error ? e.name : 'error'}`);
    }
    return failed;
  }

  /** When the worker sends: the chosen time, or the end of the chat quiet hours if it falls inside them and the author asked. */
  private async dueAt(sendAt: Date, respectQuietHours: boolean): Promise<Date> {
    if (!respectQuietHours) return sendAt;
    const [start, end, zone] = await Promise.all([
      this.config.get('notification.chat.quiet_hours.default_start_minute'),
      this.config.get('notification.chat.quiet_hours.default_end_minute'),
      this.config.get('stats.zone'),
    ]);
    return afterQuietHours(sendAt, Number(start), Number(end), canonicalZone(zone) ?? ACADEMY_ZONE);
  }

  /** Staff and teachers only. Everyone else is refused before anything else is looked at. */
  private async requireScheduler(actorId: string): Promise<Actor> {
    const actor = await this.conversations.requireActor(actorId);
    if (!actor.isActive) throw new CommError(CommErrorCode.ACTOR_INACTIVE, 'actor is inactive', 403);
    if (actor.kind !== ActorKind.STAFF && actor.kind !== ActorKind.TEACHER) {
      throw new CommError(CommErrorCode.SCHEDULED_MESSAGE_DENIED, 'only staff and teachers may schedule a message', 403);
    }
    return actor;
  }

  /** The caller's own row; someone else's is answered as an unknown one. */
  private async own(actor: Actor, id: string): Promise<ScheduledMessage> {
    if (!isUuid(id)) throw notFound();
    const row = await this.prisma.scheduledMessage.findUnique({ where: { id } });
    if (!row || row.authorId !== actor.actorId) throw notFound();
    return row;
  }
}

function toDto(row: ScheduledMessage): ScheduledMessageDto {
  const atts = Array.isArray(row.attachments) ? (row.attachments as unknown as AttachmentInput[]) : [];
  return {
    id: row.id,
    conversationId: row.conversationId,
    type: row.type,
    body: row.body,
    attachments: atts.map((a) => ({ kind: a.kind, originalName: a.originalName ?? null, mimeType: a.mimeType, byteSize: a.byteSize })),
    replyToMessageId: row.replyToMessageId,
    sendAt: row.sendAt.toISOString(),
    dueAt: row.dueAt.toISOString(),
    respectQuietHours: row.respectQuietHours,
    status: row.status === 'sent' && row.failureCode === SHIELD_HELD_MARK ? 'held' : (row.status as ScheduledMessageStatus),
    failureCode: row.failureCode === SHIELD_HELD_MARK ? null : row.failureCode,
    sentMessageId: row.sentMessageId,
    createdAt: row.createdAt.toISOString(),
  };
}

function parseSendAt(value: unknown): Date {
  if (typeof value !== 'string') throw invalid('sendAt', 'is required');
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw invalid('sendAt', 'must be an ISO-8601 instant');
  const now = Date.now();
  if (at.getTime() < now - PAST_TOLERANCE_MS) throw invalid('sendAt', 'is in the past');
  if (at.getTime() > now + MAX_LEAD_MS) throw invalid('sendAt', 'is more than 180 days ahead');
  return at;
}

function parseBody(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid('body', 'must be a string');
  if (messageTooLong(value)) throw new CommError(CommErrorCode.MESSAGE_TOO_LONG, 'the message is too long', 400);
  return value.trim().length === 0 ? null : value;
}

function parseBool(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw invalid(field, 'must be true or false');
  return value;
}

function parseAttachments(value: unknown): AttachmentInput[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('attachments', 'must be a list');
  if (value.length > 10) throw invalid('attachments', 'at most 10 attachments per message');
  return value.map((raw, i) => {
    const a = raw as Record<string, unknown>;
    if (!a || typeof a !== 'object') throw invalid(`attachments[${i}]`, 'must be an object');
    if (typeof a.kind !== 'string' || typeof a.objectKey !== 'string' || typeof a.mimeType !== 'string' || typeof a.byteSize !== 'number') {
      throw invalid(`attachments[${i}]`, 'needs kind, objectKey, mimeType and byteSize');
    }
    return {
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
    };
  });
}
