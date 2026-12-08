import { Controller, Get, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { TeacherSupervisorService } from './teacher-supervisor.service';
import { Requires } from '../platform/permissions/route-access';

/** The groups of a child's teacher the Teachers manager may join. Joining and leaving are the seat routes. */
@Controller()
@UseFilters(CommErrorFilter)
export class TeacherSupervisorController {
  constructor(private readonly supervisors: TeacherSupervisorService) {}

  /** ?teacherId= &q= */
  @Requires('chat.use')
  @Get('seats/candidates')
  candidates(@ActorId() actorId: string, @Query('teacherId') teacherId?: string, @Query('q') q?: string) {
    return this.supervisors.joinCandidates(actorId, { teacherId, q });
  }
}
