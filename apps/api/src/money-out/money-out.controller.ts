import { Body, Controller, Get, Param, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { MoneyOutService } from './money-out.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-75 phase 4 `/money-out`: expenses, ads, receipts, reversals and the recurring drafts. `@Requires('org.view')` is only the staff
 * layer in front; MoneyOutService decides on every route (the feature list, then the finance scope: the super admin reads every
 * department and writes; a department manager reads their own; nobody else; 404 when it is not theirs).
 */
@Controller('money-out')
@UseFilters(CommErrorFilter)
export class MoneyOutController {
  constructor(private readonly moneyOut: MoneyOutService) {}

  @Requires('org.view')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.moneyOut.access(actorId);
  }

  @Requires('org.view')
  @Get('options')
  options(@ActorId() actorId: string) {
    return this.moneyOut.options(actorId);
  }

  @Requires('org.view')
  @Get()
  list(@ActorId() actorId: string, @Query('month') month?: string, @Query('department') department?: string, @Query('account') account?: string, @Query('currency') currency?: string, @Query('kind') kind?: string) {
    return this.moneyOut.list(actorId, { month, department, account, currency, kind });
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post()
  create(@ActorId() actorId: string, @Body() body: unknown) {
    return this.moneyOut.create(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('ads')
  ads(@ActorId() actorId: string, @Body() body: unknown) {
    return this.moneyOut.createAds(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('receipt')
  receipt(@ActorId() actorId: string, @Body() body: unknown) {
    return this.moneyOut.authorizeReceipt(actorId, obj(body));
  }

  @Requires('org.view')
  @Get('recurring')
  recurring(@ActorId() actorId: string) {
    return this.moneyOut.recurring(actorId);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('recurring')
  createRecurring(@ActorId() actorId: string, @Body() body: unknown) {
    return this.moneyOut.createRecurring(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('recurring/:id/stop')
  stopRecurring(@ActorId() actorId: string, @Param('id') id: string) {
    return this.moneyOut.stopRecurring(actorId, id);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('drafts/:id/confirm')
  confirm(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.moneyOut.confirmDraft(actorId, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('drafts/:id/skip')
  skip(@ActorId() actorId: string, @Param('id') id: string) {
    return this.moneyOut.skipDraft(actorId, id);
  }

  @Requires('org.view')
  @Get(':id/receipt')
  receiptUrl(@ActorId() actorId: string, @Param('id') id: string) {
    return this.moneyOut.receiptUrl(actorId, id);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post(':id/reverse')
  reverse(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.moneyOut.reverse(actorId, id, obj(body));
  }
}
