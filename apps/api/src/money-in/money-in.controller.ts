import { Body, Controller, Get, Param, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { MoneyInService } from './money-in.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-75 phase 3 `/money-in`: the money-in list, the tag, the charges that need matching and the customer breakdown.
 * `@Requires('org.view')` is only the staff layer in front; MoneyInService decides on every route (the feature list, then the
 * finance scope: the super admin every department, a department manager their own, nobody else; 404 when it is not theirs).
 */
@Controller('money-in')
@UseFilters(CommErrorFilter)
export class MoneyInController {
  constructor(private readonly moneyIn: MoneyInService) {}

  @Requires('org.view')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.moneyIn.access(actorId);
  }

  @Requires('org.view')
  @Get()
  list(@ActorId() actorId: string, @Query('month') month?: string, @Query('department') department?: string, @Query('method') method?: string, @Query('currency') currency?: string) {
    return this.moneyIn.list(actorId, { month, department, method, currency });
  }

  @Requires('org.view')
  @Get('customer-breakdown')
  breakdown(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.moneyIn.customerBreakdown(actorId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('bands')
  bands(@ActorId() actorId: string, @Body() body: unknown) {
    return this.moneyIn.setBands(actorId, obj(body));
  }

  @Requires('org.view')
  @Get('unmatched')
  unmatched(@ActorId() actorId: string) {
    return this.moneyIn.unmatched(actorId);
  }

  @Requires('org.view')
  @Get('families')
  families(@ActorId() actorId: string, @Query('q') q?: string) {
    return this.moneyIn.families(actorId, q);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('unmatched/:id/match')
  match(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.moneyIn.match(actorId, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('unmatched/:id/ignore')
  ignore(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.moneyIn.ignore(actorId, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post(':source/:id/tag')
  tag(@ActorId() actorId: string, @Param('source') source: string, @Param('id') id: string, @Body() body: unknown) {
    return this.moneyIn.retag(actorId, source, id, obj(body));
  }
}
