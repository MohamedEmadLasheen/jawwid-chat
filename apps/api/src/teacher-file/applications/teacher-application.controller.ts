import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../../communication/api/actor.decorator';
import { CommErrorFilter } from '../../communication/api/http-exception.filter';
import { SelfService } from '../../platform/permissions/route-access';
import { TeacherApplicationService } from './teacher-application.service';

/**
 * PD-92: staff routes for teacher applications ("المعلمون الجدد"). The route layer only asks for a signed-in caller;
 * TeacherApplicationService decides who: the super admin, the Teachers manager and the members of the Teachers
 * department. Operations, Sales and every other department are refused there (and see no applicant).
 */
@Controller('teacher-applications')
@UseFilters(CommErrorFilter)
export class TeacherApplicationController {
  constructor(private readonly service: TeacherApplicationService) {}

  @SelfService() @Get('access')
  access(@ActorId() actorId: string) { return this.service.access(actorId); }

  @SelfService() @Get()
  list(@ActorId() actorId: string, @Query() q: Record<string, unknown>) { return this.service.list(actorId, q ?? {}); }

  // the form and the saved texts (before :id so they are never read as an id)
  @SelfService() @Get('form/questions')
  form(@ActorId() actorId: string, @Query('subject') subject?: string) { return this.service.form(actorId, subject); }

  // PD-98: the five subjects with their direct links and the size of each subject's form
  @SelfService() @Get('form/subjects')
  subjectForms(@ActorId() actorId: string) { return this.service.subjectForms(actorId); }

  // PD-99: add a subject (Arabic and English name); it gets its link and its form (a copy of the general form)
  @SelfService() @Post('form/subjects')
  createSubject(@ActorId() actorId: string, @Body() body: Record<string, unknown>) { return this.service.createSubject(actorId, body ?? {}); }

  @SelfService() @Post('form/questions')
  createQuestion(@ActorId() actorId: string, @Body() body: Record<string, unknown>, @Query('subject') subject?: string) { return this.service.createQuestion(actorId, body ?? {}, subject); }

  @SelfService() @Post('form/questions/reorder')
  reorder(@ActorId() actorId: string, @Body() body: Record<string, unknown>, @Query('subject') subject?: string) { return this.service.reorder(actorId, body ?? {}, subject); }

  @SelfService() @Patch('form/questions/:questionId')
  updateQuestion(@ActorId() actorId: string, @Param('questionId') id: string, @Body() body: Record<string, unknown>) { return this.service.updateQuestion(actorId, id, body ?? {}); }

  @SelfService() @Delete('form/questions/:questionId')
  removeQuestion(@ActorId() actorId: string, @Param('questionId') id: string) { return this.service.removeQuestion(actorId, id); }

  @SelfService() @Get('form/texts')
  texts(@ActorId() actorId: string) { return this.service.texts(actorId); }

  @SelfService() @Put('form/texts/:key')
  saveText(@ActorId() actorId: string, @Param('key') key: string, @Body() body: Record<string, unknown>) { return this.service.saveText(actorId, key, body ?? {}); }

  // PD-95: the management meeting (لقاء الإدارة): who may be assigned (before :id)
  @SelfService() @Get('meeting/assignees')
  meetingAssignees(@ActorId() actorId: string) { return this.service.meetingAssignees(actorId); }

  @SelfService() @Get('by-teacher/:teacherId')
  byTeacher(@ActorId() actorId: string, @Param('teacherId') teacherId: string) { return this.service.byTeacher(actorId, teacherId); }

  @SelfService() @Get(':id') @Header('Cache-Control', 'no-store')
  detail(@ActorId() actorId: string, @Param('id') id: string) { return this.service.detail(actorId, id); }

  @SelfService() @Get(':id/files/:fileId/url') @Header('Cache-Control', 'no-store')
  fileUrl(@ActorId() actorId: string, @Param('id') id: string, @Param('fileId') fileId: string) { return this.service.fileUrl(actorId, id, fileId); }

  @SelfService() @Post(':id/notes')
  addNote(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.addNote(actorId, id, body ?? {}); }

  @SelfService() @Post(':id/stage') @Header('Cache-Control', 'no-store')
  move(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.move(actorId, id, body ?? {}); }

  @SelfService() @Patch(':id/interview')
  updateInterview(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.updateInterview(actorId, id, body ?? {}); }

  @SelfService() @Put(':id/message')
  editMessage(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.editMessage(actorId, id, body ?? {}); }

  @SelfService() @Post(':id/message/send')
  resend(@ActorId() actorId: string, @Param('id') id: string) { return this.service.resend(actorId, id); }

  @SelfService() @Put(':id/evaluation')
  saveEvaluation(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.saveEvaluation(actorId, id, body ?? {}); }

  @SelfService() @Put(':id/meeting/assignee')
  assignMeeting(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.assignMeeting(actorId, id, body ?? {}); }

  @SelfService() @Put(':id/meeting/note')
  saveMeetingNote(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.saveMeetingNote(actorId, id, body ?? {}); }

  @SelfService() @Post(':id/disable-account')
  confirmDisable(@ActorId() actorId: string, @Param('id') id: string) { return this.service.confirmDisable(actorId, id); }
}
