import { Body, Controller, Get, Param, Patch, Post, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { Requires } from '../platform/permissions/route-access';
import { RequiresLegal } from '../legal/requires-legal.decorator';
import { StudentSubjectsService } from './student-subjects.service';

/**
 * PD-97: several subjects per private student. Reading: as a child's subscription. Writing: the three roles that add a package
 * today (the service decides). Extra lessons: any chat staff member at the route; WHO may is the database's
 * chat.can_grant_subject_extra_lessons.
 */
@Controller()
@UseFilters(CommErrorFilter)
export class StudentSubjectsController {
  constructor(private readonly subjects: StudentSubjectsService) {}

  @Requires('subscriptions.view')
  @Get('learners/:id/subjects')
  list(@ActorId() actorId: string, @Param('id') id: string) {
    return this.subjects.list(actorId, id);
  }

  /** { courseId, teacherId, supervisorId?, sameChat? } */
  @Requires('subscriptions.manage')
  @RequiresLegal()
  @Post('learners/:id/subjects')
  add(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.subjects.add(actorId, id, body ?? {});
  }

  /** { teacherId?, supervisorId?: uuid | null } */
  @Requires('subscriptions.manage')
  @RequiresLegal()
  @Patch('learner-subjects/:id')
  patch(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.subjects.patch(actorId, id, body ?? {});
  }

  /** { lessons, planMonths?, startsOn?, note? } */
  @Requires('subscriptions.manage')
  @RequiresLegal()
  @Post('learner-subjects/:id/packages')
  addPackage(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.subjects.addPackage(actorId, id, body ?? {});
  }

  /** { lessons, reason } */
  @Requires('chat.use')
  @RequiresLegal()
  @Post('learner-subjects/:id/extra-lessons')
  extraLessons(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.subjects.grantExtraLessons(actorId, id, body ?? {});
  }
}
