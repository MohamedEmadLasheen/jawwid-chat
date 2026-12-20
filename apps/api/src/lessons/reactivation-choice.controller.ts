import { Body, Controller, Get, Param, Post, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { ReactivationChoiceService } from './reactivation-choice.service';

/**
 * A reactivated family waits for a supervisor's decision (owner, 2026-12-20): continue the old lessons or start a new
 * subscription. Who may decide is ReactivationChoiceService's (the child's regular-times authority).
 */
@Controller()
@UseFilters(CommErrorFilter)
export class ReactivationChoiceController {
  constructor(private readonly choice: ReactivationChoiceService) {}

  @Requires('schedule.view')
  @Get('reactivation-decisions')
  waiting(@ActorId() actorId: string) {
    return this.choice.waiting(actorId);
  }

  @Requires('schedule.manage')
  @Post('reactivation-decisions/:id/continue')
  continueOld(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.choice.continueOld(actorId, id, body ?? {});
  }

  @Requires('schedule.manage')
  @Post('reactivation-decisions/:id/new-subscription')
  startNew(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.choice.startNew(actorId, id, body ?? {});
  }
}
