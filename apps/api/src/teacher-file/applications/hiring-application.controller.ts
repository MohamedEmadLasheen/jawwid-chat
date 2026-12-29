import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, UseFilters } from '@nestjs/common';
import { ActorId } from '../../communication/api/actor.decorator';
import { CommErrorFilter } from '../../communication/api/http-exception.filter';
import { SelfService } from '../../platform/permissions/route-access';
import { HiringApplicationService } from './hiring-application.service';

/**
 * PD-95: staff routes for staff hiring ("وظائف جَوِّد"). The route layer only asks for a signed-in caller;
 * HiringApplicationService decides who: the super admin, a department manager (their department only) and, for one
 * application, the staff member assigned to hold its management meeting. Everyone else is refused there.
 */
@Controller('hiring-applications')
@UseFilters(CommErrorFilter)
export class HiringApplicationController {
  constructor(private readonly service: HiringApplicationService) {}

  @SelfService() @Get('access')
  access(@ActorId() actorId: string) { return this.service.access(actorId); }

  @SelfService() @Get()
  list(@ActorId() actorId: string, @Query() q: Record<string, unknown>) { return this.service.list(actorId, q ?? {}); }

  // jobs, departments, the practical tasks, the form and the saved texts (static paths before :id)
  @SelfService() @Get('jobs')
  jobs(@ActorId() actorId: string) { return this.service.jobs(actorId); }

  @SelfService() @Patch('jobs/:jobId')
  setJob(@ActorId() actorId: string, @Param('jobId') jobId: string, @Body() body: Record<string, unknown>) { return this.service.setJobOpen(actorId, jobId, body ?? {}); }

  @SelfService() @Get('jobs/:jobId/tasks')
  tasks(@ActorId() actorId: string, @Param('jobId') jobId: string) { return this.service.tasks(actorId, jobId); }

  @SelfService() @Post('jobs/:jobId/tasks')
  createTask(@ActorId() actorId: string, @Param('jobId') jobId: string, @Body() body: Record<string, unknown>) { return this.service.createTask(actorId, jobId, body ?? {}); }

  @SelfService() @Patch('tasks/:taskId')
  updateTask(@ActorId() actorId: string, @Param('taskId') taskId: string, @Body() body: Record<string, unknown>) { return this.service.updateTask(actorId, taskId, body ?? {}); }

  @SelfService() @Delete('tasks/:taskId')
  removeTask(@ActorId() actorId: string, @Param('taskId') taskId: string) { return this.service.removeTask(actorId, taskId); }

  @SelfService() @Get('departments')
  departments(@ActorId() actorId: string) { return this.service.departments(actorId); }

  @SelfService() @Put('departments/:key')
  linkDepartment(@ActorId() actorId: string, @Param('key') key: string, @Body() body: Record<string, unknown>) { return this.service.linkDepartment(actorId, key, body ?? {}); }

  @SelfService() @Get('form/questions')
  form(@ActorId() actorId: string, @Query('audience') audience?: string) { return this.service.form(actorId, audience); }

  @SelfService() @Post('form/questions')
  createQuestion(@ActorId() actorId: string, @Query('audience') audience: string | undefined, @Body() body: Record<string, unknown>) { return this.service.createQuestion(actorId, audience, body ?? {}); }

  @SelfService() @Post('form/questions/reorder')
  reorder(@ActorId() actorId: string, @Query('audience') audience: string | undefined, @Body() body: Record<string, unknown>) { return this.service.reorder(actorId, audience, body ?? {}); }

  @SelfService() @Patch('form/questions/:questionId')
  updateQuestion(@ActorId() actorId: string, @Param('questionId') id: string, @Body() body: Record<string, unknown>) { return this.service.updateQuestion(actorId, id, body ?? {}); }

  @SelfService() @Delete('form/questions/:questionId')
  removeQuestion(@ActorId() actorId: string, @Param('questionId') id: string) { return this.service.removeQuestion(actorId, id); }

  @SelfService() @Get('form/texts')
  texts(@ActorId() actorId: string) { return this.service.texts(actorId); }

  @SelfService() @Put('form/texts/:key')
  saveText(@ActorId() actorId: string, @Param('key') key: string, @Body() body: Record<string, unknown>) { return this.service.saveText(actorId, key, body ?? {}); }

  @SelfService() @Get('meetings')
  meetings(@ActorId() actorId: string) { return this.service.meetings(actorId); }

  @SelfService() @Get('meeting/assignees')
  meetingAssignees(@ActorId() actorId: string) { return this.service.meetingAssignees(actorId); }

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

  @SelfService() @Post(':id/tasks')
  addTask(@ActorId() actorId: string, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.service.addApplicantTask(actorId, id, body ?? {}); }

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
}
