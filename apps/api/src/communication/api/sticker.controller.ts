import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { ActorId } from './actor.decorator';
import { Requires } from '../../platform/permissions/route-access';
import { ActionScope, RateLimited } from '../../platform/auth/action-throttle.guard';
import { RequiresLegal } from '../../legal/requires-legal.decorator';
import { CommError, CommErrorCode } from '../../platform/errors';
import { MessageService } from '../messages/message.service';
import { StickerService } from '../stickers/sticker.service';
import { StickerVideoService } from '../stickers/sticker-video.service';

/**
 * PD-90: the sticker lists of the signed-in account (they follow it to a new phone and to the web), the library by
 * section, favourites, My stickers and "save this received sticker". Sending and creating go through the ordinary
 * `POST /conversations/:id/messages` with `sticker`, so the contact shield and every send rule apply unchanged.
 */
@Controller('stickers')
export class StickerController {
  constructor(
    private readonly stickers: StickerService,
    private readonly messages: MessageService,
    private readonly clips: StickerVideoService,
  ) {}

  /** Favourites, most used, My stickers and the library's sections. `enabled: false` hides the button. */
  @Requires('chat.use')
  @Get('home')
  home(@ActorId() actorId: string) {
    return this.stickers.home(actorId);
  }

  /** One library section, in its order (opened lazily, so hundreds of stickers open fast). */
  @Requires('chat.use')
  @Get('library/:sectionId')
  section(@ActorId() actorId: string, @Param('sectionId') sectionId: string) {
    return this.stickers.section(actorId, sectionId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post(':stickerId/favourite')
  @RateLimited(ActionScope.MESSAGE_SEND)
  async favourite(@ActorId() actorId: string, @Param('stickerId') stickerId: string) {
    await this.stickers.favourite(actorId, stickerId, true);
    return { ok: true };
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete(':stickerId/favourite')
  @RateLimited(ActionScope.MESSAGE_SEND)
  async unfavourite(@ActorId() actorId: string, @Param('stickerId') stickerId: string) {
    await this.stickers.favourite(actorId, stickerId, false);
    return { ok: true };
  }

  /**
   * PD-90 PR 5: make a sticker clip from an uploaded video. The original (a normal authorized video upload into this chat) is
   * cut at `startMs` for up to 6 s, written as the one clip format with no metadata, and removed. Returns the clip to send with
   * the poster as `sticker: { create: true }`. CPU work: limited to two at a time, each stopped after 40 s.
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('video')
  @RateLimited(ActionScope.MESSAGE_SEND)
  async makeVideo(
    @ActorId() actorId: string,
    @Body() body: { conversationId?: string; objectKey?: string; startMs?: number; overlayObjectKey?: string | null },
  ) {
    if (typeof body?.conversationId !== 'string' || typeof body?.objectKey !== 'string') {
      throw new CommError(CommErrorCode.VALIDATION, 'conversationId and objectKey are required', 400);
    }
    return this.clips.convert(actorId, {
      conversationId: body.conversationId,
      objectKey: body.objectKey,
      startMs: body.startMs ?? 0,
      overlayObjectKey: typeof body.overlayObjectKey === 'string' ? body.overlayObjectKey : null,
    });
  }

  /** "حفظ الستيكر": save a sticker received in a chat into My stickers. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('save')
  @RateLimited(ActionScope.MESSAGE_SEND)
  async save(@ActorId() actorId: string, @Body() body: { messageId?: string }) {
    if (typeof body?.messageId !== 'string') throw new CommError(CommErrorCode.VALIDATION, 'messageId is required', 400);
    const source = await this.messages.stickerSource(body.messageId, actorId);
    return this.stickers.saveReceived(actorId, source);
  }

  /** Remove from My stickers (messages already sent are untouched). */
  @Requires('chat.use')
  @RequiresLegal()
  @Delete(':stickerId')
  @RateLimited(ActionScope.MESSAGE_SEND)
  async remove(@ActorId() actorId: string, @Param('stickerId') stickerId: string) {
    await this.stickers.removeMine(actorId, stickerId);
    return { ok: true };
  }
}
