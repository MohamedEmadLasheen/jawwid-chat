import { Body, Controller, Get, Header, Param, Patch, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { FinanceService } from './finance.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-75 `/finance` -- the academy's books.
 *
 * `@Requires('org.view')` is only the staff permission layer in front (a key is necessary, never sufficient, as on `/occasions`);
 * FinanceService decides on every route: the super admin does and sees everything, a department manager reads only their own
 * department's money, everyone else is refused (403 COMM.FINANCE_FORBIDDEN). No route accepts an organization or an actor: the
 * caller is `@ActorId()` (the verified token). Amounts are strings ("1500.25"); the words "debit" and "credit" never appear.
 */
@Controller('finance')
@UseFilters(CommErrorFilter)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  // ---- Settings (the finance owner only) ----
  @Requires('org.view')
  @Get('overview')
  overview(@ActorId() actorId: string) {
    return this.finance.overview(actorId);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('books-start')
  booksStart(@ActorId() actorId: string, @Body() body: unknown) {
    return this.finance.setBooksStart(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('money-lines')
  createLine(@ActorId() actorId: string, @Body() body: unknown) {
    return this.finance.createMoneyLine(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Patch('money-lines/:key')
  updateLine(@ActorId() actorId: string, @Param('key') key: string, @Body() body: unknown) {
    return this.finance.updateMoneyLine(actorId, key, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('locks')
  lock(@ActorId() actorId: string, @Body() body: unknown) {
    return this.finance.lockMonth(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('rates')
  rate(@ActorId() actorId: string, @Body() body: unknown) {
    return this.finance.setManualRate(actorId, obj(body));
  }

  @Requires('org.view')
  @Get('view-log')
  viewLog(@ActorId() actorId: string, @Query() q: Record<string, unknown>) {
    return this.finance.viewLog(actorId, q ?? {});
  }

  // ---- The ledger ----
  @Requires('org.view')
  @RequiresLegal()
  @Post('entries')
  post(@ActorId() actorId: string, @Body() body: unknown) {
    return this.finance.post(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('entries/:id/reverse')
  reverse(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.finance.reverse(actorId, id, obj(body));
  }

  @Requires('org.view')
  @Get('entries')
  list(@ActorId() actorId: string, @Query() q: Record<string, unknown>) {
    return this.finance.list(actorId, q ?? {});
  }

  @Requires('org.view')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="academy-money.csv"')
  @Header('Cache-Control', 'no-store')
  @Get('export.csv')
  export(@ActorId() actorId: string, @Query() q: Record<string, unknown>) {
    return this.finance.exportCsv(actorId, q ?? {});
  }

  @Requires('org.view')
  @Get('people/:staffId/pay')
  pay(@ActorId() actorId: string, @Param('staffId') staffId: string) {
    return this.finance.personPay(actorId, staffId);
  }
}
