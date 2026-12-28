import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActionScope, RateLimited } from '../../platform/auth/action-throttle.guard';
import { Requires } from '../../platform/permissions/route-access';
import { RequiresLegal } from '../../legal/requires-legal.decorator';
import { MessageDraftService } from '../drafts/message-draft.service';
import { ActorId } from './actor.decorator';
import { CommErrorFilter } from './http-exception.filter';

/**
 * PD-95: message drafts, for everyone who can chat (staff, teachers, parents). WHO SEES WHICH DRAFT is decided in the
 * service on every call; a route here never trusts a client to say whose draft it is.
 */
@Controller('message-drafts')
@UseFilters(CommErrorFilter)
export class MessageDraftController {
  constructor(private readonly drafts: MessageDraftService) {}

  /** The drafts the caller may see: `?conversationId=` for one chat, otherwise every chat of their list. */
  @Requires('chat.use')
  @Get()
  list(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.drafts.list(actorId, conversationId);
  }

  /** Save my own draft in a chat. `{ text?, attachments?, replyToMessageId?, visibility?, mentions?, baseRev? }`. */
  @Requires('chat.use')
  @RequiresLegal()
  @Put('conversation/:conversationId')
  saveOwn(@ActorId() actorId: string, @Param('conversationId') conversationId: string, @Body() body: Record<string, unknown>) {
    return this.drafts.saveOwn(actorId, conversationId, body ?? {});
  }

  /** Change a draft I may see (a colleague's shared staff draft). Same body as above. */
  @Requires('chat.use')
  @RequiresLegal()
  @Put('item/:id')
  saveItem(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.drafts.saveItem(actorId, id, body ?? {});
  }

  /** Remove it for everyone. `?rev=` is the revision the person saw. */
  @Requires('chat.use')
  @RequiresLegal()
  @Delete('item/:id')
  remove(@ActorId() actorId: string, @Param('id') id: string, @Query('rev') rev?: string) {
    return this.drafts.remove(actorId, id, rev);
  }

  /** Send it, once, as the caller, through the ordinary send checks. `{ rev? }`. */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('item/:id/send')
  @RateLimited(ActionScope.MESSAGE_SEND)
  send(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { rev?: number }) {
    return this.drafts.send(actorId, id, body?.rev);
  }
}
