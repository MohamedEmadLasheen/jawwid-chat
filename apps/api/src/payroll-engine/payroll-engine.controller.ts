import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { PayrollEngineService } from './payroll-engine.service';
import { PayrollAwardsService } from './payroll-awards.service';
import { PayrollAdvancesService } from './payroll-advances.service';
import { PayrollSlipSendService } from './payroll-slip-send.service';
import { PayrollItemsService } from './payroll-items.service';
import { PayrollSummaryService } from './payroll-summary.service';
import { StudentTierService } from './student-tier.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/**
 * PD-82 payroll engine `/payroll-engine`. `@Requires('chat.use')` (held by every staff member in a department, a Teachers supervisor included -- PD-86; `org.view` is the department manager's alone) is only the staff layer; PayrollEngineService is the gate (the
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
    private readonly items: PayrollItemsService,
    private readonly summaries: PayrollSummaryService,
    private readonly studentTiers: StudentTierService,
  ) {}

  @Requires('chat.use')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.engine.access(actorId);
  }

  @Requires('chat.use')
  @Get('settings')
  settings(@ActorId() actorId: string) {
    return this.engine.settings(actorId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('settings')
  setSettings(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.setSettings(actorId, obj(body));
  }

  // PD-93: the student-count tiers of the hourly teachers (read: the payroll gate; change: the super admin and the Teachers manager)
  @Requires('chat.use')
  @Get('student-tiers')
  studentTierSettings(@ActorId() actorId: string) {
    return this.studentTiers.settings(actorId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('student-tiers')
  setStudentTierSettings(@ActorId() actorId: string, @Body() body: unknown) {
    return this.studentTiers.setSettings(actorId, obj(body));
  }

  @Requires('chat.use')
  @Get('student-count')
  studentCount(@ActorId() actorId: string, @Query('teacherId') teacherId: string, @Query('month') month?: string, @Query('courses') courses?: string) {
    return this.studentTiers.count(actorId, teacherId, month, courses);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('student-count')
  adjustStudentCount(@ActorId() actorId: string, @Body() body: unknown) {
    return this.studentTiers.adjust(actorId, obj(body));
  }

  // PD-93 amendment: switch a subject on or off for one teacher's count (lasting); the super admin, the Teachers manager and the Teachers department
  @Requires('chat.use')
  @RequiresLegal()
  @Put('student-count/subject')
  setStudentCountSubject(@ActorId() actorId: string, @Body() body: unknown) {
    return this.studentTiers.setCourse(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('payees')
  setPayee(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.setPayee(actorId, obj(body));
  }

  // PD-87: the department's own items (the manager keeps them), today's rate (only the owner overrides it)
  @Requires('chat.use')
  @Get('items')
  listItems(@ActorId() actorId: string, @Query('departmentId') departmentId: string) {
    return this.items.list(actorId, departmentId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('items')
  addItem(@ActorId() actorId: string, @Body() body: unknown) {
    return this.items.create(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('items/:id')
  changeItem(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.items.update(actorId, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete('items/:id')
  removeItem(@ActorId() actorId: string, @Param('id') id: string) {
    return this.items.remove(actorId, id);
  }

  @Requires('chat.use')
  @Get('rate')
  rate(@ActorId() actorId: string, @Query('month') month?: string) {
    return this.engine.rate(actorId, month);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('rate')
  setRate(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.setRate(actorId, obj(body));
  }

  // advances and name requests: declared before the `:dept` and `slips/:kind/:id` routes
  // PD-88: the owner's read-only summaries (the service answers 403 to everyone else); `summary/academy` is declared before `summary/:dept`
  @Requires('chat.use')
  @Get('summary/academy')
  summaryAcademy(@ActorId() actorId: string, @Query('month') month?: string, @Query('compare') compare?: string) {
    return this.summaries.academy(actorId, month, compare);
  }

  @Requires('chat.use')
  @Get('summary/:dept')
  summaryDept(@ActorId() actorId: string, @Param('dept') dept: string, @Query('month') month?: string, @Query('compare') compare?: string) {
    return this.summaries.department(actorId, dept, month, compare);
  }

  @Requires('chat.use')
  @Get('advances')
  listAdvances(@ActorId() actorId: string, @Query('kind') kind: string, @Query('id') id: string) {
    return this.advances.list(actorId, kind, id);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('advances')
  addAdvance(@ActorId() actorId: string, @Body() body: unknown) {
    return this.advances.add(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Patch('advances/:id')
  setAdvanceInstallment(@ActorId() actorId: string, @Param('id') id: string, @Body() body: unknown) {
    return this.advances.setInstallment(actorId, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete('advances/:id')
  removeAdvance(@ActorId() actorId: string, @Param('id') id: string) {
    return this.advances.remove(actorId, id);
  }

  @Requires('chat.use')
  @Get('name-requests')
  listNameRequests(@ActorId() actorId: string, @Query('teacherId') teacherId: string, @Query('month') month?: string) {
    return this.advances.listNameRequests(actorId, teacherId, month);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('name-requests')
  setNameRequest(@ActorId() actorId: string, @Body() body: unknown) {
    return this.advances.setNameRequest(actorId, obj(body));
  }

  // PD-84 cross-sale marker (before the `slips/:kind/:id` routes)
  @Requires('chat.use')
  @Get('cross-sell')
  listCrossSell(@ActorId() actorId: string, @Query('staffId') staffId: string, @Query('month') month: string) {
    return this.awards.list(actorId, staffId, month);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('cross-sell')
  setCrossSell(@ActorId() actorId: string, @Body() body: unknown) {
    return this.awards.set(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete('lines/:id')
  removeLine(@ActorId() actorId: string, @Param('id') id: string) {
    return this.engine.removeLine(actorId, id);
  }

  @Requires('chat.use')
  @Get('slips/:kind/:id')
  slip(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Query('month') month?: string) {
    return this.engine.slip(actorId, kind, id, month);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('slips/:kind/:id/kpi')
  setKpi(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.setKpi(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/lines')
  addLine(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.addLine(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('slips/:kind/:id/counts')
  setCounts(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.setCounts(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/return')
  returnSlip(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.returnSlip(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/approve')
  approve(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.approve(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/paid')
  markPaid(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.markPaid(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/unapprove')
  unapprove(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.engine.unapprove(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/send/open')
  openSend(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.sender.open(actorId, kind, id, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('slips/:kind/:id/send')
  send(@ActorId() actorId: string, @Param('kind') kind: string, @Param('id') id: string, @Body() body: unknown) {
    return this.sender.send(actorId, kind, id, obj(body));
  }

  // PD-86: a manager hands the department to the owner and may take it back; the owner approves a department in one action
  @Requires('chat.use')
  @RequiresLegal()
  @Post('submissions')
  submit(@ActorId() actorId: string, @Body() body: unknown) {
    return this.engine.submit(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Delete('submissions/:departmentId')
  withdraw(@ActorId() actorId: string, @Param('departmentId') departmentId: string, @Query('month') month?: string) {
    return this.engine.withdraw(actorId, departmentId, month);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('departments/:dept/approve')
  approveDepartment(@ActorId() actorId: string, @Param('dept') dept: string, @Body() body: unknown) {
    return this.engine.approveDepartment(actorId, dept, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Post('departments/:dept/return')
  returnDepartment(@ActorId() actorId: string, @Param('dept') dept: string, @Body() body: unknown) {
    return this.engine.returnDepartment(actorId, dept, obj(body));
  }

  @Requires('chat.use')
  @Get('departments/:dept')
  list(@ActorId() actorId: string, @Param('dept') dept: string, @Query('month') month?: string) {
    return this.engine.list(actorId, dept, month);
  }
}
