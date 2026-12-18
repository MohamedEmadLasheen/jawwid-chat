import { Body, Controller, Get, HttpCode, Param, Post, Put, UseFilters } from '@nestjs/common';
import { CurrentActor } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import type { Actor } from '../platform/types';
import { CommError, CommErrorCode } from '../platform/errors';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ShieldService } from './shield.service';
import { MessageService } from '../communication/messages/message.service';

/** PD-80. Every route re-checks who the caller is in the service: management of the organization, or the super admin. */
@Controller()
@UseFilters(CommErrorFilter)
export class ShieldController {
  constructor(
    private readonly shield: ShieldService,
    private readonly messages: MessageService,
  ) {}

  /** Read-only view of a held message and the 10 messages before it, for any deciding manager (member of the chat or not). */
  @Requires('chat.use')
  @Get('conversations/:conversationId/messages/:messageId/shield-view')
  view(@CurrentActor() actor: Actor, @Param('conversationId') conversationId: string, @Param('messageId') messageId: string) {
    return this.messages.shieldView(actor.actorId, conversationId, messageId);
  }

  /** First decision wins; a second one is a 409 COMM.SHIELD_DECIDED. */
  @Requires('chat.use')
  @RequiresLegal()
  @HttpCode(200)
  @Post('conversations/:conversationId/messages/:messageId/shield-decision')
  decide(
    @CurrentActor() actor: Actor,
    @Param('conversationId') conversationId: string,
    @Param('messageId') messageId: string,
    @Body() body: { decision?: unknown },
  ) {
    return this.shield.decide(actor, conversationId, messageId, body?.decision);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('conversations/:conversationId/lesson-link')
  setLessonLink(@CurrentActor() actor: Actor, @Param('conversationId') conversationId: string, @Body() body: { url?: unknown }) {
    return this.shield.setLessonLinkOverride(actor, conversationId, body?.url);
  }

  @Requires('chat.use')
  @Get('org-settings/contact-shield')
  async settings(@CurrentActor() actor: Actor) {
    if (actor.kind !== ActorKind.STAFF || actor.staffRole !== StaffRole.SUPER_ADMIN || !actor.organizationId) {
      throw new CommError(CommErrorCode.SHIELD_FORBIDDEN, 'only the super admin reads the contact shield settings');
    }
    return this.shield.settings(actor.organizationId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('org-settings/contact-shield')
  save(@CurrentActor() actor: Actor, @Body() body: { mode?: unknown; allowlist?: unknown; lessonLink?: unknown }) {
    return this.shield.saveSettings(actor, body ?? {});
  }
}
