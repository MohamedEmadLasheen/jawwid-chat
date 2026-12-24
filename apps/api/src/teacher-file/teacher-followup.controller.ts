import { Controller, Get, Header, Param, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../communication/api/actor.decorator';
import { CommErrorFilter } from '../communication/api/http-exception.filter';
import { SelfService } from '../platform/permissions/route-access';
import { TeacherFollowupService } from './teacher-followup.service';

/**
 * Teachers department monthly follow-up (read-only). Who may read, over which teachers, and whether the feature is on for
 * the caller are all decided in TeacherFollowupService, never here (the routes are SelfService for that reason: the
 * decision is the role AND the feature.teachers_followup flag AND the caller's teacher scope).
 */
@Controller()
@UseFilters(CommErrorFilter)
export class TeacherFollowupController {
  constructor(private readonly followup: TeacherFollowupService) {}

  /** Advisory: whether the page may be offered. The data routes decide again. */
  @SelfService()
  @Get('teacher-followup/access')
  @Header('Cache-Control', 'no-store')
  access(@ActorId() actorId: string) {
    return this.followup.access(actorId);
  }

  @SelfService()
  @Get('teacher-followup/month')
  @Header('Cache-Control', 'no-store')
  month(@ActorId() actorId: string, @Query('month') month?: string, @Query('teacherId') teacherId?: string) {
    return this.followup.month(actorId, month, teacherId);
  }

  @SelfService()
  @Get('teacher-followup/teachers/:teacherId')
  @Header('Cache-Control', 'no-store')
  teacher(@ActorId() actorId: string, @Param('teacherId') teacherId: string, @Query('month') month?: string) {
    return this.followup.teacher(actorId, teacherId, month);
  }
}
