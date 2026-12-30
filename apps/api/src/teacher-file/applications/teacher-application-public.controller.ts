import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Ip, Optional, Param, Post, Query, UseFilters } from '@nestjs/common';
import { Public } from '../../platform/auth/auth.guard';
import { PublicApplyErrorFilter } from './application-error-english';
import { CLIENT_ADDRESS_POLICY, readClientAddressPolicy, sourceAddress, type ClientAddressPolicy } from '../../platform/auth/client-address';
import { TeacherApplicationPublicService } from './teacher-application-public.service';

/**
 * PD-92: the public application endpoints. No sign-in. Everything is metered, bound to a form token, and answers the
 * applicant their own data only. Nothing here reads another applicant, a staff member or the teacher account.
 */
@Controller('apply')
@UseFilters(PublicApplyErrorFilter)
export class TeacherApplicationPublicController {
  private readonly addressPolicy: ClientAddressPolicy;
  constructor(
    private readonly service: TeacherApplicationPublicService,
    @Optional() @Inject(CLIENT_ADDRESS_POLICY) addressPolicy?: ClientAddressPolicy,
  ) {
    this.addressPolicy = addressPolicy ?? readClientAddressPolicy();
  }

  @Public()
  @Get('jobs')
  @Header('Cache-Control', 'no-store')
  jobs(@Query('lang') lang?: string) {
    return this.service.jobs(lang);
  }

  @Public()
  @Get('form')
  @Header('Cache-Control', 'no-store')
  form(@Query('job') job?: string, @Query('lang') lang?: string, @Query('subject') subject?: string) {
    return this.service.form(job, lang, subject);
  }

  @Public()
  @Post('uploads')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  mintUpload(@Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.mintUpload(body ?? {}, sourceAddress(ip, this.addressPolicy));
  }

  @Public()
  @Post('uploads/:id/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  complete(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.completeUpload(id, body ?? {});
  }

  @Public()
  @Delete('uploads/:id')
  @HttpCode(200)
  remove(@Param('id') id: string, @Query('formToken') formToken: string) {
    return this.service.removeUpload(id, formToken);
  }

  @Public()
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submit(@Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.submit(body ?? {}, sourceAddress(ip, this.addressPolicy));
  }

  @Public()
  @Get('status/:token')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  status(@Param('token') token: string, @Query('lang') lang?: string) {
    return this.service.status(token, lang);
  }

  // PD-95: a hiring applicant answers their practical task on their own tracking page (the token is the credential).
  @Public()
  @Post('status/:token/uploads')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  mintTaskUpload(@Param('token') token: string, @Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.mintTaskUpload(token, body ?? {}, sourceAddress(ip, this.addressPolicy));
  }

  @Public()
  @Post('status/:token/uploads/:id/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  completeTaskUpload(@Param('token') token: string, @Param('id') id: string) {
    return this.service.completeTaskUpload(token, id);
  }

  @Public()
  @Post('status/:token/tasks/:taskId/submissions')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submitTask(@Param('token') token: string, @Param('taskId') taskId: string, @Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.submitTask(token, taskId, body ?? {}, sourceAddress(ip, this.addressPolicy));
  }
}
