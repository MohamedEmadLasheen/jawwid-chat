import { Body, Controller, Get, Param, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { SelfService } from '../platform/permissions/route-access';
import { GroupSubstitutionService } from './group-substitution.service';

/**
 * PD-61: substitute senders, per group and date range. Open to any signed-in staff member at the door (SelfService);
 * the service decides: the super admin, the group's manager, or the group's own supervisor for their own shift only.
 */
@Controller()
@UseFilters(CommErrorFilter)
export class GroupSubstitutionController {
  constructor(private readonly substitutions: GroupSubstitutionService) {}

  @SelfService()
  @Get('org/group-substitutions')
  list(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.substitutions.list(actorId, { conversationId });
  }

  @SelfService()
  @Get('org/group-substitutions/candidates')
  candidates(@ActorId() actorId: string, @Query('conversationId') conversationId?: string) {
    return this.substitutions.candidates(actorId, conversationId ?? '');
  }

  @SelfService()
  @Post('org/group-substitutions')
  start(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.substitutions.start(actorId, body ?? {});
  }

  @SelfService()
  @Post('org/group-substitutions/:id/end')
  end(@ActorId() actorId: string, @Param('id') id: string) {
    return this.substitutions.end(actorId, id);
  }
}
