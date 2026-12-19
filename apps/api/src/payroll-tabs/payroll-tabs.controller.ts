import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { PayrollTabsService } from './payroll-tabs.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-75 payroll tabs `/payroll-tabs`. `@Requires('org.view')` is only the staff layer; PayrollTabsService is the gate (the feature flag,
 * then the tab and the action per role). `other` is declared before `:tab` so it is never read as a pay tab.
 */
@Controller('payroll-tabs')
@UseFilters(CommErrorFilter)
export class PayrollTabsController {
  constructor(private readonly tabs: PayrollTabsService) {}

  // PD-86: `chat.use`, not `org.view`: a Teachers supervisor (admin / coverage member) has no org.view and reads the payroll feature's access too.
  @Requires('chat.use')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.tabs.access(actorId);
  }

  @Requires('org.view')
  @Get('other/expenses')
  listOther(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.tabs.listOther(actorId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('other/expenses')
  createOther(@ActorId() actorId: string, @Body() body: unknown) {
    return this.tabs.createOther(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Patch('salaries/:id')
  update(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.tabs.update(actorId, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('salaries/:id/approve')
  approve(@ActorId() actorId: string, @Param('id') id: string) {
    return this.tabs.approve(actorId, id);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('salaries/:id/unapprove')
  unapprove(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.tabs.unapprove(actorId, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Delete('salaries/:id')
  remove(@ActorId() actorId: string, @Param('id') id: string) {
    return this.tabs.remove(actorId, id);
  }

  @Requires('org.view')
  @Get(':tab/salaries')
  list(@ActorId() actorId: string, @Param('tab') tab: string, @Query('month') month?: string) {
    return this.tabs.list(actorId, tab, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post(':tab/salaries')
  create(@ActorId() actorId: string, @Param('tab') tab: string, @Body() body: unknown) {
    return this.tabs.create(actorId, tab, obj(body));
  }
}
