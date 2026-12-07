import { Body, Controller, Get, Param, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { GroupSubstitutionService } from './group-substitution.service';

/** PD-61: substitute senders, per group and date range. Authority is decided in the service. */
@Controller()
@UseFilters(CommErrorFilter)
export class GroupSubstitutionController {
  constructor(private readonly substitutions: GroupSubstitutionService) {}

  @Requires('org.manage')
  @Get('org/group-substitutions')
  list(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.substitutions.list(actorId, { conversationId });
  }

  @Requires('org.manage')
  @Get('org/group-substitutions/candidates')
  candidates(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.substitutions.candidates(actorId, conversationId ?? '');
  }

  @Requires('org.manage')
  @Post('org/group-substitutions')
  start(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.substitutions.start(actorId, body ?? {});
  }

  @Requires('org.manage')
  @Post('org/group-substitutions/:id/end')
  end(@ActorId() actorId: string, @Param('id') id: string) {
    return this.substitutions.end(actorId, id);
  }
}
