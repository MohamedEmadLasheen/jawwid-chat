import { Body, Controller, Get, Header, Param, Put, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { LessonGroupRateService } from './lesson-group-rate.service';

/** PD-93: the teacher's hourly rate for a lesson group. teacher_files.finance only (Teachers manager, super admin); nothing else opens it. */
@Controller('lesson-groups')
@UseFilters(CommErrorFilter)
export class LessonGroupRateController {
  constructor(private readonly rates: LessonGroupRateService) {}

  @Requires('teacher_files.finance')
  @Get(':id/teacher-rate')
  @Header('Cache-Control', 'no-store')
  read(@ActorId() actorId: string, @Param('id') id: string) {
    return this.rates.read(actorId, id);
  }

  @Requires('teacher_files.finance')
  @Put(':id/teacher-rate')
  set(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.rates.set(actorId, id, body ?? {});
  }
}
