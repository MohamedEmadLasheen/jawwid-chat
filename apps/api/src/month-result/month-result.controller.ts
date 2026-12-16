import { Body, Controller, Get, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { MonthResultService } from './month-result.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/** PD-75 phase 5 `/month-result`. `@Requires('org.view')` is only the staff layer; MonthResultService serves the finance owner alone (404 otherwise). */
@Controller('month-result')
@UseFilters(CommErrorFilter)
export class MonthResultController {
  constructor(private readonly monthResult: MonthResultService) {}

  @Requires('org.view')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.monthResult.access(actorId);
  }

  @Requires('org.view')
  @Get()
  result(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.monthResult.result(actorId, month);
  }

  @Requires('org.view')
  @Get('salaries')
  salaries(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.monthResult.salaries(actorId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('salaries')
  setSalaries(@ActorId() actorId: string, @Body() body: unknown) {
    return this.monthResult.setSalaries(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('close')
  close(@ActorId() actorId: string, @Body() body: unknown) {
    return this.monthResult.closeMonth(actorId, obj(body));
  }
}
