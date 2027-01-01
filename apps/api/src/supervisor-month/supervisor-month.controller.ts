import { Controller, Get, Param, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { SupervisorMonthService } from './supervisor-month.service';

/**
 * PD-103 `/supervisor-month`: money and students per supervisor, per month. `@Requires('org.view')` is only the staff layer in front;
 * SupervisorMonthService decides on every route (the super admin everyone, a department manager their own supervisors, 404 otherwise).
 */
@Controller('supervisor-month')
@UseFilters(CommErrorFilter)
export class SupervisorMonthController {
  constructor(private readonly service: SupervisorMonthService) {}

  @Requires('org.view')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.service.access(actorId);
  }

  @Requires('org.view')
  @Get()
  list(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.service.list(actorId, month);
  }

  @Requires('org.view')
  @Get(':staffId')
  detail(@ActorId() actorId: string, @Param('staffId') staffId: string, @Query('month') month?: string) {
    return this.service.detail(actorId, staffId, month);
  }
}
