import { Body, Controller, Get, Param, Put, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { StudentArabMarkService } from './student-arab-mark.service';

const obj = (b: unknown): Record<string, unknown> => (b && typeof b === 'object' ? (b as Record<string, unknown>) : {});

/** PD-93 `/student-arab-marks`. `chat.use` is only the staff layer; the service is the gate (a 403 for anyone who may not set the mark). */
@Controller('student-arab-marks')
@UseFilters(CommErrorFilter)
export class StudentArabMarkController {
  constructor(private readonly marks: StudentArabMarkService) {}

  @Requires('chat.use')
  @Get('access')
  access(@ActorId() actorId: string) {
    return this.marks.access(actorId);
  }

  @Requires('chat.use')
  @Get('teachers/:teacherId')
  forTeacher(@ActorId() actorId: string, @Param('teacherId') teacherId: string) {
    return this.marks.forTeacher(actorId, teacherId);
  }

  @Requires('chat.use')
  @Get('learners/:learnerId')
  ofLearner(@ActorId() actorId: string, @Param('learnerId') learnerId: string) {
    return this.marks.ofLearner(actorId, learnerId);
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put('bulk')
  setMany(@ActorId() actorId: string, @Body() body: unknown) {
    return this.marks.setMany(actorId, obj(body));
  }

  @Requires('chat.use')
  @RequiresLegal()
  @Put()
  set(@ActorId() actorId: string, @Body() body: unknown) {
    return this.marks.set(actorId, obj(body));
  }
}
