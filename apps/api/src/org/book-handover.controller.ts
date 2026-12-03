import { Body, Controller, Get, HttpCode, Param, Post, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires, SelfService } from '../platform/permissions/route-access';
import { BookHandoverService } from './book-handover.service';

/**
 * A supervisor's book handed to one or two colleagues, for a while or for good, and taken back. Who may do what is
 * decided in BookHandoverService (the super admin, the department's manager, or the supervisor for their own book);
 * the keys admit the people who can ever do it.
 */
@Controller('org/handovers')
@UseFilters(CommErrorFilter)
export class BookHandoverController {
  constructor(private readonly handovers: BookHandoverService) {}

  /** The screen's facts for one supervisor: their children, who could take them, what is already handed over. */
  @Requires('org.manage', 'org.covers')
  @Get('book')
  book(@ActorId() actorId: string, @Query('supervisorId') supervisorId?: string) {
    return this.handovers.book(actorId, supervisorId);
  }

  @Requires('org.manage', 'org.covers')
  @Get()
  list(@ActorId() actorId: string, @Query('active') active?: string) {
    return this.handovers.list(actorId, { active });
  }

  /** The signed-in supervisor's own handovers: "handed over to ..." and "covering for ...". */
  @SelfService()
  @Get('mine')
  mine(@ActorId() actorId: string) {
    return this.handovers.mine(actorId);
  }

  /** { fromStaffId, kind, returnOn?, reason, parts: [{ toStaffId, learnerIds? }], tasksTo? } */
  @Requires('org.manage', 'org.covers')
  @Post()
  @HttpCode(201)
  start(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.handovers.start(actorId, body ?? {});
  }

  /** { reason } */
  @Requires('org.manage', 'org.covers')
  @Post(':id/take-back')
  @HttpCode(200)
  takeBack(@ActorId() actorId: string, @Param('id') id: string, @Body() body: { reason?: unknown }) {
    return this.handovers.takeBack(actorId, id, body ?? {});
  }
}
