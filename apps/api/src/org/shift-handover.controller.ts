import { Body, Controller, Get, Param, Post, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { SelfService } from '../platform/permissions/route-access';
import { ShiftHandoverService } from './shift-handover.service';

/**
 * Shift handover: a primary supervisor's chats held by a substitute, with no dates. Open to any signed-in staff member at
 * the door (SelfService); the service decides: the operations manager over the primary, or the primary for her own chats.
 */
@Controller()
@UseFilters(CommErrorFilter)
export class ShiftHandoverController {
  constructor(private readonly handovers: ShiftHandoverService) {}

  @SelfService()
  @Get('org/shift-handovers')
  list(@ActorId() actorId: string) {
    return this.handovers.list(actorId);
  }

  @SelfService()
  @Get('org/shift-handovers/candidates')
  candidates(@ActorId() actorId: string) {
    return this.handovers.candidates(actorId);
  }

  @SelfService()
  @Post('org/shift-handovers')
  start(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.handovers.start(actorId, body ?? {});
  }

  @SelfService()
  @Post('org/shift-handovers/:id/end')
  async end(@ActorId() actorId: string, @Param('id') id: string) {
    await this.handovers.end(actorId, id);
    return { ok: true };
  }
}
