import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { LessonGroupsService } from './lesson-groups.service';

/**
 * PD-94: lesson groups (جروب / كورس). Behind the global bearer guard. The route keys only open the door (Operations, Sales and
 * the super admin hold billing.record; a supervisor reads with schedule.view); LessonGroupsService decides who may do what.
 * Nothing here reaches the teacher's group pay: that is the teacher-file finance gate's.
 */
@Controller('lesson-groups')
@UseFilters(CommErrorFilter)
export class LessonGroupsController {
  constructor(private readonly groups: LessonGroupsService) {}

  @Requires('billing.record')
  @Post()
  create(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.groups.create(actorId, body ?? {});
  }

  @Requires('schedule.view', 'billing.record')
  @Get()
  list(@ActorId() actorId: string, @Query() query: { status?: string; teacherId?: string }) {
    return this.groups.list(actorId, query ?? {});
  }

  // Fixed paths before ':id' so "moves" is never read as a group id.
  @Requires('billing.record')
  @Post('moves/preview')
  previewMove(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.groups.previewMove(actorId, body ?? {});
  }

  @Requires('billing.record')
  @Post('moves')
  confirmMove(@ActorId() actorId: string, @Body() body: Record<string, unknown>) {
    return this.groups.confirmMove(actorId, body ?? {});
  }

  @Requires('schedule.view', 'billing.record')
  @Get(':id')
  get(@ActorId() actorId: string, @Param('id') id: string) {
    return this.groups.get(actorId, id);
  }

  @Requires('billing.record')
  @Patch(':id')
  update(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.groups.update(actorId, id, body ?? {});
  }

  @Requires('billing.record')
  @Put(':id/slots')
  setSlots(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.groups.setSlots(actorId, id, body ?? {});
  }

  @Requires('billing.record')
  @Post(':id/subjects')
  addSubject(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.groups.addSubject(actorId, id, body ?? {});
  }

  @Requires('billing.record')
  @Patch(':id/subjects/:subjectId')
  updateSubject(@ActorId() actorId: string, @Param('id') id: string, @Param('subjectId') subjectId: string, @Body() body: Record<string, unknown>) {
    return this.groups.updateSubject(actorId, id, subjectId, body ?? {});
  }

  @Requires('billing.record')
  @Delete(':id/subjects/:subjectId')
  removeSubject(@ActorId() actorId: string, @Param('id') id: string, @Param('subjectId') subjectId: string) {
    return this.groups.removeSubject(actorId, id, subjectId);
  }

  @Requires('billing.record')
  @Get(':id/join-preview')
  joinPreview(@ActorId() actorId: string, @Param('id') id: string, @Query() query: { learnerId?: string; joinOn?: string; renewalOn?: string }) {
    return this.groups.joinPreviewFor(actorId, id, query ?? {});
  }

  @Requires('billing.record')
  @Post(':id/members')
  addMember(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.groups.addMember(actorId, id, body ?? {});
  }

  @Requires('billing.record')
  @Patch(':id/members/:learnerId')
  setRenewal(@ActorId() actorId: string, @Param('id') id: string, @Param('learnerId') learnerId: string, @Body() body: Record<string, unknown>) {
    return this.groups.setRenewal(actorId, id, learnerId, body ?? {});
  }

  @Requires('billing.record')
  @Delete(':id/members/:learnerId')
  removeMember(@ActorId() actorId: string, @Param('id') id: string, @Param('learnerId') learnerId: string) {
    return this.groups.removeMember(actorId, id, learnerId);
  }

  @Requires('billing.record')
  @Post(':id/payment-requests')
  requestPayment(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.groups.requestPayment(actorId, id, body ?? {});
  }
}
