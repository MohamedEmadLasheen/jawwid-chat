import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { ActionScope, RateLimited } from '../platform/auth/action-throttle.guard';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { ScheduledMessageService } from './scheduled-message.service';

/**
 * PD-79: "send later". Staff and teachers only: the service refuses every other caller on every route, so a parent
 * learns nothing of the feature (a refusal, not an empty list).
 */
@Controller('scheduled-messages')
@UseFilters(CommErrorFilter)
export class ScheduledMessageController {
  constructor(private readonly scheduled: ScheduledMessageService) {}

  /**
   * `{ conversationId, sendAt, body?, type?, attachments?, replyToMessageId?, visibility?, speakAs?, mentions?,
   *   respectQuietHours? }`. `sendAt` is an ISO-8601 instant (the client shows Cairo time; the server stores UTC).
   */
  @Requires('chat.use')
  @RequiresLegal()
  @Post()
  @RateLimited(ActionScope.MESSAGE_SEND)
  create(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.scheduled.create(actorId, body ?? {});
  }

  /** The caller's own scheduled messages in one chat: waiting ones, and failed ones until they dismiss them. */
  @Requires('chat.use')
  @Get()
  list(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.scheduled.list(actorId, conversationId);
  }

  /** `{ body?, sendAt?, respectQuietHours? }` -- only while it is waiting. */
  @Requires('chat.use')
  @RequiresLegal()
  @Patch(':id')
  edit(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.scheduled.edit(actorId, id, body ?? {});
  }

  /** Send it now, through the ordinary send path; a refusal is returned to the caller and the message keeps waiting. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post(':id/send-now')
  @RateLimited(ActionScope.MESSAGE_SEND)
  sendNow(@ActorId() actorId: string, @Param('id') id: string) {
    return this.scheduled.sendNow(actorId, id);
  }

  /** Cancel a waiting message, or dismiss a failed one. */
  @Requires('chat.use')
  @Delete(':id')
  cancel(@ActorId() actorId: string, @Param('id') id: string) {
    return this.scheduled.cancel(actorId, id);
  }
}
