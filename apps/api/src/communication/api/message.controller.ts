import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseFilters } from '@nestjs/common';
import { MessageService } from '../messages/message.service';
import { AttachmentService } from '../attachments/attachment.service';
import { ActionScope, RateLimited } from '../../platform/auth/action-throttle.guard';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';
import { CommError, CommErrorCode } from '../../platform/errors';
import { ReceiptState } from '../contracts/vocab';
import { Requires } from '../../platform/permissions/route-access';
import { RequiresLegal } from '../../legal/requires-legal.decorator';

@Controller('conversations/:conversationId/messages')
@UseFilters(CommErrorFilter)
export class MessageController {
  constructor(
    private readonly messages: MessageService,
    private readonly attachments: AttachmentService,
  ) {}

  /**
   * Paginate by seq, not by timestamp.
   * `before` walks backwards through history; `after` catches up after a
   * reconnect. Both are deterministic regardless of device clocks.
   */
  @Requires('chat.use')
  @Get()
  async list(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Query('before') before?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    return this.messages.list({
      conversationId,
      actorId,
      before,
      after,
      limit: limit !== undefined && limit !== '' ? Math.min(100, Math.max(1, Math.trunc(Number(limit)) || 50)) : undefined,
    });
  }

  /**
   * Send. Always pass clientMessageId: retrying with the same value returns the
   * original message instead of creating a duplicate.
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Post()
  @RateLimited(ActionScope.MESSAGE_SEND)
  async send(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Body()
    body: {
      type?: string;
      body?: string;
      visibility?: string;
      clientMessageId?: string;
      replyToMessageId?: string;
      requestedMode?: string;
      /** PD-61: 'supervisor' = under the responsible supervisor's name (management and supervisors only). */
      speakAs?: 'self' | 'supervisor';
      /** PD-90: `{ id }` sends a ready sticker, `{ create: true }` makes one of the attached WebP. */
      sticker?: { id?: string; create?: boolean };
      /** PD-36: `[{ start, length, actorId } | { start, length, role }]`, validated by MentionService. */
      mentions?: unknown;
      attachments?: Array<{
        kind: string;
        objectKey: string;
        mimeType: string;
        byteSize: number;
        checksumSha256?: string;
        originalName?: string;
        durationMs?: number;
        width?: number;
        height?: number;
        thumbnailObjectKey?: string;
      }>;
    },
  ) {
    // Bounded input: one message carries a handful of attachments, and the id is a short string.
    if ((body.attachments?.length ?? 0) > 10) throw new CommError(CommErrorCode.VALIDATION, 'at most 10 attachments per message', 400);
    if (body.clientMessageId !== undefined && (typeof body.clientMessageId !== 'string' || body.clientMessageId.length === 0 || body.clientMessageId.length > 100)) {
      throw new CommError(CommErrorCode.VALIDATION, 'clientMessageId must be a string of 1-100 characters', 400);
    }
    for (const a of body.attachments ?? []) {
      this.attachments.validate(a.kind, a.mimeType, a.byteSize, a.durationMs);
    }
    return this.messages.send({
      conversationId,
      senderId: actorId,
      type: body.type,
      body: body.body,
      visibility: body.visibility,
      clientMessageId: body.clientMessageId,
      replyToMessageId: body.replyToMessageId,
      requestedMode: body.requestedMode,
      speakAs: body.speakAs === 'supervisor' ? 'supervisor' : undefined,
      attachments: body.attachments,
      mentions: body.mentions,
      sticker: body.sticker && typeof body.sticker === 'object' ? { id: typeof body.sticker.id === 'string' ? body.sticker.id : undefined, create: body.sticker.create === true } : undefined,
    });
  }

  /**
   * Forward one or more messages of THIS conversation into up to ten others.
   * Each message must be readable here; each destination must be writable
   * (the ordinary send decision); media are copied, never shared by key.
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('forward')
  // The same budget as a send: forwarding is sending, and a separate one would
  // be a second, unmetered way to flood a thread.
  @RateLimited(ActionScope.MESSAGE_SEND)
  async forward(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { messageIds?: unknown; toConversationIds?: unknown; clientMessageIds?: unknown },
  ) {
    return this.messages.forward({
      actorId,
      conversationId,
      messageIds: body?.messageIds,
      toConversationIds: body?.toConversationIds,
      clientMessageIds: body?.clientMessageIds,
    });
  }

  /** Authorizes an upload before any object key exists. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('attachments/authorize')
  @RateLimited(ActionScope.ATTACHMENT_UPLOAD)
  async authorizeUpload(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { kind: string; mimeType: string; byteSize: number; visibility?: string },
  ) {
    return this.attachments.authorizeUpload({
      conversationId,
      actorId,
      kind: body.kind,
      mimeType: body.mimeType,
      byteSize: body.byteSize,
      visibility: body.visibility,
    });
  }

  @RateLimited(ActionScope.RECEIPT_CURSOR)
  @Requires('chat.use')
  @Post('read')
  async markRead(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { upToSeq: string },
  ) {
    await this.messages.markReadUpTo(conversationId, actorId, body.upToSeq);
    return { ok: true };
  }

  /**
   * PD-37: this caller's devices have the conversation up to `upToSeq`. The
   * cursor form of the delivery receipt -- one call per page or per incoming
   * message, never one per message id. Forward-only; the authors' ticks go grey
   * ✓✓ through `message.status`.
   */
  @RateLimited(ActionScope.RECEIPT_CURSOR)
  @Requires('chat.use')
  @Post('delivered')
  async markDelivered(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Body() body: { upToSeq: string },
  ) {
    await this.messages.markDeliveredUpTo(conversationId, actorId, body?.upToSeq);
    return { ok: true };
  }

  /** Search this chat's messages; only what the caller may read. */
  @Requires('chat.use')
  @Get('search')
  search(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Query('q') q?: string,
    @Query('before') before?: string,
    @Query('kind') kind?: string,
    @Query('since') since?: string,
    @Query('until') until?: string,
  ) {
    return this.messages.search({ actorId, conversationId, q, before, kind, since, until });
  }

  /** Jump to a date: the first message the caller may see from `since` on (null when none). */
  @Requires('chat.use')
  @Get('first-from')
  async firstFrom(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Query('since') since?: string,
  ) {
    return { message: await this.messages.firstFrom({ actorId, conversationId, since }) };
  }

  /** The conversation's pinned messages (at most three) as this viewer may see them. */
  @Requires('chat.use')
  @Get('pins')
  async pins(@ActorId() actorId: string, @Param('conversationId') conversationId: string) {
    return this.messages.pins(conversationId, actorId);
  }

  @Requires('chat.use')
  @Get('unread')
  async unread(@ActorId() actorId: string, @Param('conversationId') conversationId: string) {
    return { unread: await this.messages.unreadCount(conversationId, actorId) };
  }

  /**
   * PD-37: Message info -- who read this message and when. Only its author or
   * staff; countable readers only. The message page itself carries no
   * per-recipient read state.
   */
  @Requires('chat.use')
  @Get(':messageId/info')
  info(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Param('messageId') messageId: string,
  ) {
    return this.messages.info(conversationId, messageId, actorId);
  }

  @Requires('chat.use')
  @Post(':messageId/delivered')
  async delivered(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    const updated = await this.messages.markState([messageId], actorId, ReceiptState.DELIVERED);
    return { updated };
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post(':messageId/reactions')
  async react(
    @ActorId() actorId: string,
    @Param('messageId') messageId: string,
    @Body() body: { emoji: string },
  ) {
    await this.messages.react(messageId, actorId, body.emoji);
    return { ok: true };
  }

  @Requires('chat.use')
  @Delete(':messageId/reactions')
  async unreact(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.unreact(messageId, actorId);
    return { ok: true };
  }

  /** A private bookmark; nobody else ever sees it. */
  @Requires('chat.use')
  @Post(':messageId/star')
  async star(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.star(messageId, actorId);
    return { ok: true };
  }

  @Requires('chat.use')
  @Delete(':messageId/star')
  async unstar(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.unstar(messageId, actorId);
    return { ok: true };
  }

  /** Pinned for everyone here; anyone who may write may pin. A fourth replaces the oldest. */
  @Requires('chat.use')
  @Post(':messageId/pin')
  async pin(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.pin(messageId, actorId);
    return { ok: true };
  }

  @Requires('chat.use')
  @Delete(':messageId/pin')
  async unpin(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.unpin(messageId, actorId);
    return { ok: true };
  }

  /** Delete for me. The message stays intact for everyone else. */
  @Requires('chat.use')
  @Delete(':messageId/me')
  async deleteForMe(@ActorId() actorId: string, @Param('messageId') messageId: string) {
    await this.messages.deleteForMe(messageId, actorId);
    return { ok: true };
  }

  /**
   * Edit: the author rewrites their own text message within the edit window.
   * Returns the message as it now reads; the previous wording is kept server
   * side. See MessageService.edit for what may be edited.
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Patch(':messageId')
  async edit(
    @ActorId() actorId: string,
    @Param('conversationId') conversationId: string,
    @Param('messageId') messageId: string,
    @Body() body: { body?: unknown },
  ) {
    return this.messages.edit(messageId, actorId, body?.body, conversationId);
  }

  /** Delete for everyone. Author within the window, or a manager. */
  @Requires('chat.use')
  @Delete(':messageId')
  async deleteForEveryone(
    @ActorId() actorId: string,
    @Param('messageId') messageId: string,
    @Query('reason') reason = 'deleted by author',
  ) {
    await this.messages.deleteForEveryone(messageId, actorId, reason);
    return { ok: true };
  }
}
