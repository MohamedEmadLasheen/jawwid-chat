import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { PayrollEngineService } from './payroll-engine.service';
import { PayrollAwardsService } from './payroll-awards.service';
import { PayrollAdvancesService } from './payroll-advances.service';
import { PayrollSlipSendService } from './payroll-slip-send.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-82 payroll engine `/payroll-engine`. `@Requires('org.view')` is only the staff layer; PayrollEngineService is the gate (the
 * feature flag, then the department and the action per role). Every other caller gets a 404, an action they may not do a 403.
 */
@Controller('payroll-engine')
@UseFilters(CommErrorFilter)
export class PayrollEngineController {
  constructor(
    private readonly engine: PayrollEngineService,
    private readonly advances: PayrollAdvancesService,
    private readonly sender: PayrollSlipSendService,
    private readonly awards: PayrollAwardsService,
  ) {}

  @Requires('org.view')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.engine.access(actorId);
  }

  @Requires('org.view')
  @Get('settings')
  settings(@ActorId() actorId: string) {
    return this.engine.settings(actorId);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('settings')
  setSettings(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.setSettings(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('payees')
  setPayee(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.setPayee(actorId, obj(body));
  }

  // advances and name requests: declared before the `:dept` and `slips/:kind/:id` routes
  @Requires('org.view')
  @Get('advances')
  listAdvances(@ActorId() actorId: string, @Query('kind') kind: string, @Query('id') id: string) {
    return this.advances.list(actorId, kind, id);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('advances')
  addAdvance(@ActorId() actorId: string, @Body() body: unknown) {
    return this.advances.add(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Delete('advances/:id')
  removeAdvance(@ActorId() actorId: string, @Param('id') id: string) {
    return this.advances.remove(actorId, id);
  }

  @Requires('org.view')
  @Get('name-requests')
  listNameRequests(@ActorId() actorId: string, @Query('teacherId') teacherId: string, @Query('month') month?: string) {
    return this.advances.listNameRequests(actorId, teacherId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('name-requests')
  setNameRequest(@ActorId() actorId: string, @Body() body: unknown) {
    return this.advances.setNameRequest(actorId, obj(body));
  }

  // PD-84 cross-sale marker (before the `slips/:kind/:id` routes)
  @Requires('org.view')
  @Get('cross-sell')
  listCrossSell(@ActorId() actorId: string, @Query('staffId') staffId: string, @Query('month') month: string) {
    return this.awards.list(actorId, staffId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('cross-sell')
  setCrossSell(@ActorId() actorId: string, @Body() body: unknown) {
    return this.awards.set(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Delete('lines/:id')
  removeLine(@ActorId() actorId: string, @Param('id') id: string) {
    return this.engine.removeLine(actorId, id);
  }

  @Requires('org.view')
  @Get('slips/:kind/:id')
  slip(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Query('month') month?: string) {
    return this.engine.slip(actorId, kind, id, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Put('slips/:kind/:id/kpi')
  setKpi(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.setKpi(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/lines')
  addLine(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.addLine(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/approve')
  approve(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.approve(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/paid')
  markPaid(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.markPaid(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/unapprove')
  unapprove(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.unapprove(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/send/open')
  openSend(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.sender.open(actorId, kind, id, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('slips/:kind/:id/send')
  send(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.sender.send(actorId, kind, id, obj(body));
  }

  // PD-86: a manager hands the department to the owner and may take it back; the owner approves a department in one action
  @Requires('org.view')
  @RequiresLegal()
  @Post('submissions')
  submit(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.submit(actorId, obj(body));
  }

  @Requires('org.view')
  @RequiresLegal()
  @Delete('submissions/:departmentId')
  withdraw(@ActorId() actorId: string, @Param('departmentId') departmentId: string, @Query('month') month?: string) {
    return this.engine.withdraw(actorId, departmentId, month);
  }

  @Requires('org.view')
  @RequiresLegal()
  @Post('departments/:dept/approve')
  approveDepartment(@ActorId() actorId: string, @Param('dept') dept: string, @Body() body: unknown) {
    return this.engine.approveDepartment(actorId, dept, obj(body));
  }

  @Requires('org.view')
  @Get('departments/:dept')
  list(@ActorId() actorId: string, @Param('dept') dept: string, @Query('month') month?: string) {
    return this.engine.list(actorId, dept, month);
  }
}
